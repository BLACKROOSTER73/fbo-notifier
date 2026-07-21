// functions/api/auth/session.js
// GET /api/auth/session -> returns current session state

import { readSession } from '../_auth.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const session = await readSession(request, env);

  return new Response(
    JSON.stringify(
      session ? { authenticated: true, user: session.user } : { authenticated: false, user: null }
    ),
    { status: 200, headers: { 'content-type': 'application/json' } }
  );
}
