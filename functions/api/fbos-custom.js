import { requireAdmin } from './_auth.js';

// GET /api/fbos-custom — list all custom (admin-added) FBO entries, optionally
// filtered by ICAO. Used by the admin panel's Custom FBO Editor to show every
// entry currently stored, instead of only supporting blind create/delete.
export async function onRequestGet({ request, env }) {
  const authError = await requireAdmin(request, env);
  if (authError) return authError;

  const url = new URL(request.url);
  const icao = (url.searchParams.get('icao') || '').toUpperCase().trim();

  let sql = "SELECT id, icao, name, email, phone FROM fbos WHERE source = 'custom'";
  const binds = [];
  if (icao && icao.length >= 3 && icao.length <= 4) {
    sql += ' AND icao = ?';
    binds.push(icao);
  }
  sql += ' ORDER BY icao ASC, name ASC';

  const { results } = await env.DB.prepare(sql).bind(...binds).all();
  return json({ items: results || [] });
}

export async function onRequestPost({ request, env }) {
  const authError = await requireAdmin(request, env);
  if (authError) return authError;
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid JSON body' }, 400); }
  const icao = (body.icao || '').toUpperCase().trim();
  const name = (body.name || '').trim();
  const email = (body.email || '').trim();
  const phone = (body.phone || '').trim();
  if (!icao || icao.length < 3 || icao.length > 4) return json({ error: 'Valid 3–4 character airport identifier required' }, 400);
  if (!name || !email) return json({ error: 'name and email required for custom FBO' }, 400);
  await env.DB
    .prepare(`INSERT INTO fbos (icao, name, email, phone, source) VALUES (?, ?, ?, ?, 'custom')
              ON CONFLICT(icao, name, email) DO UPDATE SET phone = excluded.phone, source = 'custom'`)
    .bind(icao, name, email, phone || null)
    .run();
  return json({ ok: true, action: 'upsert', icao, name, email, phone, source: 'custom' });
}

export async function onRequestDelete({ request, env }) {
  const authError = await requireAdmin(request, env);
  if (authError) return authError;
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid JSON body' }, 400); }
  const icao = (body.icao || '').toUpperCase().trim();
  const name = (body.name || '').trim();
  const email = (body.email || '').trim();
  if (!icao || icao.length < 3 || icao.length > 4) return json({ error: 'Valid 3–4 character airport identifier required' }, 400);
  if (!email && !name) return json({ error: 'name or email required for delete' }, 400);
  await env.DB
    .prepare('DELETE FROM fbos WHERE icao = ? AND source = "custom" AND (name = ? OR email = ?)')
    .bind(icao, name || null, email || null)
    .run();
  return json({ ok: true, action: 'delete-custom', icao, name, email });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
}