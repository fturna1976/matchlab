// API-Football v3 istemcisi: istek sayacı, kota koruması, sahte (mock) mod
const fs = require('fs'), path = require('path');
const BASE = 'https://v3.football.api-sports.io/';
const KEY = process.env.APISPORTS_KEY;
const MOCK = process.env.MOCK_DIR;
const stats = { calls: 0, remaining: null, limit: null, log: [] };
const keyOf = (ep, q) => ep.replace(/\//g, '-') + '_' + Object.entries(q).sort().map(([k, v]) => `${k}=${v}`).join('&').replace(/[^\w=&.-]/g, '_');

async function get(ep, q = {}, floor = 8) {
  if (MOCK) {
    if (q.ids) { stats.calls++; const lst = String(q.ids).split('-').map((i) => path.join(MOCK, `fx_${i}.json`)).filter((f) => fs.existsSync(f)).map((f) => JSON.parse(fs.readFileSync(f, 'utf8'))); return { response: lst, results: lst.length }; }
    const f = path.join(MOCK, keyOf(ep, q) + '.json');
    stats.calls++; stats.log.push(ep + ' ' + JSON.stringify(q) + (fs.existsSync(f) ? '' : ' (mock yok)'));
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { response: [], paging: { current: 1, total: 1 } };
  }
  if (!KEY) throw new Error('APISPORTS_KEY tanımlı değil');
  if (stats.remaining != null && stats.remaining <= floor) throw new Error(`Günlük kota sınırına gelindi (kalan ${stats.remaining})`);
  const url = BASE + ep + '?' + new URLSearchParams(q).toString();
  let res, j;
  for (let t = 0; t < 3; t++) {
    res = await fetch(url, { headers: { 'x-apisports-key': KEY } });
    stats.calls++;
    const rem = res.headers.get('x-ratelimit-requests-remaining'), lim = res.headers.get('x-ratelimit-requests-limit');
    if (rem != null) stats.remaining = +rem; if (lim != null) stats.limit = +lim;
    if (res.status === 429) { await new Promise((r) => setTimeout(r, 7000)); continue; }
    j = await res.json();
    break;
  }
  stats.log.push(`${ep} ${JSON.stringify(q)} → ${j && j.results} (kalan ${stats.remaining})`);
  if (j && j.errors && (Array.isArray(j.errors) ? j.errors.length : Object.keys(j.errors).length)) {
    const e = JSON.stringify(j.errors);
    if (/rateLimit/i.test(e)) { await new Promise((r) => setTimeout(r, 7000)); return get(ep, q, floor); }
    throw new Error(`API hatası ${ep}: ${e}`);
  }
  await new Promise((r) => setTimeout(r, 6500)); // ücretsiz plan: dakikada 10 istek
  return j;
}
async function all(ep, q = {}) { // sayfalı uç noktalar
  const first = await get(ep, q); let out = first.response || [];
  const tot = (first.paging && first.paging.total) || 1;
  for (let p = 2; p <= Math.min(tot, 4); p++) out = out.concat((await get(ep, { ...q, page: p })).response || []);
  return out;
}
module.exports = { get, all, stats, keyOf };
