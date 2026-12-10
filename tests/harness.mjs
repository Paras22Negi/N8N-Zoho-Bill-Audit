// Runs the workflow's own Code-node source files (src/*.js) outside n8n.
//
// n8n wraps each Code node in an async function and gives it `$`, `$input` and `items`.
// This file provides small stand-ins for those, loads the file unchanged, and calls it.
// Nothing here talks to Zoho, n8n or any model.

import { readFileSync } from 'node:fs';

// The engine reads dates with local-time getters (check 7) and the live n8n instance
// runs on Indian time. Pin it so results don't depend on the machine running the tests.
process.env.TZ = 'Asia/Kolkata';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

export function loadNode(file) {
  return readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
}

export function loadFixture(file) {
  return JSON.parse(readFileSync(new URL(`../fixtures/${file}`, import.meta.url), 'utf8'));
}

// `$('Node Name')` returns that node's output items. `nodes` maps names to arrays of {json, binary}.
function makeDollar(nodes) {
  return (name) => {
    const out = nodes[name];
    if (!out) throw new Error(`Code node asked for "${name}", which the harness did not provide`);
    return {
      item: out[0],
      first: () => out[0],
      last: () => out[out.length - 1],
      all: () => out,
    };
  };
}

export async function runCodeNode(file, { nodes = {}, input = [] } = {}) {
  const $ = makeDollar(nodes);
  const $input = { first: () => input[0], last: () => input[input.length - 1], all: () => input };
  const fn = new AsyncFunction('$', '$input', 'items', loadNode(file));
  return fn($, $input, input);
}

// ---------------------------------------------------------------------------
// Match engine (src/matchenginefixed3.js)
//
//   extracted       what the AI read from the vendor PDF   ($('Parse Extracted Bill'))
//   books           the bill as entered in Zoho Books      ($('Get Bill — For Audit Compare1'))
//   purchaseOrders  linked POs                             ($('MCP Client2'))
//   incoming        the items flowing INTO the node. Live, these are the PO lookup results.
//                   The engine reads its duplicate-check history from them (see MATCH-RULES.md #46).
// ---------------------------------------------------------------------------
//   poResponses     optional: raw MCP Client2 items, to test other response shapes
export async function runMatchEngine({ extracted, books, purchaseOrders = [], poResponses, incoming } = {}) {
  const poItems = poResponses ?? purchaseOrders.map((po) => ({ json: { content: [{ text: { purchaseorder: po } }] } }));
  const nodes = {
    'Parse Extracted Bill': [{ json: extracted }],
    'Get Bill — For Audit Compare1': [{ json: { content: [{ text: { bill: books } }] } }],
    'MCP Client2': poItems,
  };
  const input = incoming ?? (poItems.length ? poItems : [{ json: {} }]);
  const [out] = await runCodeNode('matchenginefixed3.js', { nodes, input });
  return out.json;
}

export function baseCase() {
  return {
    extracted: loadFixture('extracted-bill.json'),
    books: loadFixture('books-bill.json'),
    purchaseOrders: [loadFixture('purchase-order.json')],
  };
}

export const check = (result, id) => result.all_checks.find((c) => c.id === id);
export const failedIds = (result) => result.failed_checks.map((c) => c.id);

// ---------------------------------------------------------------------------
// Extraction loop: Prepare Pass -> AI Agent -> Merge Extraction Pass -> (loop | Parse Extracted Bill)
//
// The AI Agent is replaced by `model(pass)`, a plain function that receives the same json the
// real model's prompt is built from (current_pages, open_fields, verifying, form ...) and returns
// the model's raw text output. Prepare Pass, Merge Extraction Pass and Parse Extracted Bill run
// unchanged. Three small pieces are re-implemented here, because "Build Form + Page Images" needs
// n8n's binary helpers: the page batching (page-count rule only, no 12 MiB byte limit), the initial
// form state, and the "Extraction Complete?" IF.
// ---------------------------------------------------------------------------
// Read from the real node so a change there is picked up here.
const BUILD_FORM = loadNode('build-form-page-images.js');
const FIELDS = JSON.parse(BUILD_FORM.match(/const FIELDS = (\[[^\]]*\]);/)[1].replace(/'/g, '"'));
const PAGES_PER_BATCH = Number(BUILD_FORM.match(/MAX_PAGES_PER_BATCH=(\d+)/)[1]);

export async function runExtractionLoop({ pages, model, text = '', billNumber = 'TEST-1', maxIterations = 100 }) {
  // Same page-count rule as "Build Form + Page Images" (at most PAGES_PER_BATCH pages per batch).
  const keys = pages.map((_, i) => `page_${i + 1}`);
  const batches = [];
  for (let i = 0; i < keys.length; i += PAGES_PER_BATCH) batches.push(keys.slice(i, i + PAGES_PER_BATCH));
  const binary = Object.fromEntries(keys.map((k) => [k, { fileName: `${k}.png`, mimeType: 'image/png' }]));
  const form = Object.fromEntries(FIELDS.map((k) => [k, null]));

  let state = {
    text, form, field_status: {}, fields: FIELDS, pass: 0, max_passes: 3,
    image_batches: batches, batch_index: 0, pages_attached: keys.length, page_count: keys.length,
    image_bytes_total: 0, render_error: null, bill_id: '1', bill_number: billNumber,
  };
  const common = { 'Build Form + Page Images': [{ json: {}, binary }], 'Normalise Input1': [{ json: { bill_id: '1', bill_number: billNumber } }] };
  const trace = [];

  for (let i = 0; i < maxIterations; i++) {
    const [prepared] = await runCodeNode('prepare-pass.js', { nodes: common, input: [{ json: state }] });
    const p = prepared.json;
    const output = model(p);
    trace.push({ sweep: p.sweep + 1, batch: `${p.batch_number}/${p.batch_count}`, pages: p.current_pages, verifying: p.verifying, open: p.open_fields.length });

    const [merged] = await runCodeNode('merge-extraction-pass.js', {
      nodes: { ...common, 'Prepare Pass': [prepared] },
      input: [{ json: { output } }],
    });
    if (merged.json.extraction_status === 'complete') {
      const [parsed] = await runCodeNode('parse-extracted-bill.js', { nodes: common, input: [merged] });
      return { form: parsed.json, trace };
    }
    state = merged.json;
  }
  throw new Error('extraction loop did not finish');
}
