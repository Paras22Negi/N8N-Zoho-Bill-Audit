// n8n Code node: "Reattach PDF For Re-render"
const att = $('Attach PDF For Render').first();
const prev = $input.first().json;
return [{ json: { text: att.json.text || '', render_attempt: prev.render_attempt || 1, give_up: !!prev.give_up, reason: prev.reason || null, bad_pages: prev.bad_pages || [], good_pages: prev.good_pages || [], page_count: prev.page_count || null }, binary: att.binary }];
