// n8n Code node: "Extract FileUpload ID1"
const response = items[0].json;

let container = response.structuredContent?.data 
  || response.content?.[0]?.text 
  || response;

// Agar string hai to parse karo
if (typeof container === 'string') {
  try {
    container = JSON.parse(container);
  } catch (e) {
    container = {};
  }
}

// Yahan extra .bill nikalna hai — asli bill data ek level neeche hai
const bill = container.bill || container;

const customFields = bill.custom_fields || [];
const fileUploadField = customFields.find(f => f.api_name === 'cf_fileupload_id');

const cf_fileupload_id = 
  fileUploadField?.value 
  || bill.custom_field_hash?.cf_fileupload_id_unformatted 
  || bill.cf_fileupload_id 
  || null;

return [{
  json: {
    ...$('Normalise Input1').item.json,
    cf_fileupload_id,
    bill_number: bill.bill_number || $('Normalise Input1').item.json.bill_number
  }
}];
