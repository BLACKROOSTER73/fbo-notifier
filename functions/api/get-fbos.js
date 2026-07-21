// functions/api/get-fbos.js
// Cloudflare Pages Function: GET /api/get-fbos?icao=KTEB
// Uses Cloudflare D1 (bound as env.DB) instead of local better-sqlite3.
//
// Strategy (unchanged from the Vercel version):
//   1. Serve from D1 cache immediately if fresh (< 30 days old).
//   2. If missing or stale, scrape airnav.com live, update D1, then respond.
//   3. On a fresh cache hit, still fire a background re-check via
//      ctx.waitUntil so changes on airnav.com get picked up over time.
//   4. If airnav.com is unreachable, fall back to cached data (even stale).

const STALE_AFTER_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export async function onRequestGet(context) {
  const { request, env, waitUntil } = context;
  const url = new URL(request.url);
  const icao = (url.searchParams.get('icao') || '').toUpperCase().trim();

  if (!icao || icao.length !== 4) {
    return json({ error: 'Valid 4-letter ICAO code required' }, 400);
  }

  try {
    const cached = await getCachedFbos(env.DB, icao);
    const meta = await getAirportMeta(env.DB, icao);
    const stale = isStale(meta);

    if (cached.length > 0 && !stale) {
      waitUntil(refreshInBackground(env.DB, icao));
      return json({
        icao,
        timezone: meta ? meta.timezone : null,
        fbos: cached,
        cacheStatus: 'fresh',
      });
    }

    const live = await fetchAirnavFbos(icao);
    await replaceFbos(env.DB, icao, live.fbos);
    await upsertAirport(env.DB, icao, live.timezone);

    return json({
      icao,
      timezone: live.timezone,
      fbos: live.fbos,
      cacheStatus: cached.length > 0 ? 'refreshed' : 'new',
    });
  } catch (err) {
    const cached = await getCachedFbos(env.DB, icao).catch(() => []);
    if (cached.length > 0) {
      const meta = await getAirportMeta(env.DB, icao).catch(() => null);
      return json({
        icao,
        timezone: meta ? meta.timezone : null,
        fbos: cached,
        cacheStatus: 'stale-fallback',
      });
    }
    return json({ error: 'Unable to fetch FBO data', detail: err.message }, 502);
  }
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function getCachedFbos(db, icao) {
  const { results } = await db
    .prepare('SELECT name, email, phone FROM fbos WHERE icao = ?')
    .bind(icao)
    .all();
  return results || [];
}

async function getAirportMeta(db, icao) {
  return await db
    .prepare('SELECT icao, timezone, last_checked FROM airports WHERE icao = ?')
    .bind(icao)
    .first();
}

function isStale(meta) {
  if (!meta || !meta.last_checked) return true;
  return Date.now() - meta.last_checked > STALE_AFTER_MS;
}

async function upsertAirport(db, icao, timezone) {
  await db
    .prepare(
      `INSERT INTO airports (icao, timezone, last_checked)
       VALUES (?, ?, ?)
       ON CONFLICT(icao) DO UPDATE SET timezone = excluded.timezone, last_checked = excluded.last_checked`
    )
    .bind(icao, timezone || null, Date.now())
    .run();
}

async function getExclusions(db, icao) {
  const { results } = await db
    .prepare('SELECT name, email FROM fbo_exclusions WHERE icao = ?')
    .bind(icao)
    .all();
  return results || [];
}

function matchesExclusion(fbo, exclusions) {
  const fboName = String(fbo.name || '').trim().toLowerCase();
  const fboEmail = String(fbo.email || '').trim().toLowerCase();
  return exclusions.some((rule) => {
    const ruleName = String(rule.name || '').trim().toLowerCase();
    const ruleEmail = String(rule.email || '').trim().toLowerCase();
    if (ruleEmail && fboEmail && ruleEmail === fboEmail) return true;
    if (ruleName && fboName && fboName.includes(ruleName)) return true;
    return false;
  });
}

async function replaceFbos(db, icao, fboList) {
  const exclusions = await getExclusions(db, icao);
  await db.prepare('DELETE FROM fbos WHERE icao = ?').bind(icao).run();
  for (const fbo of fboList) {
    if (matchesExclusion(fbo, exclusions)) continue;
    await db
      .prepare(
        'INSERT OR IGNORE INTO fbos (icao, name, email, phone, source) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(
        icao,
        fbo.name,
        fbo.email || null,
        fbo.phone || null,
        fbo.source || 'airnav'
      )
      .run();
  }
}

async function refreshInBackground(db, icao) {
  try {
    const live = await fetchAirnavFbos(icao);
    await replaceFbos(db, icao, live.fbos);
    await upsertAirport(db, icao, live.timezone);
  } catch (err) {
    console.warn(`Background refresh failed for ${icao}:`, err.message);
  }
}

// --- airnav.com scraper (Workers runtime — plain regex, no cheerio/DOM needed) ---

async function fetchAirnavFbos(icao) {
  const url = `https://www.airnav.com/airport/${icao}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (FBO Notify Bot; +fbo.brantley.pw)' },
  });

  if (!res.ok) {
    throw new Error(`airnav.com returned ${res.status} for ${icao}`);
  }

  const html = await res.text();

  // Extract mailto links along with the nearest preceding bold/link text as a name guess.
  const fbos = [];
  const mailtoRegex = /<a[^>]*href="mailto:([^"?]+)[^"]*"[^>]*>([^<]*)<\/a>/gi;
  let match;
  while ((match = mailtoRegex.exec(html)) !== null) {
    const email = match[1].trim();
    const linkText = (match[2] || '').trim();
    if (email) {
      fbos.push({ name: linkText || 'FBO', email, source: 'airnav' });
    }
  }

  const seen = new Set();
  const deduped = fbos.filter((f) => {
    if (seen.has(f.email)) return false;
    seen.add(f.email);
    return true;
  });

  let timezone = null;
  const tzMatch = html.match(/UTC\s*[+-]\s*\d{1,2}(?::\d{2})?/i);
  if (tzMatch) timezone = tzMatch[0].replace(/\s+/g, '');

  return { fbos: deduped, timezone };
}
