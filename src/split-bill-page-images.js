// n8n Code node: "Split Bill Page Images"
const res=$input.first().json || {};const pages=res.pages || [];const out=[];
for(let i=0;i<pages.length;i++){const p=pages[i],n=p.page_number || i+1;if(!p.png_base64)throw new Error('Missing image page '+n);out.push({json:{page_number:n,page_count:res.page_count || pages.length},binary:{data:await this.helpers.prepareBinaryData(Buffer.from(p.png_base64,'base64'),'page_'+n+'.png','image/png')},pairedItem:{item:0}});}
if(!out.length)return [{json:{render_error:JSON.stringify(res.error || res.message || 'no pages'),page_count:res.page_count || 0}}];
return out;
