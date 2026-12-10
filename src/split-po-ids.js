// n8n Code node: "Split PO IDs"
const bill = $('Get Bill — For Audit Compare1').item.json.content?.[0]?.text?.bill;
const billId = $('Normalise Input1').first().json.bill_id;

if (!bill) {
  throw new Error(`Cannot split PO IDs: no bill data from Zoho Books for bill_id ${billId}`);
}

let ids = [];
if (Array.isArray(bill.purchaseorders) && bill.purchaseorders.length) {
  ids = bill.purchaseorders.map(po => po.purchaseorder_id).filter(Boolean);
}
if (!ids.length && Array.isArray(bill.purchaseorder_ids)) {
  ids = bill.purchaseorder_ids.filter(Boolean);
}

if (ids.length === 0) {
  return [{ json: { purchaseorder_id: null } }];
}

return ids.map(id => ({ json: { purchaseorder_id: id } }));
