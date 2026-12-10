# Fixtures

All data here is **synthetic**. The vendor, the buyer, GSTINs, PO numbers and amounts are invented.
The GSTINs pass the real mod-36 checksum, so check 40 behaves as it would on a real bill:

| GSTIN | Used as |
|---|---|
| `05ABCDE1234F1Z6` | vendor (Uttarakhand, state 05) |
| `05AAAAA0000A1Z8` | buyer branch (Uttarakhand) |
| `07AAAAA0000A1Z4` | buyer branch (Delhi), not used by default |
| `27ABCDE1234F1Z0` | an out-of-state vendor (Maharashtra, 27) |

| File | Shape | Comes from, in the live workflow |
|---|---|---|
| `extracted-bill.json` | the filled extraction form | `Parse Extracted Bill` (AI reading the vendor's PDF) |
| `books-bill.json` | a Zoho Books bill | `Get Bill — For Audit Compare1` (Books MCP `get_bill`) |
| `purchase-order.json` | a Zoho Books purchase order | `MCP Client2` (Books MCP `get_purchase_order`) |
| `extraction-pages.json` | what each page of a 3-page PDF "says" | input to the scripted model in `tests/extraction-loop.test.mjs` |

`books-bill.json` keeps only the fields the match engine reads, with names checked against a real
Books bill payload (for example `is_reverse_charge_applied`, `line_item_taxes`, `taxes[]`). Where the
engine reads a field Books does not send (`shipping_charge`, per-line `cgst_amount`), the fixture leaves
it out, as Books does. It is not a full Books record, and the ids are short placeholders, not Books'
long numeric ids.
