import { getSession } from '../_auth.js';

export async function onRequestGet({ request, env }) {
  const session = await getSession(request, env);
  return new Response(JSON.stringify({ authenticated: !!session, user: session?.username || null }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}
