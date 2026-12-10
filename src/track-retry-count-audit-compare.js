// n8n Code node: "Track Retry Count (Audit Compare)"
return $input.all().map((item) => {
  const count = (item.json._mcpRetryCount || 0) + 1;
  return { json: { ...item.json, _mcpRetryCount: count } };
});
