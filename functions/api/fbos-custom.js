// functions/api/fbos-custom.js
// POST /api/fbos-custom -> upsert custom fbos row
// DELETE /api/fbos-custom -> delete custom fbos row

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
  const phone = (body.phone || '').trim();

  if (!icao || icao.length !== 4) {
    return json({ error: 'Valid 4-letter ICAO required' }, 400);
  }
  if (!name || !email) {
    return json({ error: 'name and email required for custom FBO' }, 400);
  }

  await env.DB
    .prepare(
      `INSERT INTO fbos (icao, name, email, phone, source)
       VALUES (?, ?, ?, ?, 'custom')
       ON CONFLICT(icao, name, email) DO UPDATE
       SET phone = excluded.phone, source = 'custom'`
    )
    .bind(icao, name, email, phone || null)
    .run();

  return json({ ok: true, action: 'upsert', icao, name, email, phone, source: 'custom' });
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
  if (!email && !name) {
    return json({ error: 'name or email required for delete' }, 400);
  }

  await env.DB
    .prepare(
      'DELETE FROM fbos WHERE icao = ? AND source = "custom" AND (name = ? OR email = ?)'
    )
    .bind(icao, name || null, email || null)
    .run();

  return json({ ok: true, action: 'delete-custom', icao, name, email });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}