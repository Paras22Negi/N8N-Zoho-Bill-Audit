// n8n Code node: "Validate Audit Comment Result"
for(const item of $input.all()){let r=item.json.structuredContent || item.json.content?.[0]?.text || item.json;if(typeof r==='string')r=JSON.parse(r);const d=r.data || r;if(r.status==='failure' || (d.code!==undefined && Number(d.code)!==0))throw new Error('Books audit comment failed: '+(d.message || JSON.stringify(d)));}return $input.all();
