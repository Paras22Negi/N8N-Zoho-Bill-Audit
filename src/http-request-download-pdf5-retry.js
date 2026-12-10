// n8n Code node: "HTTP Request — Download PDF5 - Retry"
// Error output of "HTTP Request — Download PDF5". Restore the original input (json AND binary) and count the attempt.
// Once it has failed 3 retries it flags __give_up and the IF after this node sends it to Stop and Error.
const MAX_RETRIES = 3;
const NODE = "HTTP Request — Download PDF5";
const PARENTS = ["Get row(s) — OAuth Token1"];
let src = null;
for (const nm of PARENTS) { try { const a = $(nm).all(); if (a && a.length) { src = a; break; } } catch (e) {} }
const out = [];
$input.all().forEach((it, idx) => {
  let j = { ...it.json };
  const err = (j.error && (j.error.message || (typeof j.error === 'string' ? j.error : JSON.stringify(j.error)))) || 'unknown error';
  delete j.error;
  const base = src ? (src[idx] || src[0]) : null;
  if (Object.keys(j).filter(k => k !== '__retry' && k !== '__give_up').length === 0 && base) j = { ...base.json };
  const attempt = (Number(j.__retry) || 0) + 1;
  if (attempt > MAX_RETRIES) {
    out.push({ json: { __give_up: true, __error: 'Node "' + NODE + '" still failing after ' + MAX_RETRIES + ' retries (30 s apart): ' + err + ' | input: ' + JSON.stringify(j).slice(0, 300) }, pairedItem: { item: idx } });
    return;
  }
  j.__retry = attempt;
  j.__give_up = false;
  const item = { json: j, pairedItem: { item: idx } };
  const bin = (it.binary && Object.keys(it.binary).length) ? it.binary : (base ? base.binary : undefined);
  if (bin) item.binary = bin;
  out.push(item);
});
return out;

