// n8n Code node: "matchenginefixed3"
const pdfBill     = $('Parse Extracted Bill').item.json;
const booksBill   = $('Get Bill — For Audit Compare1').item.json.content[0].text.bill;

// PO data
// Saare POs (multiple ho sakte hain) collect karo
let allPOs = [];
try {
  const mcpItems = $('MCP Client2').all();
  allPOs = mcpItems
    .map(item => item.json?.content?.[0]?.text?.purchaseorder)
    .filter(Boolean);
} catch(e) { allPOs = []; }

// Saare POs ke line_items ko ek hi combined array me merge karo
const poData = allPOs.length > 0 ? {
  purchaseorder_number: allPOs.map(p => p.purchaseorder_number).join(', '),
  status: allPOs.map(p => p.status).join(', '),
  line_items: allPOs.flatMap(p => p.line_items || [])
} : null;

// Audit history
let auditHistory = [];
try {
  auditHistory = items.map(r => r.json).filter(r => r.bill_number);
} catch(e) { auditHistory = []; }

const TOL_RUPEE = 1;
const TOL_PCT   = 0.005;

function isClose(a, b) {
  if (a == null || b == null) return false;
  const diff = Math.abs(Number(a) - Number(b));
  return diff <= TOL_RUPEE || diff <= Math.abs(Number(b)) * TOL_PCT;
}

const checks = [];

function hardCheck(id, label, pdfVal, booksVal, note) {
  // Strip punctuation, extra spaces, trailing dots for comparison
  const clean = v => String(v ?? '').trim().toLowerCase().replace(/[.\-,]/g, '').replace(/\s+/g, ' ');
  const pass = clean(pdfVal) !== '' && clean(booksVal) !== '' && clean(pdfVal) === clean(booksVal);
  checks.push({ id, label, type: 'hard', pdfVal, booksVal, pass, note: note || null });
}
function tolCheck(id, label, pdfVal, booksVal, note) {
  const pass = isClose(Number(pdfVal), Number(booksVal));
  checks.push({ id, label, type: 'tolerance', pdfVal, booksVal, pass, note: note || null });
}
function derivedCheck(id, label, pass, detail, note) {
  checks.push({ id, label, type: 'derived', pass: !!pass, detail: detail || null, note: note || null });
}
function infoCheck(id, label, pdfVal, booksVal, note) {
  // Always pass — informational only, no fail
  checks.push({ id, label, type: 'info', pdfVal, booksVal, pass: true, note: note || null });
}

// ── STATE ABBREVIATION / CODE NORMALIZATION MAP (shared) ─────
// Used by both Vendor State (#4) and Place of Supply (#5) checks
const STATE_ABBR_TO_NAME = {
  'JK':'jammu and kashmir','HP':'himachal pradesh','PB':'punjab','CH':'chandigarh',
  'UK':'uttarakhand','HR':'haryana','DL':'delhi','RJ':'rajasthan','UP':'uttar pradesh',
  'BR':'bihar','SK':'sikkim','AR':'arunachal pradesh','NL':'nagaland','MN':'manipur',
  'MZ':'mizoram','TR':'tripura','ML':'meghalaya','AS':'assam','WB':'west bengal',
  'JH':'jharkhand','OR':'odisha','CG':'chhattisgarh','MP':'madhya pradesh','GJ':'gujarat',
  'DD':'daman and diu','MH':'maharashtra','AP':'andhra pradesh','KA':'karnataka',
  'GA':'goa','LD':'lakshadweep','KL':'kerala','TN':'tamil nadu','PY':'puducherry',
  'TS':'telangana','AN':'andaman and nicobar islands','LA':'ladakh','DN':'dadra and nagar haveli'
};

// Normalize any state format (code-name like "07-Delhi", abbreviation like "DL",
// or full name) down to a plain lowercase state name for robust comparison
function normalizeState(v) {
  if (!v) return null;
  let s = String(v).trim();
  // strip leading numeric code e.g. "07-Delhi" / "07 Delhi" -> "Delhi"
  const codeMatch = s.match(/^\d{1,2}[\s\-\/\.:]+(.+)$/);
  if (codeMatch) s = codeMatch[1];
  // if it's a 2-letter abbreviation, expand it to full name
  if (STATE_ABBR_TO_NAME[s.toUpperCase()]) s = STATE_ABBR_TO_NAME[s.toUpperCase()];
  return s.trim().toLowerCase().replace(/\s+/g, '');
}

// Normalize company/vendor names — handles legal-suffix abbreviations
// (Pvt <-> Private, Ltd <-> Limited, etc.) so cosmetic differences don't fail
function normalizeCompanyName(v) {
  return String(v ?? '')
    .toLowerCase()
    .replace(/\bpvt\.?/g, 'private ')      // ← end me space add kiya
    .replace(/\bltd\.?/g, 'limited ')      // ← end me space add kiya
    .replace(/\bcorp\.?/g, 'corporation ')
    .replace(/\bco\.?/g, 'company ')
    .replace(/&/g, 'and')
    .replace(/[.,]/g, '')
    .replace(/\s+/g, '')                    // spaces sabse aakhir me hatao
    .trim();
}

// Extracts a standalone 2-digit state code from a place_of_supply string,
// regardless of format: "07-Delhi", "Delhi (07)", "Delhi/07", "07 Delhi", etc.
function extractStateCode(v) {
  if (!v) return null;
  const s = String(v);
  const m = s.match(/\b(\d{2})\b/);
  return m ? m[1] : null;
}

// Derives ExamplePharma's own (buyer's) state code for THIS bill from Zoho's
// branch_name/location_name (e.g. "<State>:<buyer GSTIN>"), instead of
// assuming a single fixed state.
function deriveBuyerStateCode(booksBill) {
  const branchName = booksBill.branch_name || booksBill.location_name || '';
  const gstinMatch = String(branchName).match(/:(\d{2})[A-Z0-9]{13}\b/);
  if (gstinMatch) return gstinMatch[1];
  return "05"; // last-resort fallback only
}

const STATE_CODE_TO_NAME = {
  '01':'jammu and kashmir','02':'himachal pradesh','03':'punjab','04':'chandigarh',
  '05':'uttarakhand','06':'haryana','07':'delhi','08':'rajasthan','09':'uttar pradesh',
  '10':'bihar','11':'sikkim','12':'arunachal pradesh','13':'nagaland','14':'manipur',
  '15':'mizoram','16':'tripura','17':'meghalaya','18':'assam','19':'west bengal',
  '20':'jharkhand','21':'odisha','22':'chhattisgarh','23':'madhya pradesh','24':'gujarat',
  '26':'dadra and nagar haveli and daman and diu','27':'maharashtra','28':'andhra pradesh',
  '29':'karnataka','30':'goa','31':'lakshadweep','32':'kerala','33':'tamil nadu',
  '34':'puducherry','35':'andaman and nicobar islands','36':'telangana','37':'andhra pradesh (new)',
  '38':'ladakh'
};
// ── HEADER (1–12) ────────────────────────────────────────────

// 1. Vendor Name — FIX: normalize legal-entity abbreviations (Pvt Ltd vs Private Limited)
// before comparing, AND trust GSTIN match over a name mismatch (franchise/trading names)
{
  // Marketplace vendors (Amazon, Flipkart) — naam mismatch expected hai kyunki
  // invoice pe alag-alag third-party seller ka naam hota hai. Zoho me ya PDF me
  // agar "amazon" ya "flipkart" keyword mile, to naam-check skip kar do.
  const pdfNameLower = String(pdfBill.vendor_name || '').toLowerCase();
  const booksNameLower = String(booksBill.vendor_name || '').toLowerCase();
  const marketplaceKeywords = ['amazon', 'flipkart'];
  const isMarketplace = marketplaceKeywords.some(k => pdfNameLower.includes(k) || booksNameLower.includes(k));

  // GSTIN is a unique tax-identity — if it matches, this IS the same legal
  // entity even if the printed trading/franchise name differs from the name
  // registered in Zoho (e.g. a courier franchise counter billing under its
  // own local name while being the same GSTIN-holder as the parent company).
  const pdfGstinClean = String(pdfBill.vendor_gstin ?? '').trim().toLowerCase();
  const booksGstinClean = String(booksBill.gst_no ?? '').trim().toLowerCase();
  const gstinMatches = pdfGstinClean !== '' && booksGstinClean !== '' && pdfGstinClean === booksGstinClean;

  if (isMarketplace) {
    checks.push({
      id: 1, label: 'Vendor Name', type: 'hard',
      pdfVal: pdfBill.vendor_name, booksVal: booksBill.vendor_name,
      pass: true,
      note: 'Marketplace vendor (Amazon/Flipkart) — name mismatch expected due to varying third-party seller names; check skipped'
    });
  } else {
    const pv = normalizeCompanyName(pdfBill.vendor_name);
    const bv = normalizeCompanyName(booksBill.vendor_name);
    const namesMatch = pv !== '' && bv !== '' && pv === bv;

    if (namesMatch) {
      checks.push({ id: 1, label: 'Vendor Name', type: 'hard', pdfVal: pdfBill.vendor_name, booksVal: booksBill.vendor_name, pass: true,
        note: 'Punctuation, case, and legal-suffix (Pvt/Ltd vs Private/Limited) insensitive compare' });
    } else if (gstinMatches) {
      // Names differ but GSTIN is identical — trust the GSTIN as proof of
      // same legal entity (franchise/trading-name scenario), don't fail.
      checks.push({ id: 1, label: 'Vendor Name', type: 'hard', pdfVal: pdfBill.vendor_name, booksVal: booksBill.vendor_name, pass: true,
        note: `Name differs ("${pdfBill.vendor_name}" vs "${booksBill.vendor_name}") but Vendor GSTIN matches exactly — trusted as same legal entity (franchise/trading name)` });
    } else {
      checks.push({ id: 1, label: 'Vendor Name', type: 'hard', pdfVal: pdfBill.vendor_name, booksVal: booksBill.vendor_name, pass: false,
        note: 'Punctuation, case, and legal-suffix (Pvt/Ltd vs Private/Limited) insensitive compare' });
    }
  }
}

// 2. Vendor GSTIN — hard exact
{
  const pv = String(pdfBill.vendor_gstin ?? '').trim().toLowerCase();
  const bv = String(booksBill.gst_no ?? '').trim().toLowerCase();
  checks.push({ id: 2, label: 'Vendor GSTIN', type: 'hard', pdfVal: pdfBill.vendor_gstin, booksVal: booksBill.gst_no, pass: pv !== '' && bv !== '' && pv === bv, note: null });
}

// 3. Vendor PAN
{
  const booksPan = booksBill.pan_no || null;
  if (booksPan) {
    const pv = String(pdfBill.vendor_pan ?? '').trim().toLowerCase();
    const bv = String(booksPan).trim().toLowerCase();
    checks.push({ id: 3, label: 'Vendor PAN', type: 'hard', pdfVal: pdfBill.vendor_pan, booksVal: booksPan, pass: pv === bv, note: null });
  } else {
    const pdfPan   = String(pdfBill.vendor_gstin || '').substring(2, 12);
    const booksPan2 = String(booksBill.gst_no || '').substring(2, 12);
    checks.push({ id: 3, label: 'Vendor PAN (derived from GSTIN)', type: 'hard', pdfVal: pdfPan, booksVal: booksPan2, pass: pdfPan.toLowerCase() === booksPan2.toLowerCase(), note: 'Derived from GSTIN chars 3-12' });
  }
}

// 4. Vendor State — FIX: normalize both PDF and Books values to a plain state
// name (handles "07-Delhi" vs "DL" vs "Delhi" all resolving to the same state)
{
  // YEH KARO (sahi):
const stateCodeFromGstin = booksBill.gst_no ? booksBill.gst_no.substring(0,2) : null;
const booksStateRaw = booksBill.billing_address?.state ||
                   (stateCodeFromGstin ? STATE_CODE_TO_NAME[stateCodeFromGstin] : null) ||
                   (booksBill.source_of_supply === 'UK' ? 'Uttarakhand' : booksBill.source_of_supply) ||
                   null;
  
  const pdfState = pdfBill.vendor_state;
  const pass = normalizeState(pdfState) && normalizeState(booksStateRaw) &&
               normalizeState(pdfState) === normalizeState(booksStateRaw);
  checks.push({ id: 4, label: 'Vendor State', type: 'hard', pdfVal: pdfState, booksVal: booksStateRaw, pass,
    note: booksBill.billing_address?.state ? 'Normalized code/abbreviation/full-name before compare' : 'Books billing_address.state empty → derived from source_of_supply; normalized before compare' });
}

// 5. Place of Supply — FIX: Books place_of_supply often null in bill response
// Use source_of_supply code mapping
// 5. Place of Supply
// Check #5 — Place of Supply with vendor/buyer GSTIN fallback resolution
// 5. Place of Supply — ambiguity-aware resolution against vendor/buyer GSTIN state
// Check #5 — Place of Supply with vendor/buyer GSTIN fallback resolution
let resolvedPoSCode;
{
  const vendorStateCode = pdfBill.vendor_gstin ? pdfBill.vendor_gstin.substring(0,2) : null;
  const buyerStateCode = deriveBuyerStateCode(booksBill); // ← was hardcoded "05"
  const extractedPoS = pdfBill.place_of_supply || "";
  const extractedCode = extractStateCode(extractedPoS); // ← was extractedPoS.substring(0,2)

  const booksPoSRaw = booksBill.destination_of_supply || booksBill.place_of_supply || "";
  const booksCodeNormalized = normalizeState(booksPoSRaw);

  const matchesVendor = extractedCode === vendorStateCode;
  const matchesBuyer = extractedCode === buyerStateCode;

  let resolvedCode, note;
  if (matchesVendor || matchesBuyer) {
    resolvedCode = extractedCode;
    note = "Explicit Place of Supply matched vendor or buyer state — trusted as-is";
  } else {
    resolvedCode = buyerStateCode;
    note = `Extracted Place of Supply ("${extractedPoS}") matched neither vendor (${vendorStateCode}) nor buyer (${buyerStateCode}) state — treated as ambiguous, defaulted to buyer's registered state`;
  }
  resolvedPoSCode = resolvedCode;

  const resolvedName = (STATE_CODE_TO_NAME[resolvedCode] || '').replace(/\s+/g, '');
  const pass = resolvedName !== '' && resolvedName === booksCodeNormalized;

  checks.push({ id: 5, label: 'Place of Supply', type: 'hard',
    pdfVal: extractedPoS, booksVal: booksPoSRaw, pass, note });
}
// 6. Bill Number
{
  const pv = String(pdfBill.bill_number ?? '').trim().toLowerCase();
  const bv = String(booksBill.bill_number ?? '').trim().toLowerCase();
  checks.push({ id: 6, label: 'Bill Number', type: 'hard', pdfVal: pdfBill.bill_number, booksVal: booksBill.bill_number, pass: pv !== '' && bv !== '' && pv === bv, note: null });
}

// 7. Bill Date
{
  const pdfDateStr = pdfBill.bill_date;
  const booksDateStr = booksBill.date ?? null;   // ← FIX: Zoho field naam "date" hai, "bill_date" nahi
  let pass = false;
  let note = null;

  if (pdfDateStr && booksDateStr) {
    const pdfD = new Date(pdfDateStr);
    const booksD = new Date(booksDateStr);
    const pdfMonthIndex = pdfD.getFullYear() * 12 + pdfD.getMonth();
    const booksMonthIndex = booksD.getFullYear() * 12 + booksD.getMonth();
    const monthDiff = booksMonthIndex - pdfMonthIndex;

    pass = monthDiff === 0 || monthDiff === 1;
    note = monthDiff === 0
      ? 'Same month — exact date not required'
      : monthDiff === 1
      ? 'Booked in following month — allowed per policy'
      : `Month mismatch (${monthDiff > 0 ? '+' : ''}${monthDiff} months)`;
  }

  checks.push({
    id: 7,
    label: 'Bill Date',
    type: 'hard',
    pdfVal: pdfDateStr ?? null,
    booksVal: booksDateStr,
    pass,
    note
  });
}
// 8. Due Date
// {
//   const pv = String(pdfBill.due_date ?? '').trim();
//   const bv = String(booksBill.due_date ?? '').trim();
//   checks.push({ id: 8, label: 'Due Date', type: 'hard', pdfVal: pdfBill.due_date, booksVal: booksBill.due_date, pass: pv !== '' && bv !== '' && pv === bv, note: null });
// }

// Check #8: Due Date
{
  let pdfDueDate = pdfBill.due_date;
  let calcNote = null;

  if (!pdfDueDate && pdfBill.bill_date) {
    const days = pdfBill.payment_due_days ? Number(pdfBill.payment_due_days) : 60;
    const billDateObj = new Date(pdfBill.bill_date);
    billDateObj.setDate(billDateObj.getDate() + days);
    pdfDueDate = billDateObj.toISOString().split('T')[0];
    calcNote = pdfBill.payment_due_days
      ? `No explicit due_date — calculated as bill_date + ${days} days (from payment terms)`
      : `No explicit due_date or terms — defaulted to bill_date + 60 days`;
  }

  const pass = !!(pdfDueDate && booksBill.due_date && pdfDueDate === booksBill.due_date);
  checks.push({
    id: 8,
    label: 'Due Date',
    type: 'hard',
    pdfVal: pdfDueDate,
    booksVal: booksBill.due_date,
    pass,
    note: calcNote
  });
}

// 9. PO Reference — digits only
{
  const pdfPo   = String(pdfBill.po_reference || '').replace(/\D/g, '');
  const booksPo = String(booksBill.reference_number || '').replace(/\D/g, '');
  checks.push({ id: 9, label: 'PO Reference', type: 'hard', pdfVal: pdfPo, booksVal: booksPo, pass: pdfPo !== '' && booksPo !== '' && pdfPo === booksPo, note: 'Digits-only normalised' });
}

// 10. Reverse Charge
{
  function normBool(v) { return ['true','yes','y','1'].includes(String(v ?? '').trim().toLowerCase()) ? 'yes' : 'no'; }
  const pv = normBool(pdfBill.reverse_charge);
  const bv = normBool(booksBill.is_reverse_charge_applicable);
  checks.push({ id: 10, label: 'Reverse Charge (RCM)', type: 'hard', pdfVal: pv, booksVal: bv, pass: pv === bv, note: null });
}

// 11. Currency
{
  const pv = String(pdfBill.currency || 'INR').trim().toUpperCase();
  const bv = String(booksBill.currency_code || 'INR').trim().toUpperCase();
  checks.push({ id: 11, label: 'Currency', type: 'hard', pdfVal: pv, booksVal: bv, pass: pv === bv, note: null });
}

// 12. Exchange Rate
tolCheck(12, 'Exchange Rate', pdfBill.exchange_rate ?? 1, booksBill.exchange_rate ?? 1);

// ── FOOTER / SUMMARY (28–39) ─────────────────────────────────

// CGST/SGST/IGST — Books exposes via taxes[] array (more reliable than flat total fields)
function sumBooksTax(pattern) {
  return (booksBill.taxes || [])
    .filter(t => t.tax_name && t.tax_name.toUpperCase().includes(pattern))
    .reduce((s, t) => s + (t.tax_amount || 0), 0);
}

tolCheck(28, 'Subtotal',         pdfBill.subtotal,           booksBill.sub_total);
tolCheck(29, 'Total Discount',   pdfBill.total_discount ?? 0, booksBill.discount_total ?? 0);
tolCheck(30, 'Total CGST',       pdfBill.total_cgst ?? 0,    sumBooksTax('CGST'));
tolCheck(31, 'Total SGST/UTGST', pdfBill.total_sgst ?? 0,    sumBooksTax('SGST'));
// 32. Total IGST — FIX: booksBill.igst_total does not exist on the Books bill object
// (was always undefined -> defaulted to 0). Use the same taxes[] lookup as CGST/SGST.
tolCheck(32, 'Total IGST',       pdfBill.total_igst ?? 0,    sumBooksTax('IGST'));
tolCheck(33, 'Total Cess',       pdfBill.total_cess ?? 0,    booksBill.tax_total_cess ?? 0);
tolCheck(34, 'Total Tax',        pdfBill.total_tax,           booksBill.tax_total);
tolCheck(35, 'Freight / Shipping', pdfBill.freight ?? 0,     booksBill.shipping_charge ?? 0);
tolCheck(36, 'Other Charges',    pdfBill.other_charges ?? 0, booksBill.adjustment ?? 0);

// 37. TDS — FIX: Always INFO, never fail. Vendor PDF never shows buyer-side TDS.
infoCheck(37, 'TDS / TCS (informational)',
  pdfBill.tds_tcs ?? 0,
  booksBill.tds_amount ?? 0,
  'Vendor PDF always shows 0 — TDS is buyer-side deduction. Not compared, informational only.');

tolCheck(38, 'Round-off', pdfBill.round_off ?? 0, booksBill.adjustment ?? 0);

// 39. Grand Total — compare against Books GROSS (sub_total + tax_total), NOT Books.total which is net of TDS
const booksGrossTotal = (booksBill.sub_total ?? 0) + (booksBill.tax_total ?? 0);
tolCheck(39, 'Grand Total (gross, pre-TDS)', pdfBill.grand_total, booksGrossTotal,
  'Vendor PDF total is gross. Books total is net of TDS — comparing sub_total+tax_total');

// ── LINE ITEMS (13–27) ───────────────────────────────────────
const booksItems = (booksBill.line_items || []).map(li => ({
  name: li.name, item_code: li.item_code || null, hsn: li.hsn_or_sac || null,
  qty: Number(li.quantity), uom: li.unit || null, rate: Number(li.rate),
  item_value: Number(li.quantity) * Number(li.rate),
  discount: Number(li.discount_amount ?? 0), taxable: Number(li.item_total),
  tax_pct: Number(li.tax_percentage ?? 0),
  cgst: Number(li.cgst_amount ?? 0), sgst: Number(li.sgst_amount ?? 0),
  igst: Number(li.igst_amount ?? 0), cess: Number(li.cess_amount ?? 0),
  line_total: Number(li.item_total) + Number(li.tax_amount ?? 0),
  has_po: !!li.purchaseorder_id
}));

const pdfItems = (pdfBill.line_items || []).map(li => ({
  description: li.description, item_code: li.item_code || null, hsn: li.hsn_sac || null,
  qty: Number(li.quantity), uom: li.uom || null, rate: Number(li.unit_rate),
  item_value: Number(li.item_value), discount: Number(li.discount ?? 0),
  taxable: Number(li.taxable_value), tax_pct: Number(li.tax_percent ?? 0),
  cgst: Number(li.cgst ?? 0), sgst: Number(li.sgst ?? 0),
  igst: Number(li.igst ?? 0), cess: Number(li.cess ?? 0),
  line_total: Number(li.line_total)
}));

const itemCountMatch = pdfItems.length === booksItems.length;
checks.push({ id: '13-27_count', label: 'Line Item Count', type: 'hard',
  pdfVal: pdfItems.length, booksVal: booksItems.length, pass: itemCountMatch, note: null });

let lineItemAnalysis = [];
if (!itemCountMatch) {
  lineItemAnalysis.push({
    issue: 'STRUCTURAL MISMATCH — item counts differ; per-line comparison skipped',
    pdf_items: pdfItems, books_items: booksItems
  });
} else {
  // Order-independent matching: har PDF item ke liye best-matching Zoho item dhoondo
const usedBooksIndices = new Set();

pdfItems.forEach((p, i) => {
  let bestMatchIndex = -1;
  let bestMatchScore = -1;

  booksItems.forEach((b, bIdx) => {
    if (usedBooksIndices.has(bIdx)) return; // yeh Zoho item already kisi aur PDF-line se match ho chuka hai

    let score = 0;
    // HSN match — strong signal
    if (p.hsn && b.hsn && String(p.hsn) === String(b.hsn)) score += 3;
    // Rate match — strong signal
    if (isClose(p.rate, b.rate)) score += 3;
    // Quantity match — medium signal
    if (p.qty === b.qty) score += 2;
    // Description contains first word of PDF description — weak signal
    if (b.name && p.description) {
      const firstWord = String(p.description).toLowerCase().split(' ')[0];
      if (String(b.name).toLowerCase().includes(firstWord)) score += 1;
    }

    if (score > bestMatchScore) {
      bestMatchScore = score;
      bestMatchIndex = bIdx;
    }
  });

  // Minimum threshold — agar score bahut kam hai, to match mat karo (galat match se better hai no-match)
  const MIN_MATCH_SCORE = 3;
  const b = (bestMatchIndex !== -1 && bestMatchScore >= MIN_MATCH_SCORE) ? booksItems[bestMatchIndex] : null;

  if (b) usedBooksIndices.add(bestMatchIndex);

  if (!b) {
    lineItemAnalysis.push({
      line: i + 1,
      issue: 'No confident match found in Books line items for this PDF line',
      pdf: p, books: null
    });
    return;
  }

  lineItemAnalysis.push({
    line: i + 1,
    matched_books_line: bestMatchIndex + 1,
    match_score: bestMatchScore,
    item_code_match:   p.item_code ? String(p.item_code).toLowerCase() === String(b.item_code || '').toLowerCase() : null,
    description_match: b.name ? String(b.name).toLowerCase().includes(String(p.description || '').toLowerCase().split(' ')[0]) : null,
    hsn_match:         p.hsn === b.hsn,
    qty_match:         p.qty === b.qty,
    uom_match:         p.uom ? String(p.uom).toLowerCase() === String(b.uom || '').toLowerCase() : null,
    rate_match:        isClose(p.rate, b.rate),
    item_value_match:  isClose(p.item_value, b.item_value),
    discount_match:    isClose(p.discount, b.discount),
    taxable_match:     isClose(p.taxable, b.taxable),
    tax_pct_match:     p.tax_pct === b.tax_pct,
    cgst_match:        isClose(p.cgst, b.cgst),
    sgst_match:        isClose(p.sgst, b.sgst),
    igst_match:        isClose(p.igst, b.igst),
    cess_match:        isClose(p.cess, b.cess),
    line_total_match:  isClose(p.line_total, b.line_total),
    pdf: p, books: b
  });
});
}

// ── DERIVED CHECKS (40–47) ───────────────────────────────────

// 40. GSTIN Checksum
function validateGstin(gstin) {
  if (!gstin) return { valid: false, reason: 'GSTIN missing' };
  const re = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
  if (!re.test(gstin)) return { valid: false, reason: 'Regex failed' };
  const map = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = map.indexOf(gstin[i]);
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  const checkChar = map[(36 - (sum % 36)) % 36];
  if (checkChar !== gstin[14]) return { valid: false, reason: `Checksum mismatch (expected ${checkChar}, got ${gstin[14]})` };
  return { valid: true, reason: 'Valid' };
}
const gstinResult = validateGstin(String(pdfBill.vendor_gstin || '').toUpperCase());
derivedCheck(40, 'GSTIN Format + Checksum Validity', gstinResult.valid, gstinResult.reason);

// 41. Tax Type Correctness
// const vendorSC = parseInt(String(pdfBill.vendor_gstin || '').substring(0, 2), 10);
// const posText  = String(pdfBill.place_of_supply || '').trim();
// const posSC    = parseInt(posText.substring(0, 2), 10);
// const isIntra  = !isNaN(vendorSC) && !isNaN(posSC) && vendorSC === posSC;
// const hasCgst  = (pdfBill.total_cgst ?? 0) > 0;
// const hasIgst  = (pdfBill.total_igst ?? 0) > 0;
// let taxTypePass, taxTypeDetail;
// if (isNaN(vendorSC) || isNaN(posSC)) {
//   taxTypePass = false;
//   taxTypeDetail = `Cannot determine state codes — GSTIN: ${pdfBill.vendor_gstin}, PoS: ${posText}`;
// } else if (isIntra) {
//   taxTypePass = hasCgst && !hasIgst;
//   taxTypeDetail = `Intra-state (vendor ${vendorSC} = PoS ${posSC}); expected CGST+SGST; PDF CGST=${pdfBill.total_cgst}, IGST=${pdfBill.total_igst}`;
// } else {
//   taxTypePass = !hasCgst && hasIgst;
//   taxTypeDetail = `Inter-state (vendor ${vendorSC} vs PoS ${posSC}); expected IGST; PDF CGST=${pdfBill.total_cgst}, IGST=${pdfBill.total_igst}`;
// }
// derivedCheck(41, 'Tax Type Correctness (CGST+SGST vs IGST)', taxTypePass, taxTypeDetail);

// 41. Tax Type Correctness — reuse Check #5's resolved state code, don't re-derive
const vendorSC = parseInt(String(pdfBill.vendor_gstin || '').substring(0, 2), 10);
const posSC    = parseInt(resolvedPoSCode, 10); // ← was parseInt(posText.substring(0,2)) before
const isIntra  = !isNaN(vendorSC) && !isNaN(posSC) && vendorSC === posSC;
const hasCgst  = (pdfBill.total_cgst ?? 0) > 0;
const hasIgst  = (pdfBill.total_igst ?? 0) > 0;
let taxTypePass, taxTypeDetail;
if (isNaN(vendorSC) || isNaN(posSC)) {
  taxTypePass = false;
  taxTypeDetail = `Cannot determine state codes — GSTIN: ${pdfBill.vendor_gstin}, resolved PoS code: ${resolvedPoSCode}`;
} else if (isIntra) {
  taxTypePass = hasCgst && !hasIgst;
  taxTypeDetail = `Intra-state (vendor ${vendorSC} = resolved PoS ${posSC}); expected CGST+SGST; PDF CGST=${pdfBill.total_cgst}, IGST=${pdfBill.total_igst}`;
} else {
  taxTypePass = !hasCgst && hasIgst;
  taxTypeDetail = `Inter-state (vendor ${vendorSC} vs resolved PoS ${posSC}); expected IGST; PDF CGST=${pdfBill.total_cgst}, IGST=${pdfBill.total_igst}`;
}
derivedCheck(41, 'Tax Type Correctness (CGST+SGST vs IGST)', taxTypePass, taxTypeDetail);

// 42. Tax Recomputation
const taxRecompIssues = [];
(pdfBill.line_items || []).forEach((li, i) => {
  const expected = Math.round((Number(li.taxable_value) * Number(li.tax_percent) / 100) * 100) / 100;
  const actual = Number(li.cgst ?? 0) + Number(li.sgst ?? 0) + Number(li.igst ?? 0) + Number(li.cess ?? 0);
  if (!isClose(expected, actual))
    taxRecompIssues.push({ line: i+1, description: li.description, taxable: li.taxable_value, rate_pct: li.tax_percent, expected_tax: expected, actual_tax: actual });
});
derivedCheck(42, 'Tax Recomputation (taxable x rate% = line tax)',
  taxRecompIssues.length === 0, taxRecompIssues.length === 0 ? 'All lines pass' : taxRecompIssues);

// 43. Line Sum = Subtotal
const sumOfTaxable = (pdfBill.line_items || []).reduce((acc, li) => acc + Number(li.taxable_value ?? 0), 0);
derivedCheck(43, 'Line Sum = Subtotal',
  isClose(sumOfTaxable, pdfBill.subtotal),
  `Sum=${sumOfTaxable.toFixed(2)}, subtotal=${pdfBill.subtotal}`);

// 44. Arithmetic Integrity
const pdfRecomputed = (pdfBill.subtotal ?? 0) - (pdfBill.total_discount ?? 0) + (pdfBill.total_tax ?? 0)
  + (pdfBill.freight ?? 0) + (pdfBill.other_charges ?? 0) - (pdfBill.round_off ?? 0);
derivedCheck(44, 'PDF Arithmetic Integrity',
  isClose(pdfRecomputed, pdfBill.grand_total),
  `Recomputed=${pdfRecomputed.toFixed(2)}, grand_total=${pdfBill.grand_total}`);

// 45. HSN Tax Rate Consistency
const HSN_TAX_MAP = {
  '3004': [5,12], '3003': [5,12], '2941': [5], '3822': [18],
  '998211': [18], '998212': [18], '998213': [18], '998214': [18],
  '998393': [18], '9983': [18], '9954': [18]
};
const hsnIssues = [];
(pdfBill.line_items || []).forEach((li, i) => {
  const hsn = String(li.hsn_sac || '');
  const allowed = HSN_TAX_MAP[hsn] || HSN_TAX_MAP[hsn.substring(0,4)] || null;
  if (allowed && !allowed.includes(Number(li.tax_percent ?? 0)))
    hsnIssues.push({ line: i+1, hsn, tax_percent: li.tax_percent, allowed_slabs: allowed });
});
derivedCheck(45, 'HSN Tax Rate Consistency',
  hsnIssues.length === 0, hsnIssues.length === 0 ? 'All pass' : hsnIssues);

// 46. Duplicate Bill Check
const dupFound = auditHistory.some(r =>
  String(r.bill_number || '').trim() === String(pdfBill.bill_number || '').trim() && r.verdict === 'CLEAN'
);
derivedCheck(46, 'Duplicate Bill Check',
  !dupFound,
  dupFound ? `DUPLICATE: Bill ${pdfBill.bill_number} already has CLEAN record` : `No prior CLEAN record for ${pdfBill.bill_number}`);

// ── CHECK #47 — 3-WAY MATCH ──────────────────────────────────
if (!poData) {
  checks.push({ id: 47, label: '3-Way Match (Bill vs PO vs GRN)', type: 'derived',
    pass: true, warning: 'No PO linked to this bill in Zoho Books — 3-way match skipped',
    detail: 'bill.purchaseorders[] empty', note: null });
} else {
  const poItems   = poData.line_items || [];
  const billItems = booksBill.line_items || [];

  const totalQtyReceived = poItems.reduce((s, l) => s + Number(l.quantity_received ?? 0), 0);
  const isService = totalQtyReceived === 0;
  const issues = [];
  const matchResults = [];

  billItems.forEach((b, i) => {
    // Match PO line by item_id first, then by position
   const poLi = poItems.find(p => p.item_id && p.item_id === b.item_id);

if (!poLi) {
  const message = b.purchaseorder_id 
    ? `Item is linked to a PO (purchaseorder_id present) but no matching line item found in PO data — possible item_id mismatch`
    : `Item added to bill WITHOUT a PO — no purchaseorder_id`;

  issues.push({ line: i+1, issue: message, item: b.name });
  matchResults.push({
    line: i+1, item: b.name,
    has_po: !!b.purchaseorder_id,
    qty_match: null, rate_match: null,
    bill_qty: b.quantity, po_qty: null,
    bill_rate: b.rate, po_rate: null,
    grn_check: null
  });
  return;
}

    const qtyMatch  = Number(b.quantity) === Number(poLi.quantity);
    const rateMatch = isClose(Number(b.rate), Number(poLi.rate));

    if (!qtyMatch)
      issues.push({ line: i+1, issue: `Qty mismatch: bill=${b.quantity}, PO=${poLi.quantity}`, item: b.name });
    if (!rateMatch)
      issues.push({ line: i+1, issue: `Rate mismatch: bill=${b.rate}, PO=${poLi.rate}`, item: b.name });

    // GRN check — only for physical goods
    let grnCheck = null;
    if (!isService) {
      const qtyReceived = Number(poLi.quantity_received ?? 0);
      grnCheck = { qty_received: qtyReceived, qty_billed: Number(b.quantity), overbilling: Number(b.quantity) > qtyReceived };
      if (grnCheck.overbilling)
        issues.push({ line: i+1, issue: `Overbilling: billed=${b.quantity} > received=${qtyReceived}`, item: b.name });
    }

    matchResults.push({
      line: i+1, item: b.name,
      has_po: !!b.purchaseorder_id,
      qty_match: qtyMatch, rate_match: rateMatch,
      bill_qty: b.quantity, po_qty: poLi.quantity,
      bill_rate: b.rate, po_rate: poLi.rate,
      grn_check: grnCheck
    });
  });

  checks.push({
    id: 47,
    label: isService ? '3-Way Match — Bill vs PO (service bill, GRN N/A)' : '3-Way Match — Bill vs PO vs GRN',
    type: 'derived',
    pass: issues.length === 0,
    detail: { po_number: poData.purchaseorder_number, po_status: poData.status, is_service_bill: isService, issues, line_results: matchResults },
    note: isService ? 'quantity_received=0 on all PO lines — service bill, GRN skipped' : 'Physical goods — overbilling checked'
  });
}

// Evidence availability overrides: an absent supplier document can never verify a field.
const FIELD_LABELS = ["Vendor Name","Vendor GSTIN","Vendor PAN","Vendor State","Place of Supply","Bill Number","Bill Date","Due Date","PO Reference","Reverse Charge (RCM)","Currency","Exchange Rate","Item Code","Description","HSN / SAC","Quantity","Unit of Measure","Unit Rate","Item Value","Discount","Taxable Value","Tax Percentage","CGST","SGST / UTGST","IGST","Cess","Line Total","Subtotal","Total Discount","Total CGST","Total SGST / UTGST","Total IGST","Total Cess","Total Tax","Freight / Shipping","Other Charges","TDS / TCS","Round Off","Grand Total","GSTIN Format + Checksum Validity","Tax Type Correctness","Tax Recomputation","Line Sum = Subtotal","PDF Arithmetic Integrity","HSN Tax Rate Consistency","Duplicate Bill Check","3-Way Match"];
const noSource = ['attachment_missing','vendor_bill_missing'].includes(pdfBill.source_status) || ['payment_receipt','other'].includes(pdfBill.document_type);
const noLines = !Array.isArray(pdfBill.line_items) || pdfBill.line_items.length === 0 || pdfBill.line_items_missing === true;
const summaryError = noSource ? (pdfBill.source_status === 'attachment_missing' ? 'Attachment missing' : 'Vendor / supplier bill missing') : (noLines ? 'Line items missing' : null);
function failUnverified(c, reason) { c.pass=false;c.verification_status='unverified';c.detail=reason;c.note=reason;delete c.warning; }
if (noSource) {
 for (const c of checks) failUnverified(c, summaryError + ' — no supplier document was available to verify this field');
 for (let id=1;id<=47;id++) {
  if (!checks.some(c=>c.id===id)) checks.push({id,label:FIELD_LABELS[id-1],type:'evidence',pdfVal:null,booksVal:null,pass:false,verification_status:'unverified',detail:summaryError+' — nothing verified'});
 }
 checks.push({id:'source_document',label:summaryError,type:'evidence',pdfVal:null,booksVal:null,pass:false,verification_status:'unverified',detail:summaryError});
 lineItemAnalysis=[{issue:summaryError+' — all line-item fields unverified'}];
} else if (noLines) {
 for (const c of checks) if(c.id==='13-27_count' || [42,43,45,47].includes(c.id)) failUnverified(c,'Line items missing — check cannot be verified');
 for(let id=13;id<=27;id++) checks.push({id,label:FIELD_LABELS[id-1],type:'evidence',pdfVal:null,booksVal:null,pass:false,verification_status:'unverified',detail:'Line items missing — field cannot be verified'});
 lineItemAnalysis=[{issue:'Line items missing',unverified_fields:FIELD_LABELS.slice(12,27)}];
}
// ── OUTPUT ───────────────────────────────────────────────────
const failedChecks = checks.filter(c => !c.pass);
const warnChecks   = checks.filter(c => c.warning);
const infoChecks   = checks.filter(c => c.type === 'info');

return [{
  json: {
    bill_number:         booksBill.bill_number,
    bill_id: booksBill.bill_id,
    summary_error: summaryError,
    source_status: noSource ? (pdfBill.source_status || 'vendor_bill_missing') : (noLines ? 'line_items_missing' : 'available'),
    verified_fields_count: noSource ? 0 : checks.filter(c=>c.pass).length,
    verdict:             failedChecks.length === 0 ? 'CLEAN' : 'FLAGGED',
    total_checks:        checks.length,
    failed_checks_count: failedChecks.length,
    warning_count:       warnChecks.length,
    failed_checks:       failedChecks,
    warnings:            warnChecks,
    info:                infoChecks,
    all_checks:          checks,
    line_item_analysis:  lineItemAnalysis
  }
}];
