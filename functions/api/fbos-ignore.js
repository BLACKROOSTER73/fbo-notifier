// functions/api/fbos-ignore.js
// POST /api/fbos-ignore -> add exclusion rule
// DELETE /api/fbos-ignore -> remove exclusion rule

import { requireAdmin } from './_auth.js';

export async function onRequestPost({ request, env }) {
  const authError = await requireAdmin(request, env);
  if (authError) return authError;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const icao = (body.icao || '').toUpperCase().trim();
  const name = (body.name || '').trim();
  const email = (body.email || '').trim();

  if (!icao || icao.length !== 4) {
    return json({ error: 'Valid 4-letter ICAO required' }, 400);
  }
  if (!name && !email) {
    return json({ error: 'name or email required for exclusion' }, 400);
  }

  await env.DB
    .prepare(
      'INSERT OR IGNORE INTO fbo_exclusions (icao, name, email) VALUES (?, ?, ?)'
    )
    .bind(icao, name || null, email || null)
    .run();

  return json({ ok: true, action: 'ignore', icao, name, email });
}

export async function onRequestDelete({ request, env }) {
  const authError = await requireAdmin(request, env);
  if (authError) return authError;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const icao = (body.icao || '').toUpperCase().trim();
  const name = (body.name || '').trim();
  const email = (body.email || '').trim();

  if (!icao || icao.length !== 4) {
    return json({ error: 'Valid 4-letter ICAO required' }, 400);
  }
  if (!name && !email) {
    return json({ error: 'name or email required for exclusion deletion' }, 400);
  }

  await env.DB
    .prepare(
      'DELETE FROM fbo_exclusions WHERE icao = ? AND (name = ? OR email = ?)'
    )
    .bind(icao, name || null, email || null)
    .run();

  return json({ ok: true, action: 'unignore', icao, name, email });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}