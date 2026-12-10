// Prints what the accountant sees for a few synthetic bills: the Zoho Books comment the workflow
// posts, and whether a Cliq alert would go out. Uses the workflow's own match engine and the
// comment expression copied verbatim from the "MCP Client6" node in workflows/bill-audit.json.
//
// Run: node scripts/demo.mjs            (all scenarios)
//      node scripts/demo.mjs overbilled (one)

import { readFileSync } from 'node:fs';
import { runMatchEngine, runCodeNode, baseCase } from '../tests/harness.mjs';

const wf = JSON.parse(readFileSync(new URL('../workflows/bill-audit.json', import.meta.url), 'utf8'));
const commentExpr = wf.nodes.find((n) => n.name === 'MCP Client6').parameters.parameters.value.body;
const body = commentExpr.replace(/^=\{\{\s*/, '').replace(/\s*\}\}$/, '');
const renderComment = (audit) => new Function('$', `return ${body};`)(() => ({ item: { json: audit } })).description;

const scenarios = {
  clean: ['Matches Books on every field', (c) => c],
  'wrong-tax-type': ['Intra-state bill, vendor charged IGST', (c) => {
    Object.assign(c.extracted, { total_cgst: 0, total_sgst: 0, total_igst: 918 });
    c.extracted.line_items.forEach((li) => { li.igst = li.cgst + li.sgst; li.cgst = 0; li.sgst = 0; });
    return c;
  }],
  overbilled: ['Billed 10 kits, warehouse received 8', (c) => { c.purchaseOrders[0].line_items[0].quantity_received = 8; return c; }],
  'late-booking': ['Booked in Books two months after the bill date', (c) => { c.books.date = '2026-11-02'; return c; }],
  'no-attachment': ['Bill entered in Books without the vendor PDF', async (c) => {
    const [m] = await runCodeNode('build-missing-attachment-audit.js');
    c.extracted = JSON.parse(m.json.output);
    return c;
  }],
};

const only = process.argv[2];
for (const [key, [title, build]] of Object.entries(scenarios)) {
  if (only && only !== key) continue;
  const audit = await runMatchEngine(await build(baseCase()));
  console.log(`\n=== ${key}: ${title}`);
  console.log(`verdict ${audit.verdict} | failed ${audit.failed_checks_count}/${audit.total_checks} | Books "Error Count" field -> ${audit.failed_checks_count} | Cliq alert: ${audit.failed_checks_count > 0 ? 'yes' : 'no'}`);
  console.log('--- Books comment ---');
  console.log(renderComment(audit));
}
