// n8n Code node: "Prepare Pass"
const s=$input.first().json;
const isFilled=v=>v!==null&&v!==undefined&&v!==''&&!(Array.isArray(v)&&!v.length);
const nb=s.image_batches.length;
const nf=s.not_found_in||{};
const resolved=k=>(nf[k]||[]).length>=nb;
const open=s.fields.filter(k=>!isFilled(s.form[k])&&!resolved(k));
const fs={};
for(const k of Object.keys(nf)){if(!isFilled(s.form[k])&&nf[k].length)fs[k]='not found on image batch '+nf[k].map(i=>i+1).sort((a,b)=>a-b).join(',')+' of '+nb+(resolved(k)?' (absent everywhere)':' (not yet checked on all batches)');}
const keys=s.image_batches[s.batch_index] || [];const all=$('Build Form + Page Images').first().binary || {};const binary={};
for(const k of keys){if(!all[k])throw new Error('Missing image '+k);binary[k]=all[k];}
return [{json:{...s,sweep:s.sweep||0,max_sweeps:s.max_sweeps||5,verifying:!!s.verifying,sweep_changes:s.sweep_changes||0,retries:s.retries||0,total_calls:s.total_calls||0,not_found_in:nf,sweep_flags:s.sweep_flags||{},field_status:fs,open_fields:open,pages_attached:keys.length,current_pages:keys,batch_number:s.batch_index+1,batch_count:nb},binary}];
