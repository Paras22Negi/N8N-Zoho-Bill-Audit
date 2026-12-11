# Vendor Bill Audit (n8n)



https://github.com/user-attachments/assets/fb6f6207-6bef-44fc-b5de-fd28a3af40a9



An n8n workflow that checks every vendor bill entered in Zoho Books against the vendor's own PDF.
When someone in accounts saves a bill in Books, the workflow:
1. downloads the attached PDF and reads it with a vision model;
2. compares what the PDF says with what was typed into Books, field by field;
3. compares it with the linked purchase order and what the warehouse received.

The result goes back onto the bill as a comment and an error count. The accounts team gets a chat
alert when anything doesn't match.

It replaces a manual step: an accountant opening each PDF next to the Books entry and checking the
vendor's tax ID, the tax split, the totals and the PO quantities by eye.

> **Credit.** Another developer started this workflow in June 2026. I took it over in November 2026
> and extended it. My main changes:
> - fixed the crash behind about 150 failed runs;
> - rebuilt extraction as a multi-pass, form-filling loop over page images that reads every page and
>   then verifies itself;
> - made page rendering check itself, with fallbacks.
>
> Details are under [What I changed](#what-i-changed). The comparison engine
> (`src/matchenginefixed3.js`) and the PO match were already in place: I document them here but did
> not write them.

<details>
<summary><b>Indian GST terms used here</b></summary>

| Term | Meaning |
|---|---|
| GSTIN | A business's 15-character GST registration number. The first two digits are the state; characters 3–12 are its PAN (income-tax id); the last is a checksum. |
| CGST + SGST / IGST | GST on a sale within one state is split into central (CGST) and state (SGST, or UTGST in union territories) halves. Between states it is a single IGST. The split must match the states. |
| Place of supply | The state where the supply is taxed. It decides CGST+SGST vs IGST. |
| HSN / SAC | Product and service codes. They determine the tax rate. |
| TDS | Tax the **buyer** withholds when paying. It never appears on the vendor's invoice. |
| Reverse charge (RCM) | The buyer, not the vendor, pays the GST. |
| GRN | Goods received note: what the warehouse actually received against a PO. |
| 3-way match | Bill vs purchase order vs goods received. |

Zoho Books is the accounting system, WorkDrive is Zoho's file storage, Cliq is Zoho's team chat. MCP
(Model Context Protocol) servers are how the workflow calls Zoho's APIs.
</details>

## What happens to one bill

```mermaid
flowchart LR
  A[Books saves a bill<br/>webhook] --> B[random 5-59 s wait<br/>+ 10 min dedup]
  B --> C[get bill + PDF<br/>from Books / WorkDrive]
  C --> D[PDF text layer<br/>OCR if empty]
  D --> E[render pages to images<br/>validate, retry, fallback]
  E --> F[AI fills a 31-field form<br/>2 pages per call, verify sweep]
  F --> G[get Books bill + POs]
  G --> H[match engine<br/>33 checks]
  H --> I[Books comment<br/>+ Error Count field]
  H --> J[Cliq alert<br/>if anything failed]
```

The engine defines 47 rules. The 15 per-line fields (13–27) are reported as a line-by-line analysis,
with one scored "line count" check, so a normal bill gets **33 scored checks**.

Details of every stage are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Every rule the engine
applies, read from the code, is in [docs/MATCH-RULES.md](docs/MATCH-RULES.md).

## Run it locally (no Zoho, no n8n, no API keys)

The Code nodes in `src/` are the workflow's own JavaScript, extracted unchanged apart from
placeholder values. `tests/harness.mjs` gives them the `$('Node')` / `$input` / `items` objects n8n
normally provides, so they run in plain Node. The data is synthetic (see [fixtures/](fixtures/)).

```bash
node --test               # match engine + extraction loop tests
node scripts/demo.mjs     # prints the Books comment the workflow would post for 5 sample bills
```

Node 20 or newer, no `npm install` needed.

What the demo prints for a bill where the warehouse received 8 of the 10 kits billed:

```
=== overbilled: Billed 10 kits, warehouse received 8
verdict FLAGGED | failed 1/33 | Books "Error Count" field -> 1 | Cliq alert: yes
--- Books comment ---
Audit Result: FLAGGED
Failed Checks: 1/33

3-Way Match — Bill vs PO vs GRN
PDF: - | Books: -
{"po_number":"PO-00042", ... "issues":[{"line":1,"issue":"Overbilling: billed=10 > received=8", ...}]}
```

The comment text is produced by the expression copied verbatim from the `MCP Client6` node, so it is
exactly what an accountant sees in Books.

The extraction tests replace the AI with a scripted reader that only "sees" the pages in the
current batch. The loop around it (`Prepare Pass`, `Merge Extraction Pass`, `Parse Extracted Bill`)
is the real code. One test makes the reader misread a total on the first pass (6013 instead of 6018)
and shows the verification sweep correcting it.

## Results

From the executions n8n still keeps (it deletes older ones after about two weeks):

| | |
|---|---|
| Window | 5 to 10 December 2026 (about 5.4 days) |
| Runs | 256 |
| Succeeded | 254 (99.2%) |
| Typical run | 1.5 to 4 minutes (shortest 15 s, longest about 22 min) |

This is the rate at which runs **finished**, not extraction accuracy. No accuracy figure was ever
measured, so none is claimed. Runs are not distinct bills: re-triggers are counted too.

Before the November fixes, about 150 runs failed in three days (1 to 3 November 2026).

## What I changed

All dates are 2026.

- **Response-shape crash (3 Nov).** About 150 runs had failed since 1 Nov. Zoho Books' MCP server
  sometimes returns the bill one level deeper (`content[0].text.data.bill`), and the workflow crashed
  on it. It now accepts both shapes, and a missing `bill_id`, a failed `get_bill` or a missing
  attachment raises a clear error. Until then, a bill with no attachment stopped silently and showed
  as a successful run. (Someone else later turned the missing-attachment error into the "Attachment
  missing" audit comment.)
- **Empty model output (4 Nov).** One bank-charge bill used all 32,768 output tokens and returned an
  empty string, which crashed the parser with no useful message. I made empty or truncated output
  raise a clear error. In the form-filling loop below, such an answer is now retried twice for the
  same batch before the loop moves on; the run stops only if a critical field is still missing at
  the end, and the error then names the last AI note.
- **Form-filling extraction (4 Nov).** One prompt used to ask for the whole bill in one answer: it got
  everything or nothing, with no way to tell what was missed. Now the workflow holds an empty 31-field
  form, and the model fills it over several calls. Each time, it gives a reason for every field it
  leaves empty (`not_in_pdf` or `unreadable`).
- **Page images and a vision model (4 Nov).** Some PDFs have a text layer that is garbled but longer
  than 20 characters, so they never reached OCR. The workflow now renders each page to an image and
  sends the images too, a technique I reused from another internal workflow. The pages are rendered
  by the PDF service I built and maintain on Zoho Catalyst (the same one my artwork review uses). To
  support images I switched the model from `deepseek-v4-flash` to `qwen/qwen3.7-flash`.
- **Every page read before anything counts as missing (15 Nov).** A 10-page bill came back with no
  grand total: the last batch marked it "not in PDF" without the model ever seeing the page that had
  it. The 3-pass cap is replaced by these rules:
  - at most 2 pages per call;
  - a field is absent only when **every** batch says so;
  - up to 5 sweeps over all pages;
  - after the form is full, a verification sweep re-reads every page, and repeats until a sweep
    corrects nothing.

  This costs up to about 25 calls for a 10-page bill. I accepted that: a total missed on page 9 gives
  a wrong verdict, and a wrong verdict makes the whole run worthless, however cheap it was.
- **Broken page renders (15 Nov).** Some rendered PNGs arrived truncated, and the model saw a mostly
  black page.
  - `Check Rendered Pages` walks every PNG chunk, checks its CRC, and retries at
    200 → 150 → 120 → 100 dpi.
  - When every render fails, `Embedded Image Fallback` pulls the original JPEG out of the PDF's bytes.
  - I narrowed the cause to the hosted render path: the same code rendered valid images locally, while
    hosted responses over about 0.4 MB lost data in 3 KB blocks yet still returned HTTP 200. It is
    not fixed at the source; the two steps above work around it.
- **Compression gate (15 Nov).** A page-compression step, added the day before by someone else, ran on
  every page and failed when several bills arrived in the same second. I limited it to pages over
  2 MB, with the original page used if compression fails. I then re-ran the 9 bills that had failed;
  all succeeded.

The dated history, including what was there before me, is in [docs/EVOLUTION.md](docs/EVOLUTION.md).

## Known limits (documented, not fixed: this repo mirrors production)

Each limit in the match engine is pinned by a test named `known limit:` in
`tests/match-engine.test.mjs`. The full list and causes are in
[docs/MATCH-RULES.md](docs/MATCH-RULES.md#known-limits). The ones a user would notice:

- Any freight or "other charges" on a bill fails the grand-total check, even when Books is right.
- A genuine reverse-charge bill is always flagged: the check reads a field name Books doesn't send.
- A bill with no GST, a bill with no PO reference, and a bill for part of a PO are all flagged.
- A wrong value on a single line item (HSN, rate, quantity) does not flag the bill unless it changes a
  total.
- The duplicate-bill check never fires.

In the workflow itself (see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)):

- The AI retry loop's counter never increases, so retryable provider errors are retried without a cap.
  The custom-field and Cliq write-backs also retry without a cap.
- The three write-backs run one after another, so if posting the comment fails, the Error Count field
  and the chat alert are skipped too.

## Side note: experience and pathway

This section covers what the rest of the README leaves out: how I tracked down the problems, where my first reading was wrong, and what I would do next. All dates are 2026.

**First approach**
- **Bad input?** My first guess for the early-November failures was that the webhook was sending incomplete data, so I asked for clear "this is missing" errors. I opened five of the failed runs. All five had complete payloads and all five failed at the same node, so I looked at the shape of the Books response instead. I didn't go through the other failed runs one by one. New bills showed whether the fix worked.
- **Where the form lives.** The form-filling loop started as my idea to keep the form in the agent's chat memory and loop until the model said it was finished. Before it was built, the form moved into workflow state. I also changed what "finished" means: the model checks the form against the PDF. A test that every field is filled would loop forever on a bill that simply doesn't print some field.
- **Why page images.** I had already used page images in October on a ledger-reconciliation workflow I maintain. There, a prompt rule telling the model which row held the closing balance didn't stop it misreading the table. Showing it the rendered page did. That is why I went to images here instead of writing more prompt rules.

**What broke in production**
- **Tests on the wrong version.** My first test runs ran the old code. n8n's production webhook only runs the published version, and my fix was still a draft. Lesson: check which version a test run used before trusting its result.
- **My own bug.** The fallback I wrote for failed page compression used a helper that n8n Code nodes don't allow. Soon after I published it, it crashed a bill with a large page. I rewrote it to reuse the original page's reference instead of reading its bytes, then re-ran that bill, and it succeeded.
- **A clear scan that looked unreadable.** At first one scanned bill looked like a bad scan: OCR returned nothing and the model called the page "mostly black". The original PDF turned out to be a clear invoice. The PNG the model had been sent was what was broken. Lesson: check what the model actually received before blaming the document.
- **The compression errors, misread.** I first put them down to the image tool failing when several runs hit it at once. Once I found the truncated renders, the more likely cause was damaged PNGs reaching the compressor, so the 2 MB gate treated a symptom. The render check and the embedded-JPEG fallback work around the real problem.
- **Silent damage before the check.** Until the render check existed, nothing noticed a damaged page image. If a bill had a good text layer, it was read from the text alone and the run looked normal. So some earlier runs may have been read without a usable image. That was never measured.
- **Probing the render service (mine) directly.** I called it from outside n8n with the problem PDF. At 50 dpi (a PNG of about 233 KB) the image arrived whole. Larger responses lost a different amount on identical calls, so it isn't a fixed size cap. Gzip on the wire didn't help. I found no documented response-size limit, and the 30-second request timeout didn't explain it. An n8n test run with no other bill rendering still got four damaged renders, which ruled out concurrency. A render that takes 0.3 s on my laptop took 12–70 s on the hosted instance.

**Trade-offs I chose**
- **No mass re-run of the ~150 failed runs.** Each re-run posts a real Books comment and can send a chat alert, and many of the failed runs were probably the same bill retried. After three test bills passed, I let new bills confirm the fix. When failures came back in mid-November, I re-ran each distinct bill once, and only if it had no later successful run.
- **A narrow embedded-image fallback.** It only helps when a page is a scan stored as a JPEG. A normal digital PDF has no single picture to pull out, other image encodings aren't handled, and page rotation and cropping are ignored. In return it sends the original scan at full resolution, with no re-rendering. The first bill it recovered was stored sideways, and the model still read it.
- **Checking before publishing.** Publishing in n8n sends the whole draft live, including edits someone else has saved but not published. Someone else was editing this workflow at the same time, so before each publish on 15 Nov I checked who had saved since my last version.

**Where it could go next**
- **Safe large renders at the source.** Render once, keep the image for a few minutes, and let n8n fetch it in sections of about 128 KB, each with a checksum, retrying any bad section. One catch: the service can run more than one instance. A section request may reach an instance that doesn't hold the image, and n8n must then ask for a new render. For the problem scan, JPEG instead of PNG would also shrink a 200 dpi page from about 2.6 MB to about 0.66 MB of base64.
- **Fail softer.** Turn an unreadable document into an audit result ("Document unreadable") instead of a failed run. Add a timeout to the model step, which today has only an output-token cap.

## Repository layout

| Path | What |
|---|---|
| `workflows/bill-audit.json` | the sanitized workflow, importable into n8n |
| `src/` | every Code node, one file each |
| `prompts/ai-agent.md` | the extraction prompt |
| `tests/` | harness and tests (`node --test`) |
| `fixtures/` | synthetic bill, Books record, PO and page contents |
| `scripts/demo.mjs` | prints the Books comment for sample bills |
| `docs/` | architecture, match rules, history |

## What is a placeholder

The workflow was exported from production and cleaned. Every company-specific value was replaced with
a `YOUR_…` or `YOUR-…` placeholder: org ids, MCP endpoints, Cliq company and channel, Data Table ids,
the webhook path, the render service host and credential names. GSTINs and PANs in the fixtures are
dummies that pass the real checksum, for example `05ABCDE1234F1Z6` and `ABCDE1234F`. Where the
original code named the buyer, it now says `ExamplePharma`.

Before export, I removed nodes from earlier versions of the workflow that were still on the canvas but
no longer connected to the trigger. They are described in [docs/EVOLUTION.md](docs/EVOLUTION.md).
Node notes were kept as in production; the out-of-date ones are listed in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#node-notes-that-are-out-of-date).

Some code comments are in Hinglish (Hindi written in Latin script, mixed with English). They are left
as written so `src/` matches the workflow.

## To run it in your own n8n

You would need:
- Zoho Books with a workflow rule that POSTs the bill to the webhook;
- a Zoho MCP server for Books;
- WorkDrive for the attachments;
- a Data Table holding OAuth tokens, refreshed by a separate workflow;
- an OpenRouter key;
- Mistral (for OCR);
- the PDF render service (my own, also used by the artwork review; source in
  [N8N-Artwork-Compliance-Review](https://github.com/Paras22Negi/N8N-Artwork-Compliance-Review/tree/main/extractor),
  endpoint `/render-page`).

Then fill in every placeholder. **The webhook has no authentication. Add some before exposing it.**
