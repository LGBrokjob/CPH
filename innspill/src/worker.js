// The page is public. The meeting code grants posting only.
// Moderation requires a separate key and the Worker's own origin.
const slug = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const nonce = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bump = 'INSERT INTO revisions (meeting,revision) VALUES (?,1) ON CONFLICT(meeting) DO UPDATE SET revision=revision+1';
const pageSize = 100;
const bodyLimit = 12288;
const controls = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u;

async function matches(input, secret) {
  if (typeof input !== 'string' || input.length > 256) return false;
  const hash = value => crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  const [a, b] = await Promise.all([hash(input), hash(secret)]);
  return crypto.subtle.timingSafeEqual(a, b);
}

function validKeys(env) {
  const valid = (s, min) => typeof s === 'string' && s.length >= min &&
    s.length <= 256 && s === s.trim() && !/[\r\n]/.test(s);
  return valid(env.MEETING_CODE,12) && valid(env.ADMIN_CODE,20) &&
    env.MEETING_CODE !== env.ADMIN_CODE;
}

async function parse(request) {
  const reader = request.body?.getReader();
  if (!reader || Number(request.headers.get('content-length')) > bodyLimit) return null;
  const decoder = new TextDecoder('utf-8', {fatal:true});
  let size = 0, json = '';
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > bodyLimit) { await reader.cancel(); return null; }
      json += decoder.decode(value, {stream:true});
    }
    const value = JSON.parse(json + decoder.decode());
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

function field(input, max, multiline = false) {
  if (typeof input !== 'string') return '';
  const s = input.trim().replace(/\r\n?/g, '\n').normalize('NFC');
  if (s.length > max || controls.test(s) || (!multiline && /[\n\t]/.test(s))) return '';
  return s;
}

async function entries(db, meeting, after, admin) {
  const sql = 'SELECT seq AS id, topic, name, body, created' +
    (admin ? ', hidden' : '') + ' FROM contributions WHERE meeting=? AND seq>?' +
    (admin ? '' : ' AND hidden=0') + ' ORDER BY seq LIMIT ?';
  const {results} = await db.prepare(sql).bind(meeting, after, pageSize + 1).all();
  const list = results.slice(0, pageSize);
  return {list, next: results.length > pageSize ? list.at(-1).id : null};
}

async function run(request, env) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  const same = origin === url.origin;
  const external = origin === env.AGENDA_ORIGIN && origin !== 'null';
  const method = request.method;
  const route = url.pathname.match(/^\/api\/(meeting|admin)\/([a-z0-9_-]{1,64})$/i);
  const admin = route?.[1] === 'admin';
  const meeting = route?.[2];
  const headers = new Headers({
    'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff',
    'X-Robots-Tag':'noindex, nofollow', 'Vary':'Origin'
  });
  function reply(status, data) {
    return Response.json(data, {status, headers});
  }
  const fail = (status, error) => reply(status, {error});
  if (route && !admin && external) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type');
    headers.set('Access-Control-Max-Age', '3600');
  }
  if (origin && !same && !(route && !admin && external)) return fail(403,'origin');
  if (method === 'OPTIONS') return new Response(null, {status:204, headers});
  const ready = validKeys(env) && typeof env.MEETING_ID === 'string' && slug.test(env.MEETING_ID);
  if (method === 'GET' && url.pathname === '/api/status') {
    let database = false;
    try {
      await env.DB.prepare('SELECT seq FROM contributions LIMIT 1').first();
      await env.DB.prepare('SELECT revision FROM revisions LIMIT 1').first();
      database = true;
    } catch { /* No configuration details in public responses. */ }
    return reply(200, {meeting:env.MEETING_ID, ready, database});
  }
  const check = url.pathname === '/api/check';
  if (!check && (!route || !slug.test(meeting))) return fail(404,'route');
  const active = ready && meeting === env.MEETING_ID;
  const after = Number(url.searchParams.get('after') || 0);
  if (!Number.isSafeInteger(after) || after < 0) return fail(400,'page');

  if (method === 'GET' && route && !admin) {
    const revision = await env.DB.prepare('SELECT revision FROM revisions WHERE meeting=?')
      .bind(meeting).first('revision') ?? 0;
    if (!after && url.searchParams.get('since') === String(revision)) {
      return reply(200, {revision, active, unchanged:true});
    }
    return reply(200, {revision, active, ...await entries(env.DB, meeting, after, false)});
  }
  if (method !== 'POST') return fail(405,'method');
  if (!origin || ((admin || check) && !same)) return fail(403,'origin');
  if (!ready) return fail(503,'setup');
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) {
    return fail(415,'format');
  }
  const input = await parse(request);
  if (!input) return fail(400,'input');
  // The IP is used only for Cloudflare's per-location rate counters.
  const key = 'cph:' + (request.headers.get('CF-Connecting-IP') || 'unknown');
  const allowed = await env.GUARD.limit({key});
  if (!allowed.success) return fail(429,'slow');
  const moderate = admin || (check && input.role === 'admin');
  if (!(await matches(input.code, moderate ? env.ADMIN_CODE : env.MEETING_CODE))) {
    return fail(403,'code');
  }
  if (check) return reply(200, {ok:true});
  if (admin) {
    if (input.action === 'list') {
      return reply(200, await entries(env.DB, meeting, after, true));
    }
    if (input.action !== 'visibility' || !Number.isSafeInteger(input.id) ||
        input.id < 1 || typeof input.hidden !== 'boolean') return fail(400,'input');
    const [changed] = await env.DB.batch([
      env.DB.prepare('UPDATE contributions SET hidden=? WHERE meeting=? AND seq=?')
        .bind(Number(input.hidden), meeting, input.id),
      env.DB.prepare(bump).bind(meeting)
    ]);
    return changed.meta.changes ? reply(200,{ok:true}) : fail(404,'missing');
  }
  if (!active) return fail(409,'closed');
  const name = field(input.name, 60);
  const body = field(input.body, 1500, true);
  const topic = input.topic;
  if (!name || !body || typeof topic !== 'string' || !slug.test(topic) ||
      typeof input.nonce !== 'string' || !nonce.test(input.nonce)) return fail(400,'input');
  if ([name,body,topic].some(v => v.includes(env.MEETING_CODE) || v.includes(env.ADMIN_CODE))) {
    return fail(400,'input');
  }
  // A retry after an interrupted POST must not produce a second contribution.
  const [saved] = await env.DB.batch([
    env.DB.prepare('INSERT INTO contributions (meeting,nonce,topic,name,body,created) VALUES (?,?,?,?,?,?) ON CONFLICT(meeting,nonce) DO NOTHING')
      .bind(meeting, input.nonce, topic, name, body, Date.now()),
    env.DB.prepare(bump).bind(meeting)
  ]);
  return reply(saved.meta.changes ? 201 : 200,{ok:true});
}

export default {
  async fetch(request, env) {
    try { return await run(request,env); }
    catch {
      // Do not log request bodies, personal data, credentials or SQL diagnostics.
      return Response.json({error:'service'}, {status:503, headers:{'Cache-Control':'no-store'}});
    }
  }
};
