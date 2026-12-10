// n8n Code node: "Build Form + Page Images"
const MAX_PASSES=3;
const FIELDS = ['document_type','payment_due_days','bill_type','extraction_confidence','vendor_name','vendor_gstin','vendor_pan','vendor_address','vendor_state','place_of_supply','place_of_supply_source','bill_number','bill_date','due_date','po_reference','reverse_charge','currency','exchange_rate','line_items','subtotal','total_discount','total_cgst','total_sgst','total_igst','total_cess','total_tax','freight','other_charges','tds_tcs','round_off','grand_total'];
const ni=$('Normalise Input1').first().json;
const text=String($('Attach PDF For Render').first().json.text || '');
const items=$input.all();
let origs=[];try{origs=$('Needs Compression?').all(0);}catch(e){}

// Collect pages. If compression failed the item has no binary: re-use the ORIGINAL page (binary reference) via pairedItem.
const pages=[];
for(let i=0;i<items.length;i++){
 const it=items[i];
 const pi=Array.isArray(it.pairedItem)?it.pairedItem[0]?.item:it.pairedItem?.item;
 let pageNo=it.json.page_number;let buf=null;let ref=null;let mime='image/png';let size=0;
 if(it.binary&&it.binary.data){
  buf=await this.helpers.getBinaryDataBuffer(i,'data');mime=it.binary.data.mimeType||mime;size=buf.length;
 }else if(pi!==undefined&&origs[pi]&&origs[pi].binary&&origs[pi].binary.data){
  const b=origs[pi].binary.data;pageNo=pageNo||origs[pi].json.page_number;mime=b.mimeType||mime;ref=b;
  size=Number(b.bytes)||(b.data&&b.id===undefined?Math.floor(String(b.data).length*0.75):0);
 }
 if(!pageNo)continue;
 if(!buf&&!ref)throw new Error('Page '+pageNo+' has no image data (compression failed and the original page could not be recovered)');
 pages.push({n:Number(pageNo),buf,ref,mime,size});
}
pages.sort((a,b)=>a.n-b.n);

const binary={};const batches=[];let batch=[];let bytes=0;let total=0;const LIMIT=12*1024*1024;const MAX_PAGES_PER_BATCH=2;
for(const p of pages){
 if(p.size>LIMIT)throw new Error('IMAGE_SIZE_LIMIT: page '+p.n+' exceeds 12 MiB');
 const ext=p.mime==='image/jpeg'?'jpg':'png';const key='page_'+p.n;
 binary[key]=p.ref?{...p.ref,fileName:key+'.'+ext}:await this.helpers.prepareBinaryData(p.buf,key+'.'+ext,p.mime);
 if(batch.length && (bytes+p.size>LIMIT || batch.length>=MAX_PAGES_PER_BATCH)){batches.push(batch);batch=[];bytes=0;}
 batch.push(key);bytes+=p.size;total+=p.size;
}
if(batch.length)batches.push(batch);
if(!batches.length)batches.push([]);
const first=items[0]?items[0].json:{};
if(text.trim().length<=20 && !Object.keys(binary).length)throw new Error('No readable text or page images: '+(first.render_error || 'unknown'));
const form={};FIELDS.forEach(k=>form[k]=null);
return [{json:{text,form,field_status:{},fields:FIELDS,pass:0,max_passes:MAX_PASSES,image_batches:batches,batch_index:0,pages_attached:Object.keys(binary).length,page_count:first.page_count || Object.keys(binary).length,image_bytes_total:total,render_error:first.render_error || null,bill_id:ni.bill_id,bill_number:ni.bill_number},binary}];
