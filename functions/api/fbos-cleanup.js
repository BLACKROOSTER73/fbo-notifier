import { requireAdmin } from './_auth.js';

// POST /api/fbos-cleanup
// Purges rejected submissions older than 30 days.
export async function onRequestPost({ request, env }) {
  const authError = await requireAdmin(request, env);
  if (authError) return authError;

  const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
  const cutoff = Date.now() - THIRTY_DAYS_MS;

  // Count how many rows would be affected
  const countRow = await env.DB
    .prepare(
      `SELECT COUNT(*) AS count
       FROM fbo_submissions
       WHERE status = 'rejected'
         AND reviewed_at IS NOT NULL
         AND reviewed_at < ?`
    )
    .bind(cutoff)
    .first();

  const toDelete = countRow ? countRow.count || 0 : 0;

  if (toDelete > 0) {
    await env.DB
      .prepare(
        `DELETE FROM fbo_submissions
         WHERE status = 'rejected'
           AND reviewed_at IS NOT NULL
           AND reviewed_at < ?`
      )
      .bind(cutoff)
      .run();
  }

  return json({ ok: true, deleted: toDelete, cutoff });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
