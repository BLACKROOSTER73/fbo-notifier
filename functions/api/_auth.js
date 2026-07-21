// functions/api/_auth.js
// Shared helpers for admin session auth on Cloudflare Pages Functions.
// Sessions are signed, stateless cookies (HMAC-SHA256) — no KV/D1 lookup
// needed to validate a session, only to issue one at login.
//
// Required environment variables / secrets (set via `wrangler secret put`):
//   ADMIN_USERNAME   - the admin login username
//   ADMIN_PASSWORD   - the admin login password
//   SESSION_SECRET   - random long string used to sign session cookies

const COOKIE_NAME = 'fbo_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export async function requireAdmin(request, env) {
  const session = await readSession(request, env);
  if (!session || !session.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    });
  }
  return null;
}

export async function readSession(request, env) {
  const cookie = getCookie(request, COOKIE_NAME);
  if (!cookie) return null;

  const [payloadB64, sigB64] = cookie.split('.');
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = await sign(payloadB64, env.SESSION_SECRET);
  if (expectedSig !== sigB64) return null;

  try {
    const payload = JSON.parse(atob(payloadB64));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function createSessionCookie(env, username) {
  const payload = { user: username, exp: Date.now() + SESSION_TTL_MS };
  const payloadB64 = btoa(JSON.stringify(payload));
  const sig = await sign(payloadB64, env.SESSION_SECRET);
  const value = `${payloadB64}.${sig}`;

  return `${COOKIE_NAME}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

function getCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  const match = header.match(new RegExp(`${name}=([^;]+)`));
  return match ? match[1] : null;
}

async function sign(data, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuffer = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(sigBuffer)));
}
