// functions/api/auth/logout.js
// POST /api/auth/logout -> clears session cookie

import { clearSessionCookie } from '../_auth.js';

export async function onRequestPost() {
  return new Response(JSON.stringify({ authenticated: false }), {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'set-cookie': clearSessionCookie(),
    },
  });
}
