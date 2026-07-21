// functions/api/fbos-submission.js
// POST /api/fbos-submission -> record a public FBO email into fbo_submissions

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const icao = (body.icao || '').toUpperCase().trim();
  const email = (body.email || '').trim();
  const name = (body.name || '').trim();
  const phone = (body.phone || '').trim();

  if (!icao || icao.length !== 4) {
    return json({ error: 'Valid 4-letter ICAO required' }, 400);
  }
  if (!email) {
    return json({ error: 'Email required' }, 400);
  }

  await env.DB
    .prepare(
      `INSERT INTO fbo_submissions (icao, name, email, phone, status, submitted_at)
       VALUES (?, ?, ?, ?, 'pending', ?)`
    )
    .bind(icao, name || null, email, phone || null, Date.now())
    .run();

  return json({ ok: true, status: 'pending' });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}