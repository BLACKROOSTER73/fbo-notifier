// functions/api/fbos-submission.js
// Records a pending FBO submission for admin review, but skips inserting
// when the email is already known for that airport (fbos) or already queued.

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const icao = (body.icao || '').toUpperCase().trim();
  const emailRaw = (body.email || '').trim();
  const email = emailRaw.toLowerCase();
  const name = (body.name || '').trim();
  const phone = (body.phone || '').trim();

  // 3–4 character IDs (ICAO or local FAA)
  if (!icao || icao.length < 3 || icao.length > 4) {
    return json({ error: 'Valid 3–4 character airport identifier required' }, 400);
  }
  if (!emailRaw) {
    return json({ error: 'Email required' }, 400);
  }

  // 1) Already a known FBO for this airport?
  const existingFbo = await env.DB
    .prepare('SELECT id FROM fbos WHERE icao = ? AND LOWER(email) = ?')
    .bind(icao, email)
    .first();

  if (existingFbo) {
    return json({ ok: true, status: 'skipped', reason: 'already-known-fbo' });
  }

  // 2) Already queued or approved for review?
  const existingSubmission = await env.DB
    .prepare(
      `SELECT id FROM fbo_submissions
       WHERE icao = ? AND LOWER(email) = ? AND status IN ('pending', 'approved')`
    )
    .bind(icao, email)
    .first();

  if (existingSubmission) {
    return json({ ok: true, status: 'skipped', reason: 'already-queued' });
  }

  // 3) New combination → insert
  await env.DB
    .prepare(
      `INSERT INTO fbo_submissions (icao, name, email, phone, status, submitted_at)
       VALUES (?, ?, ?, ?, 'pending', ?)`
    )
    .bind(icao, name || null, emailRaw, phone || null, Date.now())
    .run();

  return json({ ok: true, status: 'pending' });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}