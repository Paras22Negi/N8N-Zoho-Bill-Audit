// n8n Code node: "Track Retry Count (Add Bill Comment)"
return $input.all().map((item) => {
  const count = (item.json._mcpRetryCount || 0) + 1;
  return { json: { ...item.json, _mcpRetryCount: count } };
});
