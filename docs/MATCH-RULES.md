# Match rules

Read from [`src/matchenginefixed3.js`](../src/matchenginefixed3.js), the engine the live workflow runs.
The rules note on the original canvas was out of date in several places, so this file follows the code.

"PDF" means the value the model extracted from the vendor's PDF. "Books" means the value in the
Zoho Books bill.

## Check types

| Type | Passes when |
|---|---|
| hard | Each hard check has its own comparison, described below. Most trim spaces and ignore case. |
| tolerance | The difference is at most **₹1** or at most **0.5%** of the Books value, whichever is larger. |
| derived | A rule computed from the PDF values alone, or from Books and the PO. |
| info | Shown and not scored. |

**Verdict:** `CLEAN` if no check failed, otherwise `FLAGGED`. A normal run reports 33 checks: 1–12,
28–39, the line-count check, and 40–47. The 15 per-line fields (13–27) are reported separately and
do not count toward the verdict (see [known limits](#known-limits)).

## Header (1–12)

| # | Check | Rule |
|---|---|---|
| 1 | Vendor name | First normalised: `Pvt` = `Private`, `Ltd` = `Limited`, `&` = `and`, and spaces, `.` and `,` removed. **Also passes** when the names differ but the GSTINs match exactly (a trading or franchise name). **Skipped** (passes) when either name contains `amazon` or `flipkart`: marketplace invoices carry the third-party seller's name. |
| 2 | Vendor GSTIN | Trimmed, case-insensitive, otherwise exact. |
| 3 | Vendor PAN | Against Books `pan_no` when it is set. Otherwise characters 3–12 of each side's GSTIN are compared (the PAN is embedded in the GSTIN). |
| 4 | Vendor state | Both sides reduced to a plain state name, so `07-Delhi`, `DL` and `Delhi` are equal. When Books has no billing state, it is taken from the GSTIN's first two digits, then from `source_of_supply`. |
| 5 | Place of supply | The 2-digit code in the PDF's place of supply is accepted if it equals the vendor's state code or the buyer's. The buyer's state comes from the GSTIN inside Books `branch_name` (or `location_name`), written `State:GSTIN`, so a company with several GST registrations works. A missing code, or one matching neither, is treated as a misread and replaced by the buyer's state. The result must equal Books `destination_of_supply` (or `place_of_supply`). |
| 6 | Bill number | Trimmed, case-insensitive, otherwise exact. `ABC/12` and `ABC-12` differ. |
| 7 | Bill date | Passes if Books has the bill in the **same month or the following month**. Bills often arrive after month end, so a later booking is allowed. |
| 8 | Due date | If the PDF prints no due date, it is computed as bill date + payment terms in days, or + 60 when no terms are printed. Compared as a `YYYY-MM-DD` string with Books. |
| 9 | PO reference | Digits only on both sides (`PO-00042` = `00042`). Both must be non-empty. |
| 10 | Reverse charge | Yes/no on both sides must agree. See [known limits](#known-limits). |
| 11 | Currency | Defaults to INR on both sides. |
| 12 | Exchange rate | tolerance. |

## Line items (13–27)

- **Line count** (`13-27_count`, hard): the PDF and Books must have the same number of lines. If they
  differ, the bill fails this check and the per-line comparison is skipped.
- If the counts match, each PDF line is paired with its best Books line, in any order:
  - HSN match: +3;
  - rate within tolerance: +3;
  - same quantity: +2;
  - first word of the description found in the Books name: +1.

  A pair needs a score of at least 3, and each Books line is used once.
- For every pair, `line_item_analysis` records a match flag for item code, description, HSN, quantity,
  unit, rate, item value, discount, taxable value, tax %, CGST, SGST, IGST, cess and line total.
  **These flags do not change the verdict.**

## Totals (28–39)

| # | Check | PDF vs Books | Type |
|---|---|---|---|
| 28 | Subtotal | `subtotal` vs `sub_total` | tolerance |
| 29 | Total discount | vs `discount_total` | tolerance |
| 30 | Total CGST | vs the sum of Books `taxes[]` entries whose name contains `CGST` | tolerance |
| 31 | Total SGST / UTGST | same, for names containing `SGST`. `UTGST` entries are not counted. | tolerance |
| 32 | Total IGST | same, `IGST` | tolerance |
| 33 | Total cess | vs `tax_total_cess` | tolerance |
| 34 | Total tax | vs `tax_total` | tolerance |
| 35 | Freight | vs `shipping_charge`, a field Books bills don't have (so Books reads 0) | tolerance |
| 36 | Other charges | vs `adjustment` | tolerance |
| 37 | TDS / TCS | Shown only. TDS is withheld by the buyer, so a vendor's invoice never shows it. | info |
| 38 | Round-off | vs `adjustment` | tolerance |
| 39 | Grand total | vs Books `sub_total + tax_total`. Books `total` is net of TDS and would never match the invoice. Freight and adjustment are left out of this sum. | tolerance |

## Derived (40–47)

| # | Check | Rule |
|---|---|---|
| 40 | GSTIN validity | The **PDF** GSTIN must have the format `NNAAAAANNNNAXZX` and pass the GSTIN mod-36 checksum on the 15th character. One misread character fails it, and the detail reports the expected checksum character. A malformed GSTIN reports "Regex failed". |
| 41 | Tax type | Vendor state = place of supply (as resolved in #5) → CGST must be above 0 and IGST 0. Different states → IGST above 0 and CGST 0. SGST is not looked at. |
| 42 | Tax recomputation | For each PDF line, `taxable × rate%` must equal CGST + SGST + IGST + cess, within tolerance. |
| 43 | Line sum | The sum of the PDF lines' taxable values must equal the PDF subtotal. |
| 44 | PDF arithmetic | subtotal − discount + tax + freight + other charges − round-off must equal the PDF grand total. |
| 45 | HSN rate | The line's tax % must be an allowed slab for its HSN/SAC code (looked up by the full code, then by the first 4 digits). The table is a short example: 3004/3003 at 5 or 12%, 2941 at 5%, 3822 at 18%, and a few service codes at 18%. Codes not in the table pass. |
| 46 | Duplicate bill | Fails if an earlier audit of the same bill number was `CLEAN`. See [known limits](#known-limits). |
| 47 | 3-way match | No PO linked: passes with a warning. Otherwise each Books line is matched to a PO line by `item_id`, taking the first match across all linked POs. The billed quantity must equal the PO's **ordered** quantity, and the rate must be within tolerance. A Books line with no PO line is an issue. If any PO line has `quantity_received > 0`, the bill is treated as goods, and billing more than was received is an issue (**overbilling**). If none has, it is treated as a service bill and the receipt check is skipped. |

## When there is nothing to compare

| Situation | Effect |
|---|---|
| No attachment on the bill, or the document is a payment receipt or "other" | Every check is forced to fail as **unverified**, including #37. Every id from 1 to 47 is listed, plus an "Attachment missing" or "Vendor / supplier bill missing" entry: 49 entries, `verified_fields_count` 0. |
| The PDF was read but has no readable line items | The count check, 42, 43, 45, 47 and the 15 line fields become unverified, giving 48 entries in total. The header and totals are still checked. The verdict is always `FLAGGED`. |

## Known limits

Each one is pinned by a test named `known limit:` in `tests/match-engine.test.mjs`. They are described,
not fixed, because this repo mirrors the production workflow.

1. **Per-line mismatches don't flag a bill.** The 15 per-line flags only feed `line_item_analysis`.
   Checks 42 and 45 look only at the PDF's own lines. So a wrong HSN or rate typed on one Books line
   leaves the verdict `CLEAN`, unless it changes a Books total or differs from the PO (#47).
2. **Per-line taxes are compared with fields Books doesn't send.** The engine reads `cgst_amount`,
   `sgst_amount`, `igst_amount` and `tax_amount` on Books lines, but Books keeps per-line tax in
   `line_item_taxes[]`. The flags for the taxes actually charged, and for line total, therefore show
   `false` even on a clean bill. Because of limit 1, the verdict is not affected.
3. **Reverse charge (#10)** reads `is_reverse_charge_applicable`, but Books sends
   `is_reverse_charge_applied`. The Books side always reads "no", so a real reverse-charge bill always
   fails #10.
4. **Duplicate bill (#46) never fires.** It looks for earlier audit rows in the node's input items. In
   the live path those items are the PO lookup results, or the `Split PO IDs` items when no lookup is
   needed. Neither has a `bill_number`. The live run writes no audit row; the record of an audit is
   the Books comment and the Error Count field.
5. **No PO on either side fails #9.** The check passes only when both PO references are non-empty.
6. **Freight and other charges fail the bill.** #39 compares the PDF grand total with Books
   `sub_total + tax_total`, so any freight or other charge above ₹1 fails it, even when Books is right.
   Freight also fails #35: it is compared with `shipping_charge`, which a Books bill does not have.
   Other charges also fail #38, because round-off is compared with the same `adjustment` field.
7. **A bill with no GST fails #41.** Exempt and nil-rated bills have neither CGST nor IGST.
8. **Billing part of a PO fails #47.** The billed quantity is compared with the ordered quantity, not
   with what remains to be billed.
9. **UTGST is not added to #31.** Only tax names containing `SGST` are summed.
10. **PO response shape.** The bill lookup accepts the bill nested one level deeper
    (`text.data.bill`), which the Books MCP server sometimes returns. The engine's PO lookup reads only
    `text.purchaseorder`. If a PO came back nested, the bill would be treated as having no PO, and
    #47 would pass with a warning.
11. **Buyer-state fallback.** If `branch_name` holds no GSTIN, the buyer's state defaults to `05`
    (Uttarakhand), and #5 can fail for a buyer branch registered elsewhere.
