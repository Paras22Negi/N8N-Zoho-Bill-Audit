// n8n Code node: "Normalize Extracted Text1"
// Dono possible sources check karo
const text = $json.text || $json.extractedText || '';

return [{
  json: {
    text: text
  }
}];
