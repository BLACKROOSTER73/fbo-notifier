// functions/api/fbos-submission.js
// Records a pending FBO submission for admin review — but skips the insert
// entirely if the email is already known for that ICAO, either as a
// scraped/custom entry in `fbos`, or as an existing pending/approved row in
// `fbo_submissions`. This stops the review queue from filling up with
// duplicates every time a crew re-drafts an email to an FBO already on file.

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid JSON body' }, 400); }

  const icao = (body.icao || '').toUpperCase().trim();
  const email = (body.email || '').trim().toLowerCase();
  const name = (body.name || '').trim();
  const phone = (body.phone || '').trim();

  if (!icao || icao.length !== 4) return json({ error: 'Valid 4-letter ICAO required' }, 400);
  if (!email) return json({ error: 'Email required' }, 400);

  const existingFbo = await env.DB
    .prepare('SELECT id FROM fbos WHERE icao = ? AND LOWER(email) = ?')
    .bind(icao, email)
    .first();

  if (existingFbo) {
    return json({ ok: true, status: 'skipped', reason: 'already-known-fbo' });
  }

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
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
}
