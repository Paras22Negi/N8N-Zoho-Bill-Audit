# Architecture

The live workflow is one path from the webhook to three write-backs. Node names below match
`workflows/bill-audit.json`. Code nodes are in `src/` under a file name made from the node name.

## 1. Trigger, jitter, dedup

| Node | What it does |
|---|---|
| `Webhook Trigger` | POST from a Zoho Books workflow rule. The body is the full `{bill: {...}}` record. Responds immediately. **No authentication.** |
| `Wait2` | Random wait of 5 to 59 s. Books fires a burst of webhooks when several bills are saved together, and this spreads them out. |
| `Normalise Input1` ([src](../src/normalise-input1.js)) | Pulls `bill_id`, `bill_number`, `vendor_id` and the WorkDrive file id (`cf_fileupload_id`) from the body, trying three places for the file id. Throws if there is no `bill_id`. |
| `dedup1` ([src](../src/dedup1.js)) | Drops a bill seen in the last 10 minutes (workflow static data, so it only works on production executions). |

## 2. Fetch the attachment

| Node | What it does |
|---|---|
| `Get Bill — For FileUpload1` | Zoho Books MCP `get_bill`. |
| `Extract FileUpload ID1` ([src](../src/extract-fileupload-id1.js)) | Handles the different response shapes the MCP server returns. |
| `Check FileUpload ID Exists1` | No attachment → `Build Missing Attachment Audit` ([src](../src/build-missing-attachment-audit.js)), which skips extraction and makes every check "unverified". |
| `Get row(s) — OAuth Token1` → `HTTP Request — Download PDF5` | Reads a WorkDrive token from a Data Table (another workflow refreshes it), then downloads the PDF. Node-level retry 3×5 s, then the error-branch retry loop ([src](../src/http-request-download-pdf5-retry.js)); see [Retry patterns](#retry-patterns). |

## 3. Text and OCR

`Extract from File` reads the PDF's text layer. If it has 20 characters or fewer (a scan), `Extract text`
(Mistral OCR) runs instead; if OCR fails 3 times the run stops. Either way the text goes to the
extraction prompt as context.

## 4. Page images

A text layer can exist but be garbled, so the model also gets every page as an image.

| Node | What it does |
|---|---|
| `Render PDF Pages` | POSTs the PDF to the render service (`/render-page`, PyMuPDF; source in [N8N-Artwork-Compliance-Review](https://github.com/Paras22Negi/N8N-Artwork-Compliance-Review/tree/main/extractor)). The dpi comes from the attempt number: 200, 150, 120, 100. |
| `Check Rendered Pages` ([src](../src/check-rendered-pages.js)) | Walks every PNG chunk and checks each CRC32. A truncated or corrupt page fails the attempt. |
| `More Render Attempts?` | Retries at the next lower dpi, up to 4 attempts. |
| `Embedded Image Fallback` ([src](../src/embedded-image-fallback.js)) | When every render fails, it scans the PDF bytes for embedded JPEGs (`DCTDecode` streams, `FF D8` … `FF D9`) and uses them as pages when there is one per page (or, for a 1-page PDF, takes the largest). Scanned bills are usually one JPEG per page. Otherwise only the intact rendered pages are kept. |
| `Needs Compression?` → `Compress Bill Page Images` → `Merge Page Images` | Only pages over 2 MB are resized (max 1800×2400, JPEG q85). If compression fails, the original page is used. |

If no page image can be produced at all, extraction continues with text only and records
`render_error`, provided the text layer or OCR produced more than 20 characters. Otherwise the run
stops.

## 5. Extraction loop

The model never answers in one shot. It fills a form over several calls.

```mermaid
flowchart LR
  B[Build Form + Page Images<br/>31 empty fields<br/>pages in batches of 2] --> P[Prepare Pass<br/>open fields + this batch's images]
  P --> A[AI Agent<br/>qwen3.7-flash, temp 0]
  A --> M[Merge Extraction Pass]
  M -->|next batch / next sweep| P
  M -->|complete| X[Parse Extracted Bill]
```

- **`Build Form + Page Images`** ([src](../src/build-form-page-images.js)) creates the empty form and splits
  the pages into batches. A batch holds at most 2 pages and at most 12 MiB.
- **`Prepare Pass`** ([src](../src/prepare-pass.js)) works out which fields are still open. It attaches
  only the current batch's images, and passes the status so far (for example "not found on batch
  1 of 3").
- **`AI Agent`** ([prompt](../prompts/ai-agent.md)) answers with
  `{updates, field_status, extraction_complete, reason}`:
  - `updates`: only the fields it can fill or must correct;
  - `field_status`: `not_in_pdf` or `unreadable` for each open field it couldn't fill;
  - `extraction_complete`: whether everything visible in *this* batch is now in the form.
- **`Merge Extraction Pass`** ([src](../src/merge-extraction-pass.js)) applies the rules:
  - A `not_in_pdf` answer counts only for that batch. A field is absent only once **every** batch has
    said so.
  - Empty or unparseable output → the same batch is retried, at most 2 times.
  - A **sweep** is one pass over all batches. Fill sweeps repeat until no field is open and every batch
    reports complete.
  - Then a **verification sweep** is required: the model re-reads every batch against the filled form.
    Each change counts as a correction, and verification repeats until a sweep makes zero corrections.
  - At most 5 sweeps in total. If `bill_number`, `bill_date`, `vendor_name` or `grand_total` is still
    open at the end, the run stops with an error (unless the document is a payment receipt or "other"). The error says how many pages, batches and calls
    were used, and whether the PDF looks like an unreadable scan.
  - The finished form carries `extraction_passes`, `extraction_sweeps`, `extraction_verified` and
    `extraction_open_fields`.

The worst case for a 10-page bill is about 25 model calls, not counting retries. That is deliberate:
a total missed on page 9 produces a wrong verdict, and a wrong verdict makes the whole run worthless,
however cheap it was.

The agent's system message is still the older one-shot instruction ("return only the JSON"). The
per-call user message carries the batch protocol and states that it replaces that instruction. See
[prompts/ai-agent.md](../prompts/ai-agent.md).

`tests/extraction-loop.test.mjs` runs this loop with a scripted reader instead of the model.

## 6. Books record and purchase orders

| Node | What it does |
|---|---|
| `Get Bill — For Audit Compare1 (raw)` → `Get Bill — For Audit Compare1` ([src](../src/get-bill-for-audit-compare1.js)) | Fetches the Books bill again for the comparison. Normalises the MCP response and throws on Zoho error codes. |
| `Split PO IDs` ([src](../src/split-po-ids.js)) | One item per linked PO (`purchaseorders[]`, falling back to `purchaseorder_ids`). |
| `PO Lookup Needed?` | The PO is fetched only when a PO is linked, a source document exists, it is an invoice (not a receipt) and it has line items. |
| `MCP Client2` | Books MCP `get_purchase_order`. |

## 7. Match engine

`matchenginefixed3` ([src](../src/matchenginefixed3.js)) compares the extracted form with the Books
bill and the POs. All 47 rules are in [MATCH-RULES.md](MATCH-RULES.md). The output is one item:
`verdict` (`CLEAN` or `FLAGGED`), `failed_checks_count`, `total_checks`, the failed checks with both
values, and a per-line analysis.

## 8. Write-backs

The engine fans out to three branches. The workflow uses n8n's v1 execution order, so they run one
after another, top to bottom: comment, Error Count, Cliq. If the comment step stops the run, the other
two never happen.

| Branch | What it writes |
|---|---|
| `MCP Client6` → `Validate Audit Comment Result` | A comment on the Books bill, written for every bill, clean or not. It lists each failed check with the PDF value, the Books value and the detail. If that text is 2,000 characters or more, a compact list of failed check names is posted instead (cut at 1,990). The validator throws if Books rejects the comment. |
| `Get row(s)` → `HTTP Request — Download PDF6` | A PUT that sets the bill's "Error Count" custom field to `failed_checks_count`, so the accounts team can filter Books by it. (The node name is a leftover; it does not download anything.) On error: wait 10 s, re-read the token, try again. **No retry cap.** |
| `If2` → `Get row(s)4` → `Cliq — Workflow Complete Notification` | Only when something failed: a Cliq card with the bill number, error count, failed check names and an "Open in Books" button. On error: wait, re-read the token, resend. **No retry cap.** |

## Retry patterns

| Where | Pattern |
|---|---|
| Built-in node retry | PDF download and Mistral OCR: 3 × 5 s. Render: 2 × 5 s per dpi attempt. Compression: 2 × 2 s. Error Count and Cliq: none (only their error loops). |
| PDF download | Error branch → `- Retry` Code node restores the original item and binary and counts the attempt → wait 30 s → try again; after 3, `Stop and Error`. The count survives only if n8n's error output still carries it; if the error item arrives empty, the original row is restored without it and the count restarts. Not verified on a failing execution. |
| The 4 MCP calls | Error branch → `Track Retry Count (…)` → under 3? → wait 45 s → call again, else stop (2 retries). Same caveat: the counter must survive the MCP node's error output. |
| AI Agent | `AI Agent - Retry` ([src](../src/ai-agent-retry.js)). Provider errors that cannot succeed on retry (request too large, image too large, invalid request) stop at once. Anything else waits 30 s and calls the agent again. The intended cap is 3, but the counter is read from `Prepare Pass`, which the retry loop does not pass through, so it never increases: **in practice there is no cap.** |
| Render | The dpi ladder, then the embedded-JPEG fallback. |
| Extraction | Unusable model output retried twice on the same batch; up to 5 sweeps. |

## Leftovers removed

The production canvas also held nodes from earlier versions of this workflow that were no longer
connected to the trigger: older match engines, older single-shot agent nodes, a page-render
path with cold-start wake-up, an OAuth flow built from HTTP nodes, a test form, and an auto-approve
call that was never wired in. None of them is referenced by a live node, so they were removed before
export. Their history is in [EVOLUTION.md](EVOLUTION.md).

## Node notes that are out of date

The sticky notes on the canvas were removed, but node `notes` were kept as they are in production.
Some no longer match the code:

| Node | Note says | Actually |
|---|---|---|
| `Webhook Trigger` | expects `{vendor_id, bill_number, organization_id}` | receives the full `{bill: {...}}` record; `bill_id` is what matters |
| `Normalise Input1` | the only place to change hard-coded fallbacks | the org id placeholder also appears in the MCP, custom-field and Cliq nodes |
| `Build Form + Page Images` | first 3 + last 3 pages if long | every page is sent; `MAX_PASSES` is unused |
| `Merge Extraction Pass` | stops at the pass limit | stops at the sweep limit (5), after a verification sweep |
| `Render PDF Pages` | on failure, continues text-only | retries at lower dpi, then the embedded-JPEG fallback, then text-only |
