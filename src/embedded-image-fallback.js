// n8n Code node: "Embedded Image Fallback"
const prev = $input.first().json;
const buf = await this.helpers.getBinaryDataBuffer(0, 'data');
const s = buf.toString('latin1');
const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);

// 1) pull every DCTDecode (JPEG) image stream out of the PDF bytes
const jpgs = [];
let idx = 0;
while ((idx = s.indexOf('DCTDecode', idx)) !== -1) {
  const st = s.indexOf('stream', idx);
  if (st === -1) break;
  let start = st + 6;
  if (s[start] === '\r') start++;
  if (s[start] === '\n') start++;
  const end = s.indexOf('endstream', start);
  if (end === -1) break;
  const soi = buf.indexOf(SOI, start);
  const eoi = buf.lastIndexOf(EOI, end);
  if (soi !== -1 && soi < end && eoi > soi) jpgs.push(buf.subarray(soi, eoi + 2));
  idx = end;
}

// 2) map images to pages
const pageCount = Number(prev.page_count) || jpgs.length;
const good = new Map((prev.good_pages || []).map(p => [Number(p.page_number), p]));
let pick;
if (jpgs.length === pageCount) pick = n => jpgs[n - 1];
else if (pageCount === 1 && jpgs.length > 1) { const big = jpgs.reduce((a, b) => (b.length > a.length ? b : a)); pick = () => big; }
else pick = () => null;

const out = [];
for (let n = 1; n <= pageCount; n++) {
  if (good.has(n)) {
    out.push({ json: { page_number: n, page_count: pageCount, source: 'render' }, binary: { data: await this.helpers.prepareBinaryData(Buffer.from(good.get(n).png_base64, 'base64'), 'page_' + n + '.png', 'image/png') }, pairedItem: { item: 0 } });
    continue;
  }
  const jpg = pick(n);
  if (jpg) out.push({ json: { page_number: n, page_count: pageCount, source: 'embedded_jpeg' }, binary: { data: await this.helpers.prepareBinaryData(jpg, 'page_' + n + '.jpg', 'image/jpeg') }, pairedItem: { item: 0 } });
}
if (!out.length) return [{ json: { render_error: JSON.stringify((prev.reason || 'render failed') + '; no embedded JPEG image could be extracted from the PDF'), page_count: pageCount || 0 } }];
return out;
