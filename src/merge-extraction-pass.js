// n8n Code node: "Merge Extraction Pass"
const prev = $('Prepare Pass').last().json;
const billLabel = prev.bill_number || prev.bill_id;
const isFilled = v => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0);
const nb = prev.image_batches.length;
const bi = prev.batch_index;
const sweep = prev.sweep || 0;
const MAX_SWEEPS = prev.max_sweeps || 5;
const verifying = !!prev.verifying;
const retries = prev.retries || 0;
const calls = (prev.total_calls || 0) + 1;
const form = { ...prev.form };
const notFound = {};
for (const [k, v] of Object.entries(prev.not_found_in || {})) notFound[k] = [...v];
const flags = { ...(prev.sweep_flags || {}) };
let changes = prev.sweep_changes || 0;

let parseNote = null;
let env = null;
const rawOut = $input.first().json.output;
const raw = (rawOut === undefined || rawOut === null) ? '' : String(rawOut).trim();
if (raw === '') {
  parseNote = 'AI returned empty output';
} else {
  const t = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { env = JSON.parse(t); } catch (e) { parseNote = 'AI returned invalid/truncated JSON: ' + e.message; }
}
const usable = !!(env && typeof env === 'object');

if (usable) {
  const upd = (env.updates && typeof env.updates === 'object') ? env.updates : {};
  for (const k of Object.keys(upd)) {
    if (!prev.fields.includes(k)) continue;
    if (isFilled(upd[k])) {
      if (isFilled(form[k]) && JSON.stringify(form[k]) !== JSON.stringify(upd[k])) changes++;
      form[k] = upd[k]; delete notFound[k];
    }
  }
  // 'not_in_pdf' only means: not on the pages shown in THIS batch. It is credited to this batch only.
  const st = (env.field_status && typeof env.field_status === 'object') ? env.field_status : {};
  for (const k of Object.keys(st)) {
    if (!prev.fields.includes(k) || isFilled(form[k])) continue;
    if (st[k] === 'not_in_pdf' && !(notFound[k] || []).includes(bi)) notFound[k] = [...(notFound[k] || []), bi];
  }
  flags[bi] = env.extraction_complete === true;
}

// A field is only absent once EVERY image batch has reported it absent.
const resolved = k => (notFound[k] || []).length >= nb;
const open = prev.fields.filter(k => !isFilled(form[k]) && !resolved(k));
const base = { ...prev, form, not_found_in: notFound, sweep_flags: flags, sweep_changes: changes, total_calls: calls, last_note: (env && env.reason) || parseNote || null, extraction_status: 'continue' };
const bin = $('Build Form + Page Images').first().binary;

// unusable AI answer: retry the same batch (max 2 retries)
if (!usable && retries < 2) return [{ json: { ...base, retries: retries + 1 }, binary: bin }];
// next image batch of this sweep
if (bi < nb - 1) return [{ json: { ...base, batch_index: bi + 1, retries: 0 }, binary: bin }];

// ---- end of a full sweep over all batches ----
const allFlags = Array.from({ length: nb }, (_, i) => flags[i] === true).every(Boolean);
const nextSweep = (v) => [{ json: { ...base, batch_index: 0, sweep: sweep + 1, retries: 0, sweep_flags: {}, sweep_changes: 0, verifying: v }, binary: bin }];
const budgetLeft = sweep + 1 < MAX_SWEEPS;
let complete = false;

if (!verifying) {
  // fill phase: everything resolved + every batch confirmed -> a verification sweep must follow
  if (open.length === 0 && allFlags) {
    if (budgetLeft) return nextSweep(true);
    complete = true;
  } else if (budgetLeft) {
    return nextSweep(false);
  }
} else {
  // verification sweep: done only when nothing was corrected and every batch confirmed
  if (open.length === 0 && allFlags && changes === 0) {
    complete = true;
  } else if (budgetLeft) {
    return nextSweep(true);
  }
}

const CRITICAL = ['bill_number', 'bill_date', 'vendor_name', 'grand_total', 'line_items'];
const critOpen = open.filter(k => CRITICAL.includes(k));
const pagesTotal = prev.image_batches.flat().length;
if (!complete && critOpen.filter(k => k !== 'line_items').length && !['payment_receipt', 'other'].includes(form.document_type)) {
  const noText = String(prev.text || '').trim().length <= 20;
  const diag = noText ? ' The PDF has no text layer and OCR found no text, so it is a scanned/photographed image' + (base.last_note ? ' that the AI could not read (' + base.last_note + ')' : '') + '. Ask for a clearer rescan or re-upload the file.' : (base.last_note ? ' Last AI note: ' + base.last_note + '.' : '');
  throw new Error(`Extraction incomplete for bill ${billLabel} (id ${prev.bill_id}) after reviewing all ${pagesTotal} page image(s) in ${nb} batch(es) over ${sweep + 1} sweep(s) (${calls} AI calls). Still missing: ${critOpen.join(', ')}.${prev.render_error ? ' Page render failed: ' + prev.render_error + '.' : ''}${diag} Check the PDF in Zoho.`);
}
const finalForm = { ...form, line_items: Array.isArray(form.line_items) ? form.line_items : [], line_items_missing: !Array.isArray(form.line_items) || form.line_items.length === 0, extraction_passes: calls, extraction_sweeps: sweep + 1, extraction_verified: complete && verifying, extraction_image_batches: nb, extraction_image_bytes: prev.image_bytes_total, extraction_complete: complete, extraction_open_fields: open };
return [{ json: { extraction_status: 'complete', output: JSON.stringify(finalForm) } }];
