// n8n Code node: "Attach PDF For Render"
const textItem = $input.first().json;
const dl = $('HTTP Request — Download PDF5').first();

if (!dl || !dl.binary || !dl.binary.data) {
  const id = $('Normalise Input1').first().json.bill_id;
  throw new Error(`PDF file missing for bill ${id}: the Zoho WorkDrive download returned no file, so the bill cannot be extracted.`);
}

return [{ json: { text: textItem.text || '' }, binary: { data: dl.binary.data } }];
