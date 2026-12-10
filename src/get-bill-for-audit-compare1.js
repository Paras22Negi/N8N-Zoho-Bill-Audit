// n8n Code node: "Get Bill — For Audit Compare1"
const billId = $('Normalise Input1').first().json.bill_id;
const out = [];

for (const [i, item] of $input.all().entries()) {
  const j = item.json || {};
  let t = j.content?.[0]?.text ?? j.structuredContent?.data ?? j.structuredContent ?? j;

  if (typeof t === 'string') {
    try { t = JSON.parse(t); }
    catch (e) { throw new Error(`Zoho Books MCP returned non-JSON text for bill ${billId}: ${t.slice(0, 200)}`); }
  }

  // Zoho wraps in {code, message, bill} and sometimes one more level in {data:{...}}
  const root = (t && t.bill === undefined && t.data) ? t.data : t;

  if (root && root.code !== undefined && Number(root.code) !== 0) {
    throw new Error(`Zoho Books get_bill failed for bill ${billId}: code=${root.code}, message=${root.message || 'unknown'}`);
  }
  if (!root || !root.bill || typeof root.bill !== 'object') {
    throw new Error(`Zoho Books returned no 'bill' object for bill_id ${billId}. Response keys: ${Object.keys(root || {}).join(', ') || 'none'}`);
  }

  out.push({
    json: { ...j, content: [{ type: 'text', text: { bill: root.bill } }] },
    pairedItem: { item: i }
  });
}

return out;
