// n8n Code node: "dedup1"
const fileId = String($json.bill_id || "");

const now = Date.now();
const staticData = $getWorkflowStaticData("global");
if (!staticData.recentFiles) staticData.recentFiles = {};

for (const key of Object.keys(staticData.recentFiles)) {
  if (now - staticData.recentFiles[key] > 600000) delete staticData.recentFiles[key];
}

if (!fileId) return $input.all();

if (staticData.recentFiles[fileId]) {
  console.log(`Duplicate blocked (dedup): ${fileId}`);
  return [];
}

staticData.recentFiles[fileId] = now;
return $input.all();
