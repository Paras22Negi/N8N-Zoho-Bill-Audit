// Each test feeds synthetic data through the workflow's real match engine (src/matchenginefixed3.js).
// Run: node --test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runMatchEngine, runCodeNode, baseCase, check, failedIds } from './harness.mjs';

test('clean intra-state bill: every check passes', async () => {
  const r = await runMatchEngine(baseCase());
  assert.equal(r.verdict, 'CLEAN');
  assert.equal(r.failed_checks_count, 0);
  assert.equal(r.source_status, 'available');
  // "Pvt. Ltd." on the PDF vs "Private Limited" in Books is the same name
  assert.equal(check(r, 1).pass, true);
  // no due date printed: bill_date + 30 days payment terms = Books due date
  assert.equal(check(r, 8).pdfVal, '2026-10-01');
  assert.equal(check(r, 8).pass, true);
  // physical goods: received quantities are checked against billed quantities
  assert.match(check(r, 47).label, /GRN/);
});

test('totals within ±₹1 still pass (#39 tolerance)', async () => {
  const c = baseCase();
  c.extracted.grand_total = 6018.6;
  const r = await runMatchEngine(c);
  assert.equal(check(r, 39).pass, true);
});

test('IGST charged on an intra-state bill fails #41', async () => {
  const c = baseCase();
  Object.assign(c.extracted, { total_cgst: 0, total_sgst: 0, total_igst: 918 });
  c.extracted.line_items.forEach((li) => { li.igst = li.cgst + li.sgst; li.cgst = 0; li.sgst = 0; });
  const r = await runMatchEngine(c);
  assert.equal(r.verdict, 'FLAGGED');
  assert.ok(failedIds(r).includes(41));
  assert.match(check(r, 41).detail, /Intra-state/);
  // Books has CGST+SGST, so the per-tax totals disagree too
  assert.ok(failedIds(r).includes(30) && failedIds(r).includes(32));
});

test('inter-state vendor charging IGST is correct', async () => {
  const c = baseCase();
  Object.assign(c.extracted, { vendor_gstin: '27ABCDE1234F1Z0', vendor_state: 'Maharashtra', place_of_supply: '05-Uttarakhand', total_cgst: 0, total_sgst: 0, total_igst: 918 });
  c.extracted.line_items.forEach((li) => { li.igst = li.cgst + li.sgst; li.cgst = 0; li.sgst = 0; });
  Object.assign(c.books, { gst_no: '27ABCDE1234F1Z0', source_of_supply: 'MH', taxes: [{ tax_name: 'IGST18 (18%)', tax_amount: 918 }] });
  const r = await runMatchEngine(c);
  assert.equal(check(r, 41).pass, true);
  assert.match(check(r, 41).detail, /Inter-state/);
  assert.equal(r.verdict, 'CLEAN');
});

test('a misread GSTIN fails the checksum (#40) and the GSTIN match (#2)', async () => {
  const c = baseCase();
  c.extracted.vendor_gstin = c.extracted.vendor_gstin.slice(0, -1) + '5'; // last character misread (6 -> 5)
  const r = await runMatchEngine(c);
  assert.equal(check(r, 40).pass, false);
  assert.match(check(r, 40).detail, /Checksum mismatch \(expected 6, got 5\)/);
  assert.equal(check(r, 2).pass, false);
});

test('bill date: next month is allowed, two months later fails (#7)', async () => {
  const c = baseCase();
  c.books.date = '2026-10-05';
  assert.equal(check(await runMatchEngine(c), 7).pass, true);
  c.books.date = '2026-11-02';
  const r = await runMatchEngine(c);
  assert.equal(check(r, 7).pass, false);
  assert.match(check(r, 7).note, /\+2 months/);
});

test('billing more than was received fails the 3-way match (#47)', async () => {
  const c = baseCase();
  c.purchaseOrders[0].line_items[0].quantity_received = 8;
  const r = await runMatchEngine(c);
  assert.equal(check(r, 47).pass, false);
  assert.deepEqual(check(r, 47).detail.issues.map((i) => i.issue), ['Overbilling: billed=10 > received=8']);
});

test('PO with nothing received is treated as a service bill (#47, GRN skipped)', async () => {
  const c = baseCase();
  c.purchaseOrders[0].line_items.forEach((li) => { li.quantity_received = 0; });
  const r = await runMatchEngine(c);
  assert.equal(check(r, 47).pass, true);
  assert.match(check(r, 47).label, /service bill/);
});

test('rate on the bill differs from the PO rate (#47)', async () => {
  const c = baseCase();
  c.purchaseOrders[0].line_items[1].rate = 110;
  const r = await runMatchEngine(c);
  assert.equal(check(r, 47).pass, false);
  assert.match(check(r, 47).detail.issues[0].issue, /Rate mismatch: bill=120, PO=110/);
});

test('no linked PO: #47 is skipped with a warning', async () => {
  const c = baseCase();
  c.purchaseOrders = [];
  c.books.line_items.forEach((li) => { delete li.purchaseorder_id; });
  const r = await runMatchEngine(c);
  assert.equal(check(r, 47).pass, true);
  assert.equal(r.warning_count, 1);
});

test('vendor name: trading name with the same GSTIN passes, different GSTIN fails (#1)', async () => {
  const c = baseCase();
  c.extracted.vendor_name = 'Northwind Scientific (city counter)';
  assert.equal(check(await runMatchEngine(c), 1).pass, true);
  c.extracted.vendor_gstin = '27ABCDE1234F1Z0';
  assert.equal(check(await runMatchEngine(c), 1).pass, false);
});

test('marketplace vendor: seller name differences are expected (#1)', async () => {
  const c = baseCase();
  c.books.vendor_name = 'Amazon Seller Services';
  c.extracted.vendor_name = 'Some Third-Party Seller';
  const r = await runMatchEngine(c);
  assert.equal(check(r, 1).pass, true);
  assert.match(check(r, 1).note, /Marketplace/);
});

test('missing attachment: nothing can be verified, all 47 checks are marked unverified', async () => {
  const [missing] = await runCodeNode('build-missing-attachment-audit.js');
  const c = baseCase();
  c.extracted = JSON.parse(missing.json.output);
  const r = await runMatchEngine(c);
  assert.equal(r.verdict, 'FLAGGED');
  assert.equal(r.summary_error, 'Attachment missing');
  assert.equal(r.verified_fields_count, 0);
  for (let id = 1; id <= 47; id++) {
    const all = r.all_checks.filter((x) => x.id === id);
    assert.ok(all.length > 0 && all.every((x) => x.verification_status === 'unverified'), `check ${id}`);
  }
});

test('payment receipt instead of an invoice is treated as no source document', async () => {
  const c = baseCase();
  c.extracted.document_type = 'payment_receipt';
  const r = await runMatchEngine(c);
  assert.equal(r.summary_error, 'Vendor / supplier bill missing');
  assert.equal(r.verified_fields_count, 0);
});

test('line items unreadable: line checks become unverified, header checks still run', async () => {
  const c = baseCase();
  c.extracted.line_items = [];
  const r = await runMatchEngine(c);
  assert.equal(r.summary_error, 'Line items missing');
  assert.equal(check(r, 2).pass, true);
  assert.equal(check(r, 13).verification_status, 'unverified');
  assert.equal(check(r, 47).verification_status, 'unverified');
});

// ---- Behaviour documented as a known limit in docs/MATCH-RULES.md ----

test('known limit: a wrong HSN on one line shows in line_item_analysis but does not flag the bill', async () => {
  const c = baseCase();
  c.extracted.line_items[1].hsn_sac = '4802';
  const r = await runMatchEngine(c);
  assert.equal(r.line_item_analysis[1].hsn_match, false);
  assert.equal(r.verdict, 'CLEAN');
});

test('known limit: #10 reads is_reverse_charge_applicable, but Books sends is_reverse_charge_applied', async () => {
  const c = baseCase();
  c.extracted.reverse_charge = true;
  c.books.is_reverse_charge_applied = true; // Books agrees: RCM applies
  const r = await runMatchEngine(c);
  assert.equal(check(r, 10).booksVal, 'no');
  assert.equal(check(r, 10).pass, false);
});

test('known limit: #46 duplicate check reads the incoming items, which live are PO results', async () => {
  // Live: the node's input is the PO lookup, which never has bill_number -> no history -> always passes.
  const live = await runMatchEngine(baseCase());
  assert.equal(check(live, 46).pass, true);
  // If an audit row for the same bill were ever fed in, the check would fire.
  const c = baseCase();
  c.incoming = [{ json: { bill_number: 'NLS/26-27/0418', verdict: 'CLEAN' } }];
  const withHistory = await runMatchEngine(c);
  assert.equal(check(withHistory, 46).pass, false);
});

test('known limit: a bill without any PO reference fails #9 (both sides empty)', async () => {
  const c = baseCase();
  c.purchaseOrders = [];
  c.extracted.po_reference = null;
  c.books.reference_number = '';
  c.books.line_items.forEach((li) => { delete li.purchaseorder_id; });
  const r = await runMatchEngine(c);
  assert.equal(check(r, 9).pass, false);
});

test('known limit: per-line CGST/SGST are compared with fields Books line items do not have', async () => {
  // Books keeps per-line tax in line_item_taxes[]; the engine reads cgst_amount/sgst_amount (absent -> 0).
  const r = await runMatchEngine(baseCase());
  assert.equal(r.line_item_analysis[0].cgst_match, false);
  assert.equal(r.line_item_analysis[0].line_total_match, false);
  assert.equal(r.verdict, 'CLEAN'); // line-level results never change the verdict
});

test('known limit: freight on the bill fails #35 and #39 (Books bills have no shipping_charge field)', async () => {
  const c = baseCase();
  Object.assign(c.extracted, { freight: 500, grand_total: 6518 });
  const r = await runMatchEngine(c);
  assert.deepEqual(failedIds(r), [35, 39]);
});

test('known limit: other charges fail #38 and #39 (both read Books adjustment)', async () => {
  const c = baseCase();
  Object.assign(c.extracted, { other_charges: 200, grand_total: 6218 });
  c.books.adjustment = 200;
  const r = await runMatchEngine(c);
  assert.deepEqual(failedIds(r), [38, 39]);
});

test('known limit: a bill with no GST at all fails the tax-type check (#41)', async () => {
  const c = baseCase();
  c.extracted.line_items.forEach((li) => { Object.assign(li, { tax_percent: 0, cgst: 0, sgst: 0, line_total: li.taxable_value }); });
  Object.assign(c.extracted, { total_cgst: 0, total_sgst: 0, total_tax: 0, grand_total: 5100 });
  Object.assign(c.books, { tax_total: 0, taxes: [] });
  const r = await runMatchEngine(c);
  assert.equal(check(r, 41).pass, false);
});

test('known limit: billing part of a PO fails the 3-way match (#47 needs billed qty = ordered qty)', async () => {
  const c = baseCase();
  c.purchaseOrders[0].line_items[0].quantity = 20; // ordered 20, received and billed 10
  const r = await runMatchEngine(c);
  assert.equal(check(r, 47).pass, false);
  assert.match(check(r, 47).detail.issues[0].issue, /Qty mismatch: bill=10, PO=20/);
});

test('known limit: UTGST in Books is not counted as SGST (#31)', async () => {
  const c = baseCase();
  c.books.taxes[0].tax_name = 'UTGST9 (9%)';
  const r = await runMatchEngine(c);
  assert.equal(check(r, 31).pass, false);
});

test('known limit: with no GSTIN in branch_name the buyer state defaults to 05 (#5)', async () => {
  const c = baseCase();
  Object.assign(c.extracted, { place_of_supply: '07-Delhi', vendor_gstin: '27ABCDE1234F1Z0', vendor_state: 'Maharashtra' });
  Object.assign(c.books, { gst_no: '27ABCDE1234F1Z0', branch_name: 'Delhi', destination_of_supply: 'DL' });
  const r = await runMatchEngine(c);
  assert.equal(check(r, 5).pass, false);
  assert.match(check(r, 5).note, /defaulted to buyer's registered state/);
});

test('known limit: a PO response nested one level deeper (text.data) is read as "no PO"', async () => {
  // The bill lookup handles this shape (fixed 3 Nov); the PO lookup in the engine does not.
  const c = baseCase();
  c.purchaseOrders[0].line_items[0].quantity_received = 8; // would be overbilling if the PO were read
  c.poResponses = [{ json: { content: [{ text: { data: { purchaseorder: c.purchaseOrders[0] } } }] } }];
  const r = await runMatchEngine(c);
  assert.equal(check(r, 47).pass, true);
  assert.match(check(r, 47).warning, /No PO linked/);
});
