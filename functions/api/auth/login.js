// functions/api/auth/login.js
// POST /api/auth/login { username, password } -> sets session cookie

import { createSessionCookie } from '../_auth.js';

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const { username, password } = body || {};

  if (
    !username ||
    !password ||
    username !== env.ADMIN_USERNAME ||
    password !== env.ADMIN_PASSWORD
  ) {
    return json({ error: 'Invalid username or password' }, 401);
  }

  const cookie = await createSessionCookie(env, username);

  return new Response(JSON.stringify({ authenticated: true, user: username }), {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'set-cookie': cookie,
    },
  });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
