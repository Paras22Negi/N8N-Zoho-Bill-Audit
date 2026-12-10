// n8n Code node: "Parse Extracted Bill"
const billId = $('Normalise Input1').first().json.bill_id;
const billNo = $('Normalise Input1').first().json.bill_number;

return items.map(item => {
  const raw = item.json.output;

  if (raw === undefined || raw === null || String(raw).trim() === '') {
    throw new Error(`AI extraction returned EMPTY output for bill ${billNo || billId} (id ${billId}). Usually the PDF text was unreadable/blank or the model hit its max-output limit. Open the PDF in Zoho and check it is a readable invoice.`);
  }

  // strip ```json fences if the model added them
  const text = String(raw).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');

  try {
    return { json: JSON.parse(text) };
  } catch (e) {
    throw new Error(`AI extraction returned invalid/truncated JSON for bill ${billNo || billId} (id ${billId}): ${e.message}. First 200 chars: ${text.slice(0, 200)}`);
  }
});
