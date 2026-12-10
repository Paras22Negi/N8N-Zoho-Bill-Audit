// n8n Code node: "Normalise Input1"
const first = $input.first()?.json || {};
const fromWebhook = first.body !== undefined;
const body = fromWebhook ? first.body : {};

// Handle both shapes: {bill: {...}} or flat body
const bill = (body && body.bill) || body || {};

const customFields = bill.custom_fields || [];
const fileUploadField = customFields.find(f => f.api_name === 'cf_fileupload_id');

const fileUploadId =
  fileUploadField?.value
  || bill.custom_field_hash?.cf_fileupload_id_unformatted
  || body.workdrive_file_id
  || null;

const bill_id = bill.bill_id || body.bill_id || null;

if (!fromWebhook || !body || typeof body !== 'object' || Object.keys(body).length === 0) {
  throw new Error('Webhook payload is empty or has no body - nothing to audit. Expected JSON with a bill object or bill_id.');
}
if (!bill_id) {
  throw new Error(`Webhook payload is missing bill_id. Top-level keys received: ${Object.keys(body).join(', ') || 'none'}`);
}

return [{
  json: {
    vendor_id:       bill.vendor_id || body.vendor_id || null,
    bill_id,
    bill_number:     bill.bill_number || body.bill_number || null,
    organization_id: body.organization_id || 'YOUR_ORG_ID',
    cf_fileupload_id: fileUploadId
  }
}];
