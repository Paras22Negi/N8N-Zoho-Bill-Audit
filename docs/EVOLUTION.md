# How the workflow got here

The workflow was created in June 2026 by another developer. I took it over at the start of
November 2026. Dates are 2026. "I" below means my changes. Everything else was in place before me or
was added by others.

## What I inherited (June to October)

By the time I started, the workflow already:
- received bills from a Zoho Books webhook, with a random start delay and a 10-minute duplicate guard;
- read the PDF's text layer, with Mistral OCR when there was almost no text;
- extracted the bill in one call to `deepseek-v4-flash`;
- fetched linked purchase orders and ran the match engine;
- posted the result as a Books comment, an Error Count field and a Cliq alert;
- had an error-branch retry pattern on its HTTP and MCP calls.

The canvas also held several earlier generations, no longer connected to the trigger. They show how the
design moved:

| Then | Now |
|---|---|
| A short single-shot GPT-4.1 prompt over the text layer | A multi-pass form-filling loop with page images and a batch protocol |
| OAuth token requests built from HTTP nodes, with credentials inside the nodes | Tokens read from a Data Table, refreshed by a separate workflow |
| Page rendering on a free host, with a wake-up loop for cold starts | My PDF render service on Zoho Catalyst (shared with the artwork review), with validation and fallbacks |
| Match engine v1: one PO, IGST read from a field that doesn't exist | `matchenginefixed3`: several POs merged, taxes read from `taxes[]`, buyer state from the branch GSTIN, order-independent line matching, GSTIN trusted over a differing trade name, marketplace vendors, "unverified" handling |
| An audit Data Table for duplicate detection, and an auto-approve call | Neither is connected in the current version. The record of an audit is the Books comment and the Error Count field. |

These leftovers were removed from the published JSON. See
[ARCHITECTURE.md](ARCHITECTURE.md#leftovers-removed).

## Timeline of my changes

| Date | Problem | Change |
|---|---|---|
| 1–3 Nov | About 150 runs failed in three days. The bills themselves were fine. | Zoho Books' MCP server sometimes nests the bill one level deeper (`content[0].text.data.bill`). The workflow now reads both shapes, and missing `bill_id`, failed `get_bill` and missing attachments raise clear errors. Before, a bill with no attachment showed as a successful run. Three test bills passed: one with a PO, one without, one in USD. |
| 4 Nov | A bank-charge bill made the model run for about 9 minutes and use all 32,768 output tokens, returning an empty string. The parse step crashed with no useful message. | Clear errors for empty and truncated model output. |
| 4 Nov | Single-shot extraction either got everything or nothing, with no way to know what was missed. | **Form-filling loop.** The workflow holds an empty form. The model fills what it can in each call and gives a status for each field it leaves empty. The loop continues until the form is complete (capped at 3 passes at first). The form is kept in workflow state rather than chat memory, because a model can overwrite chat memory. |
| 4 Nov | Some PDFs have a garbled text layer longer than 20 characters, so they never reach OCR. | **Page images.** Each page is rendered and sent alongside the text, a technique I reused from another internal workflow. The model moved from `deepseek-v4-flash` to `qwen/qwen3.7-flash` to accept images. On the bank-charge bill (one test bill), extraction went from all fields empty to complete in one pass. |
| 5 Nov | A 1-page bill hit the 3-pass cap with line items still open. | The fixed pass cap was replaced by the sweep rules on 15 Nov (below). |
| 15 Nov | A page-compression step, added the day before by someone else, ran on every page and failed when several bills arrived in the same second. | Gated it to pages over 2 MB, with the original page used if compression fails. Re-ran the 9 bills (10 failed runs); all succeeded. |
| 15 Nov | A 10-page bill came back with no grand total. The last batch marked it "not in PDF" without the model ever seeing the page that had it. | **Every page is read before anything counts as missing.** At most 2 pages per call. A field is absent only when every batch says so. Up to 5 sweeps, then a mandatory verification sweep that repeats until it corrects nothing. The re-run returned a complete, verified total. |
| 15 Nov | A scanned bill's rendered PNG arrived truncated (the header said 2.02 MB, 1.75 MB arrived). The model saw a mostly black page. | `Check Rendered Pages` validates every PNG chunk and CRC and retries at lower dpi (200 → 150 → 120 → 100). |
| 15 Nov | Every dpi still came back corrupt for that bill. | `Embedded Image Fallback` takes the original JPEG straight out of the PDF bytes, with no re-rendering. |
| 15 Nov | Why were renders corrupt? | The render code was fine: it produced valid images locally across 128 renders, single- and multi-threaded. Calls to the hosted service lost data in whole 3 KB blocks on responses of about 0.4 MB or more, while still returning HTTP 200 with valid JSON. I proposed chunked responses with checksums; that was not built. The lower-dpi retries and the embedded-JPEG fallback work around it for scanned bills. |

## Added by others in the same period, not by me

Around 14–15 November:
- the page split and `Bill Page Rendered?` check;
- the page-compression node;
- page batching by size (later tightened to the 2-page rule above);
- the "Attachment missing" audit path (instead of an error);
- the PO-lookup gate;
- the comment-result validator and the comment header;
- the payment-receipt / "other" document type;
- the "unverified" handling in the match engine;
- changes to the AI retry node.
