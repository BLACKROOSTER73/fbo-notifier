// functions/api/get-fbos.js
// Cloudflare Pages Function: GET /api/get-fbos?icao=KTEB
// Uses Cloudflare D1 (bound as env.DB) instead of local better-sqlite3.
//
// Strategy:
//   1. Serve from D1 cache immediately if fresh (< 30 days old).
//   2. If missing or stale, scrape airnav.com live, update D1, then respond.
//   3. On a fresh cache hit, still fire a background re-check via
//      ctx.waitUntil so changes on airnav.com get picked up over time.
//   4. If airnav.com is unreachable, fall back to cached data (even stale).
//
// IMPORTANT: replaceFbos() only deletes/re-inserts rows with source='airnav'
// so custom entries added via the admin panel are never wiped out by a
// scraper refresh.

const STALE_AFTER_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export async function onRequestGet(context) {
  const { request, env, waitUntil } = context;
  const url = new URL(request.url);
  const icao = (url.searchParams.get('icao') || '').toUpperCase().trim();

  if (!icao || icao.length < 3 || icao.length > 4) {
    return json({ error: 'Valid 3–4 character airport identifier required' }, 400);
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

    const merged = await getCachedFbos(env.DB, icao);

    return json({
      icao,
      timezone: live.timezone,
      fbos: merged,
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
    .prepare('SELECT name, email, phone, source FROM fbos WHERE icao = ? ORDER BY source = "custom" DESC, name ASC')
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

// Only touches scraped rows — custom/admin-added rows (source='custom') are
// never deleted here, so they persist across cache refreshes indefinitely.
async function replaceFbos(db, icao, fboList) {
  await db.prepare("DELETE FROM fbos WHERE icao = ? AND source = 'airnav'").bind(icao).run();
  for (const fbo of fboList) {
    await db
      .prepare(
        'INSERT OR IGNORE INTO fbos (icao, name, email, phone, source) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(icao, fbo.name, fbo.email || null, fbo.phone || null, fbo.source || 'airnav')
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

  // airnav.com renders every mailto link's visible text as literally "email",
  // so the link text is useless for a name. The real FBO name is embedded in
  // the mailto "subject" query param instead:
  //   mailto:x@y.com?subject=Message from AirNav.com user to Atlantic Aviation (KDAL)
  // Extract the name between "to " and the trailing "(ICAO)".
  const fbos = [];
  const mailtoRegex = /<a[^>]*href="mailto:([^"]+)"[^>]*>([^<]*)<\/a>/gi;
  let match;
  while ((match = mailtoRegex.exec(html)) !== null) {
    const hrefValue = match[1].trim();
    const [emailRaw, queryString] = hrefValue.split('?');
    const email = emailRaw.trim();
    if (!email) continue;

    let name = (match[2] || '').trim();
    if (!name || name.toLowerCase() === 'email') {
      name = extractFboNameFromSubject(queryString) || 'FBO';
    }

    fbos.push({ name, email, source: 'airnav' });
  }

  const seen = new Set();
  const deduped = fbos.filter((f) => {
    if (seen.has(f.email)) return false;
    seen.add(f.email);
    return true;
  });

  const timezone = parseTimezone(html);

  return { fbos: deduped, timezone };
}

// Prefer a real IANA zone name (e.g. "America/Chicago") over a raw UTC offset
// when airnav.com exposes one, since offsets alone can't account for DST.
// Pulls "Atlantic Aviation" out of a mailto subject like:
// "subject=Message from AirNav.com user to Atlantic Aviation (KDAL)"
function extractFboNameFromSubject(queryString) {
  if (!queryString) return null;
  const params = new URLSearchParams(queryString.replace(/&amp;/g, '&'));
  const subject = params.get('subject');
  if (!subject) return null;

  const decoded = decodeURIComponent(subject.replace(/\+/g, ' '));
  const match = decoded.match(/user to (.+?)\s*\([A-Z0-9]{3,4}\)\s*$/i);
  return match ? match[1].trim() : null;
}

function parseTimezone(html) {
  const ianaMatch = html.match(/Time Zone:\s*<[^>]*>\s*([A-Za-z_]+\/[A-Za-z_]+)/i)
    || html.match(/Time Zone:\s*([A-Za-z_]+\/[A-Za-z_]+)/i);
  if (ianaMatch) return ianaMatch[1].trim();

  const utcMatch = html.match(/UTC\s*([+-]\s*\d{1,2}(?::\d{2})?)/i);
  if (utcMatch) {
    return `UTC${utcMatch[1].replace(/\s+/g, '')}`;
  }

  return null;
}
