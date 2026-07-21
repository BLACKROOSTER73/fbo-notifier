const STALE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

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
      return json({ icao, timezone: meta ? meta.timezone : null, fbos: cached, cacheStatus: 'fresh' });
    }

    const live = await fetchAirnavFbos(icao);
    await replaceFbos(env.DB, icao, live.fbos);
    await upsertAirport(env.DB, icao, live.timezone);

    const merged = await getCachedFbos(env.DB, icao);
    return json({ icao, timezone: live.timezone, fbos: merged, cacheStatus: cached.length > 0 ? 'refreshed' : 'new' });
  } catch (err) {
    const cached = await getCachedFbos(env.DB, icao).catch(() => []);
    if (cached.length > 0) {
      const meta = await getAirportMeta(env.DB, icao).catch(() => null);
      return json({ icao, timezone: meta ? meta.timezone : null, fbos: cached, cacheStatus: 'stale-fallback' });
    }
    return json({ error: 'Unable to fetch FBO data', detail: err.message }, 502);
  }
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
}

async function getCachedFbos(db, icao) {
  const { results } = await db.prepare('SELECT name, email, phone, source FROM fbos WHERE icao = ? ORDER BY CASE source WHEN "custom" THEN 0 ELSE 1 END, name COLLATE NOCASE ASC').bind(icao).all();
  return results || [];
}

async function getAirportMeta(db, icao) {
  return await db.prepare('SELECT icao, timezone, last_checked FROM airports WHERE icao = ?').bind(icao).first();
}

function isStale(meta) {
  if (!meta || !meta.last_checked) return true;
  return Date.now() - meta.last_checked > STALE_AFTER_MS;
}

async function upsertAirport(db, icao, timezone) {
  await db.prepare(`INSERT INTO airports (icao, timezone, last_checked) VALUES (?, ?, ?) ON CONFLICT(icao) DO UPDATE SET timezone = excluded.timezone, last_checked = excluded.last_checked`).bind(icao, timezone || null, Date.now()).run();
}

async function getExclusions(db, icao) {
  const { results } = await db.prepare('SELECT name, email FROM fbo_exclusions WHERE icao = ?').bind(icao).all();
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
  await db.prepare('DELETE FROM fbos WHERE icao = ? AND source = ?').bind(icao, 'airnav').run();
  for (const fbo of fboList) {
    if (matchesExclusion(fbo, exclusions)) continue;
    await db.prepare('INSERT OR IGNORE INTO fbos (icao, name, email, phone, source) VALUES (?, ?, ?, ?, ?)').bind(icao, fbo.name, fbo.email || null, fbo.phone || null, fbo.source || 'airnav').run();
  }
}

async function refreshInBackground(db, icao) {
  try {
    const live = await fetchAirnavFbos(icao);
    await replaceFbos(db, icao, live.fbos);
    await upsertAirport(db, icao, live.timezone);
  } catch {}
}

async function fetchAirnavFbos(icao) {
  const response = await fetch(`https://www.airnav.com/airport/${icao}`, { headers: { 'user-agent': 'Mozilla/5.0', accept: 'text/html,application/xhtml+xml' } });
  if (!response.ok) throw new Error(`airnav returned ${response.status}`);
  const html = await response.text();
  return { timezone: parseTimezone(html), fbos: parseFbos(html) };
}

function parseTimezone(html) {
  const tzMatch = html.match(/Time Zone:\s*<[^>]+>\s*([^<\n]+)/i) || html.match(/Time Zone:\s*([^<\n]+)/i) || html.match(/Timezone:\s*([^<\n]+)/i);
  if (!tzMatch) return null;
  const raw = tzMatch[1].trim();
  const map = { Eastern: 'America/New_York', Central: 'America/Chicago', Mountain: 'America/Denver', Pacific: 'America/Los_Angeles', Alaska: 'America/Anchorage', Hawaii: 'Pacific/Honolulu', UTC: 'UTC', Zulu: 'UTC' };
  for (const key of Object.keys(map)) if (raw.toLowerCase().includes(key.toLowerCase())) return map[key];
  return null;
}

function parseFbos(html) {
  const items = [];
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch;
  while ((rowMatch = rowRegex.exec(html)) !== null) {
    const row = rowMatch[1];
    if (!/mailto:/i.test(row)) continue;
    const emailMatch = row.match(/mailto:([^"'>\s]+)/i);
    const email = emailMatch ? decodeHtml(emailMatch[1].trim()) : '';
    if (!email) continue;
    const text = decodeHtml(stripTags(row)).replace(/\s+/g, ' ').trim();
    const name = text.split(email)[0].replace(/^(FBO|Handler|Ground Handler)\s*/i, '').trim() || 'FBO';
    const phoneMatch = text.match(/(\+?1?[\s.-]*\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4})/);
    items.push({ name, email, phone: phoneMatch ? phoneMatch[1] : null, source: 'airnav' });
  }
  const seen = new Set();
  return items.filter((item) => {
    const key = `${item.name}|${item.email}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function stripTags(input) { return input.replace(/<[^>]+>/g, ' '); }
function decodeHtml(input) { return input.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>'); }
