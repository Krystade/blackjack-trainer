/**
 * Owner 2026-11-30 (note 4): the nightly streak reminder. The app registers a
 * Web Push subscription with its reminder time and time zone, and reports
 * whether today's goal is met. A cron every 5 minutes sends a payloadless push
 * to each subscription whose local time has passed its reminder time, once a
 * day, unless the goal is met. The service worker writes the words (it reads
 * the streak the app left in Cache Storage). Payloadless push needs no
 * encryption, only a VAPID signature.
 *
 * Bindings: KV `REMINDERS`; secrets VAPID_PRIVATE_JWK (JSON JWK), var VAPID_PUBLIC (base64url raw).
 */
const ORIGINS = ['https://krystade.github.io', 'http://localhost:5173', 'http://localhost:5391'];
const SUBJECT = 'https://krystade.github.io/blackjack-trainer/';

function cors(req) {
  const o = req.headers.get('Origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  };
}
const json = (req, body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors(req) } });

const ID = /^[A-Za-z0-9-]{16,64}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function localNow(tz, now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** Whether a record is due a reminder now. */
export function due(rec, now = new Date()) {
  if (!rec?.enabled || !rec.sub?.endpoint) return false;
  let local;
  try { local = localNow(rec.tz, now); } catch { local = localNow('America/Los_Angeles', now); }
  if (local.time < rec.at) return false;
  if (rec.sent === local.day) return false;
  if (rec.day === local.day && rec.met) return false;
  return local.day;
}

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uStr = (s) => b64u(new TextEncoder().encode(s));

async function vapidAuth(env, endpoint) {
  const aud = new URL(endpoint).origin;
  const head = b64uStr(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64uStr(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT }));
  const key = await crypto.subtle.importKey('jwk', JSON.parse(env.VAPID_PRIVATE_JWK), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${env.VAPID_PUBLIC}`;
}

async function push(env, sub) {
  return fetch(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidAuth(env, sub.endpoint), TTL: '3600', Urgency: 'normal', 'Content-Length': '0' },
  });
}

async function sweep(env, now = new Date()) {
  let cursor;
  do {
    const page = await env.REMINDERS.list({ cursor });
    for (const k of page.keys) {
      const rec = await env.REMINDERS.get(k.name, 'json');
      const day = due(rec, now);
      if (!day) continue;
      const res = await push(env, rec.sub);
      if (res.status === 404 || res.status === 410) { await env.REMINDERS.delete(k.name); continue; }
      if (res.ok) await env.REMINDERS.put(k.name, JSON.stringify({ ...rec, sent: day }));
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/vapid') return json(req, { key: env.VAPID_PUBLIC });
    if (req.method !== 'POST') return json(req, { error: 'not found' }, 404);
    let b;
    try { b = await req.json(); } catch { return json(req, { error: 'bad json' }, 400); }
    if (!ID.test(b?.id ?? '')) return json(req, { error: 'bad id' }, 400);
    const prev = (await env.REMINDERS.get(b.id, 'json')) ?? {};
    if (url.pathname === '/reminder') {
      if (!b.enabled) { await env.REMINDERS.delete(b.id); return json(req, { ok: true }); }
      if (!TIME.test(b.at ?? '') || typeof b.tz !== 'string' || !b.sub?.endpoint?.startsWith('https://')) return json(req, { error: 'bad reminder' }, 400);
      try { localNow(b.tz); } catch { return json(req, { error: 'bad tz' }, 400); }
      await env.REMINDERS.put(b.id, JSON.stringify({ ...prev, enabled: true, at: b.at, tz: b.tz, sub: { endpoint: b.sub.endpoint } }));
      return json(req, { ok: true });
    }
    if (url.pathname === '/progress') {
      if (!prev.enabled) return json(req, { ok: true, known: false });
      if (!DAY.test(b.day ?? '')) return json(req, { error: 'bad day' }, 400);
      await env.REMINDERS.put(b.id, JSON.stringify({ ...prev, day: b.day, met: !!b.met }));
      return json(req, { ok: true, known: true });
    }
    if (url.pathname === '/test') {
      if (!prev.sub) return json(req, { error: 'unknown' }, 404);
      const r = await push(env, prev.sub);
      return json(req, { status: r.status });
    }
    return json(req, { error: 'not found' }, 404);
  },
  async scheduled(_ev, env, ctx) {
    ctx.waitUntil(sweep(env));
  },
};
