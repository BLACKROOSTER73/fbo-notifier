import { createSessionCookie } from '../_auth.js';

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid JSON body' }, 400); }
  const username = String(body.username || '').trim();
  const password = String(body.password || '').trim();
  if (username !== env.ADMIN_USERNAME || password !== env.ADMIN_PASSWORD) {
    return json({ error: 'Invalid credentials' }, 401);
  }
  const cookie = await createSessionCookie(username, env.SESSION_SECRET);
  return new Response(JSON.stringify({ ok: true, user: username }), {
    status: 200,
    headers: { 'content-type': 'application/json', 'set-cookie': cookie },
  });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
}
