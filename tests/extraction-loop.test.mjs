// The extraction loop with the AI replaced by a scripted reader.
// Prepare Pass, Merge Extraction Pass and Parse Extracted Bill are the workflow's own code (src/).
// Run: node --test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runExtractionLoop, runMatchEngine, loadFixture, check } from './harness.mjs';

const doc = loadFixture('extraction-pages.json');

// A stand-in for the model. It "sees" only the pages in the current batch, answers in the same
// JSON envelope the real prompt asks for (prompts/ai-agent.md), and misreads one number the
// first time it reads it.
function scriptedReader({ misread = {} } = {}) {
  const seen = new Set();
  return (pass) => {
    const visible = Object.assign({}, ...pass.current_pages.map((k) => doc.pages[Number(k.split('_')[1]) - 1]));
    const updates = {};
    const field_status = {};
    for (const [k, truth] of Object.entries(visible)) {
      const firstLook = !seen.has(k);
      seen.add(k);
      const reading = firstLook && k in misread ? misread[k] : truth;
      if (pass.verifying ? JSON.stringify(pass.form[k]) !== JSON.stringify(reading) : pass.form[k] == null) updates[k] = reading;
    }
    for (const k of pass.open_fields) if (!(k in visible)) field_status[k] = 'not_in_pdf';
    const extraction_complete = pass.verifying ? Object.keys(updates).length === 0 : true;
    return JSON.stringify({ updates, field_status, extraction_complete, reason: pass.verifying ? 'verification' : 'filled from pages shown' });
  };
}

test('3 pages -> 2 batches; fills the form, then a verification sweep confirms it', async () => {
  const { form, trace } = await runExtractionLoop({ pages: doc.pages, model: scriptedReader(), billNumber: 'NLS/26-27/0418' });
  assert.deepEqual(trace.map((t) => t.batch), ['1/2', '2/2', '1/2', '2/2']);
  assert.deepEqual(trace.map((t) => t.verifying), [false, false, true, true]);
  assert.equal(form.extraction_complete, true);
  assert.equal(form.extraction_verified, true);
  assert.equal(form.extraction_passes, 4);
  assert.equal(form.grand_total, 6018);
  assert.equal(form.line_items.length, 2);
  // due_date is printed nowhere: only after BOTH batches said "not_in_pdf" is it treated as absent
  assert.equal(form.due_date, null);
  assert.deepEqual(form.extraction_open_fields, []);
});

test('a misread total is corrected by the verification sweep, which then needs one more clean sweep', async () => {
  const { form, trace } = await runExtractionLoop({ pages: doc.pages, model: scriptedReader({ misread: doc.misread_on_first_read }) });
  assert.equal(form.grand_total, 6018); // 6013 on first read, corrected on re-read
  assert.equal(form.extraction_sweeps, 3);
  assert.equal(form.extraction_passes, 6);
  assert.deepEqual(trace.map((t) => t.verifying), [false, false, true, true, true, true]);
});

test('extracted form goes straight into the match engine', async () => {
  const { form } = await runExtractionLoop({ pages: doc.pages, model: scriptedReader() });
  const r = await runMatchEngine({ extracted: form, books: loadFixture('books-bill.json'), purchaseOrders: [loadFixture('purchase-order.json')] });
  assert.equal(r.verdict, 'CLEAN');
  assert.equal(check(r, 8).pdfVal, '2026-10-01'); // due date derived from the 30-day terms on page 1
});

test('empty model output is retried on the same batch', async () => {
  let calls = 0;
  const inner = scriptedReader();
  const flaky = (pass) => (++calls <= 2 ? '' : inner(pass));
  const { form, trace } = await runExtractionLoop({ pages: doc.pages, model: flaky });
  assert.deepEqual(trace.slice(0, 3).map((t) => t.batch), ['1/2', '1/2', '1/2']);
  assert.equal(form.extraction_complete, true);
});

test('after 2 retries, a third empty output moves on to the next batch', async () => {
  let calls = 0;
  const inner = scriptedReader();
  const flaky = (pass) => (++calls <= 3 ? '' : inner(pass));
  const { form, trace } = await runExtractionLoop({ pages: doc.pages, model: flaky });
  assert.deepEqual(trace.slice(0, 4).map((t) => t.batch), ['1/2', '1/2', '1/2', '2/2']);
  assert.equal(form.extraction_complete, true); // batch 1 is read again in the next sweep
});

test('unreadable scan: missing critical fields stop the run with a clear error', async () => {
  const blind = (pass) => JSON.stringify({ updates: {}, field_status: Object.fromEntries(pass.open_fields.map((k) => [k, 'unreadable'])), extraction_complete: false, reason: 'image too blurry' });
  await assert.rejects(
    runExtractionLoop({ pages: doc.pages, model: blind, billNumber: 'SCAN-7' }),
    /Extraction incomplete for bill SCAN-7 .* over 5 sweep\(s\) .*Still missing: vendor_name, bill_number, bill_date, line_items, grand_total\. .*scanned\/photographed image/,
  );
});
