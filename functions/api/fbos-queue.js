// functions/api/fbos-queue.js
// GET /api/fbos-queue?icao=KTEB&status=pending -> list submissions
// POST /api/fbos-queue -> approve into fbos as source='custom'
// DELETE /api/fbos-queue -> mark as rejected

import { requireAdmin } from './_auth.js';

export async function onRequestGet({ request, env }) {
  const authError = await requireAdmin(request, env);
  if (authError) return authError;

  const url = new URL(request.url);
  const icao = (url.searchParams.get('icao') || '').toUpperCase().trim();
  const status = (url.searchParams.get('status') || '').trim();

  let sql =
    'SELECT id, icao, name, email, phone, status, submitted_at, reviewed_at, reviewer, notes FROM fbo_submissions';
  const binds = [];
  const where = [];

  if (icao && icao.length === 4) {
    where.push('icao = ?');
    binds.push(icao);
  }
  if (status && status !== 'all') {
    where.push('status = ?');
    binds.push(status);
  }
  if (where.length) {
    sql += ' WHERE ' + where.join(' AND ');
  }
  sql += ' ORDER BY submitted_at DESC';

  const { results } = await env.DB.prepare(sql).bind(...binds).all();
  return json({ items: results || [] });
}

export async function onRequestPost({ request, env }) {
  const authError = await requireAdmin(request, env);
  if (authError) return authError;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const id = Number(body.id);
  const reviewer = (body.reviewer || 'admin').trim();
  const notes = (body.notes || '').trim();

  if (!id) {
    return json({ error: 'Submission id required' }, 400);
  }

  const submission = await env.DB
    .prepare(
      'SELECT id, icao, name, email, phone FROM fbo_submissions WHERE id = ?'
    )
    .bind(id)
    .first();

  if (!submission) {
    return json({ error: 'Submission not found' }, 404);
  }

  await env.DB
    .prepare(
      `INSERT INTO fbos (icao, name, email, phone, source)
       VALUES (?, ?, ?, ?, 'custom')
       ON CONFLICT(icao, name, email) DO UPDATE
       SET phone = excluded.phone, source = 'custom'`
    )
    .bind(
      submission.icao,
      submission.name || 'Custom FBO',
      submission.email,
      submission.phone || null
    )
    .run();

  await env.DB
    .prepare(
      'UPDATE fbo_submissions SET status = ?, reviewed_at = ?, reviewer = ?, notes = ? WHERE id = ?'
    )
    .bind('approved', Date.now(), reviewer, notes || null, id)
    .run();

  return json({ ok: true, action: 'approved', submissionId: id });
}

export async function onRequestDelete({ request, env }) {
  const authError = await requireAdmin(request, env);
  if (authError) return authError;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const id = Number(body.id);
  const reviewer = (body.reviewer || 'admin').trim();
  const notes = (body.notes || '').trim();

  if (!id) {
    return json({ error: 'Submission id required' }, 400);
  }

  await env.DB
    .prepare(
      'UPDATE fbo_submissions SET status = ?, reviewed_at = ?, reviewer = ?, notes = ? WHERE id = ?'
    )
    .bind('rejected', Date.now(), reviewer, notes || null, id)
    .run();

  return json({ ok: true, action: 'rejected', submissionId: id });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}