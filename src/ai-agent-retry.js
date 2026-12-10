// n8n Code node: "AI Agent - Retry"
const MAX_RETRIES=3;const base=$('Prepare Pass').last();
return $input.all().map((it,idx)=>{
 const e=it.json.error || it.json;
 const details=[e.message,e.description,e.cause?.message,e.httpCode,e.statusCode,typeof e==='string'?e:null].filter(Boolean).join(' | ') || JSON.stringify(e);
 const permanent=/413|30\s*MB|image.*(exceed|too large)|request entity too large|payload too large|IMAGE_SIZE_LIMIT|Your request is invalid or could not be processed/i.test(details);
 const attempt=Number(base.json.__ai_retry || 0)+1;
 if(permanent || attempt>MAX_RETRIES)return {json:{__ai_give_up:true,__ai_error:'AI Agent '+(permanent?'non-retryable provider request error (no retry; see OpenAI Chat Model for provider details)':'failed after '+MAX_RETRIES+' retries')+': '+details},pairedItem:{item:idx}};
 return {json:{...base.json,__ai_retry:attempt,__ai_give_up:false},binary:base.binary,pairedItem:{item:idx}};
});
