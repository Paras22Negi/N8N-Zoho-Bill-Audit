// n8n Code node: "Check Rendered Pages"
const res = $input.first().json || {};
const attempt = $runIndex; // 0 = first render (200 dpi)
const MAX_ATTEMPTS = 4;     // dpi 200, 150, 120, 100

const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function crc32(buf, start, end) { let c = 0xffffffff; for (let i = start; i < end; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function pngOk(buf) {
  if (buf.length < 45) return false;
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) return false;
  let pos = 8, sawIdat = false;
  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const next = pos + 12 + len;
    if (next > buf.length) return false;
    if (crc32(buf, pos + 4, pos + 8 + len) !== buf.readUInt32BE(pos + 8 + len)) return false;
    if (type === 'IDAT') sawIdat = true;
    if (type === 'IEND') return sawIdat && next === buf.length;
    pos = next;
  }
  return false;
}

const pages = Array.isArray(res.pages) ? res.pages : [];
const good = [], bad = [];
for (const p of pages) {
  let ok = false;
  try { ok = !!p.png_base64 && pngOk(Buffer.from(p.png_base64, 'base64')); } catch (e) { ok = false; }
  (ok ? good : bad).push(p);
}

if (pages.length > 0 && bad.length === 0) {
  return [{ json: { ...res, render_ok: true, render_attempt: attempt } }];
}
if (attempt + 1 < MAX_ATTEMPTS) {
  return [{ json: { render_ok: false, render_attempt: attempt + 1, reason: pages.length ? 'corrupt PNG page(s): ' + bad.map(p => p.page_number).join(',') : 'no pages returned' } }];
}
// attempts exhausted: hand off to the embedded-image fallback, keeping any intact pages
const why = pages.length ? 'rendered page image(s) ' + bad.map(p => p.page_number).join(',') + ' were corrupt on all ' + MAX_ATTEMPTS + ' render attempts (200/150/120/100 dpi)' : 'render service returned no pages after ' + MAX_ATTEMPTS + ' attempts' + (res.error ? ': ' + (res.error.message || JSON.stringify(res.error)) : '');
return [{ json: { render_ok: false, give_up: true, render_attempt: attempt, reason: why, bad_pages: bad.map(p => p.page_number), good_pages: good, page_count: res.page_count || pages.length } }];
