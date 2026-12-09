// MatchLab günlük veri hattı
// Kullanım: node pipeline/build.js [auto|morning|lineups|results] [YYYY-MM-DD]
// Çıktılar data/ klasörüne (ayrı "data" dalı) yazılır; site bu dosyaları okur, yeniden yayınlama gerekmez.
const fs = require('fs'), path = require('path');
const C = require('./config'), API = require('./api'), M = require('./model'), ELO = require('./elo'), SQ = require('./squad');
const S = require('../site/engine.js');
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const P = (...a) => path.join(DATA, ...a);
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(P(f), 'utf8')); } catch (e) { return d; } };
const wr = (f, o) => { fs.mkdirSync(path.dirname(P(f)), { recursive: true }); fs.writeFileSync(P(f), JSON.stringify(o)); };
const log = (...a) => console.log(...a);

const NOW = process.env.NOW ? new Date(process.env.NOW) : new Date();
const ymd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: C.TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const hm = (d) => new Intl.DateTimeFormat('tr-TR', { timeZone: C.TZ, hour: '2-digit', minute: '2-digit' }).format(d);
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const LG = Object.fromEntries(C.LEAGUES.map((l) => [l.id, l]));
const FIN = new Set(['FT', 'AET', 'PEN']);
const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const topk = (o, n, k) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, k).map(([s, c]) => [s, +(c / n).toFixed(5)]);
const r4 = (x) => +x.toFixed(4);

function fxLite(f) {
  return { fid: f.fixture.id, league: LG[f.league.id].code, round: f.league.round, ts: f.fixture.timestamp, date: ymd(new Date(f.fixture.timestamp * 1000)),
    time: hm(new Date(f.fixture.timestamp * 1000)), status: f.fixture.status.short, elapsed: f.fixture.status.elapsed,
    home: { id: f.teams.home.id, name: f.teams.home.name, logo: f.teams.home.logo }, away: { id: f.teams.away.id, name: f.teams.away.name, logo: f.teams.away.logo },
    goals: [f.goals.home, f.goals.away], ht: f.score && f.score.halftime ? [f.score.halftime.home, f.score.halftime.away] : null };
}
const standRows = (resp) => {
  const st = resp && resp[0] && resp[0].league && resp[0].league.standings; if (!st) return [];
  return st.flat().map((r) => ({ c: String(r.team.id), n: r.team.name, o: r.all.played, w: r.all.win, d: r.all.draw, l: r.all.lose, gd: r.goalsDiff, gf: r.all.goals.for, p: r.points, rank: r.rank }));
};

// ---------- simülasyon + özet ----------
function runSims(m, seed) {
  S.calibrate(m, C.N_CAL, seed, S.DEF_GS);
  const R = S.batch(m, C.N_SIM, { seed: seed + 1 }), n = R.n, tg = R.g[0] + R.g[1];
  return { n, w: R.w.map((x) => r4(x / n)), hw: R.hw.map((x) => r4(x / n)), ft: topk(R.ft, n, 8), ht: topk(R.ht, n, 4), htft: topk(R.htft, n, 5),
    o15: r4(R.o15 / n), o25: r4(R.o25 / n), o35: r4(R.o35 / n), btts: r4(R.btts / n), ht21: r4(R.ht21 / n), ht12: r4(R.ht12 / n),
    xg: R.xg.map((x) => r4(x / n)), g: R.g.map((x) => r4(x / n)), shots: R.shots.map((x) => r4(x / n)), red: r4(R.red / n), comeback: r4(R.comeback / n),
    noGoal: r4(R.noGoal / n), first: topk(R.first, n, 5), any: topk(R.any, n, 6), timing: R.timing.map((x) => r4(x / Math.max(1, tg))), K: [m.home.K, m.away.K] };
}

// Gecenin bütün maçlarını birlikte oynat: her takım için G/B/M sonrası gece sonu sıra dağılımı
function importance(table, matches, N) {
  if (!table.length || !matches.length) return {};
  const r = S.mulberry32(99), base = table.map((t) => ({ ...t }));
  const rank = (T) => T.slice().sort((x, y) => y.p - x.p || y.gd - x.gd || y.gf - x.gf || y.w - x.w || x.n.localeCompare(y.n));
  const pre = Object.fromEntries(rank(base).map((t, i) => [t.c, i + 1]));
  const acc = {}; matches.forEach((m) => [m.home.code, m.away.code].forEach((c) => { acc[c] = { W: [], D: [], L: [] }; }));
  const ix = Object.fromEntries(base.map((t, i) => [t.c, i]));
  for (let i = 0; i < N; i++) {
    const T = base.map((t) => ({ ...t })), st = {};
    for (const m of matches) {
      const s = S.simMatch(m, { r });
      for (const [c, f, g] of [[m.home.code, s.hg, s.ag], [m.away.code, s.ag, s.hg]]) {
        const x = T[ix[c]]; if (!x) continue;
        x.gd += f - g; x.gf += f; if (f > g) { x.p += 3; x.w++; } else if (f === g) x.p += 1;
        st[c] = f > g ? 'W' : f === g ? 'D' : 'L';
      }
    }
    rank(T).forEach((t, k) => { if (st[t.c]) acc[t.c][st[t.c]].push(k + 1); });
  }
  const out = {};
  for (const [c, a] of Object.entries(acc)) {
    const o = { pre: pre[c] }; let tot = 0;
    for (const k of ['W', 'D', 'L']) {
      const v = a[k].sort((x, y) => x - y), n = v.length; tot += n;
      o[k] = n ? { n, p8: r4(v.filter((x) => x <= C.ZONES.top).length / n), p16: r4(v.filter((x) => x <= 16).length / n), p24: r4(v.filter((x) => x <= C.ZONES.po).length / n), med: v[n >> 1] } : null;
    }
    for (const k of ['W', 'D', 'L']) if (o[k]) o[k].prob = r4(o[k].n / tot);
    out[c] = o;
  }
  return out;
}

// ---------- tahmin kaydı ----------
function logPrediction(m, res, version) {
  const L = rd('log/predictions.json', []);
  const rec = { fid: m.fid, date: m.date, league: m.league, home: m.home.name, away: m.away.name, version, t: NOW.toISOString(),
    model: { w: res.w, hw: res.hw, o25: res.o25, btts: res.btts, ft: res.ft.slice(0, 5), ht21: res.ht21, ht12: res.ht12 },
    market: m.market ? { w: m.market.w.map(r4), o25: m.market.o25 && r4(m.market.o25) } : null,
    elo: m.eloP ? { w: m.eloP.map(r4) } : null, lam: { final: [m.home.lam, m.away.lam].map(r4), market: m.lamParts.market, elo: m.lamParts.elo } };
  wr('log/predictions.json', L.filter((x) => !(x.fid === m.fid && x.version === version)).concat([rec]));
}

// ---------- maç objesi ----------
function blendW() { const T = rd('tuning.json', null); return (T && T.blend) || C.DEFAULT_BLEND; }
function makeMatch(f, ctx, lineups, official) {
  const used = ctx.used, mk = (side) => {
    const info = f[side], eloRow = ELO.match(ctx.elo, info.name), base = SQ.baseFromElo(eloRow && eloRow.elo);
    const t = SQ.buildTeam(info, lineups[info.id], base, ctx.stats, ctx.scorers, ctx.inj[info.id], official);
    t.short = SQ.shortCode(info.name, used); t.elo = eloRow ? Math.round(eloRow.elo) : null; return t;
  };
  const home = mk('home'), away = mk('away');
  const m = { ...f, id: String(f.fid), home, away };
  const mk1 = ctx.odds[f.fid] ? M.marketFromOdds(ctx.odds[f.fid]) : null;
  const total = (mk1 && mk1.o25 != null) ? null : ctx.avgGoals;
  const lamMarket = mk1 ? M.fitLambdas(mk1, ctx.avgGoals) : null;
  const totForElo = lamMarket ? lamMarket[0] + lamMarket[1] : (total || ctx.avgGoals);
  const E = home.elo && away.elo ? M.eloLambdas(home.elo, away.elo, totForElo) : null;
  const bw = blendW();
  const lam = M.blend([lamMarket && { lam: lamMarket, w: bw.market }, E && { lam: E.lam, w: bw.elo }]) || [ctx.avgGoals * 0.55, ctx.avgGoals * 0.45];
  home.lam = r4(lam[0]); away.lam = r4(lam[1]);
  m.market = mk1; m.eloP = E ? M.dc(E.lam[0], E.lam[1]).w : null;
  m.lamParts = { market: lamMarket && lamMarket.map(r4), elo: E && E.lam.map(r4), blend: bw };
  m.lineup = official ? 'resmi' : (lineups[home.id] || lineups[away.id]) ? 'muhtemel' : 'genel';
  const parts = [];
  if (mk1) parts.push(`Piyasa (${mk1.n} bahisçi): ${(100 * mk1.w[0]).toFixed(0)}-${(100 * mk1.w[1]).toFixed(0)}-${(100 * mk1.w[2]).toFixed(0)}`);
  if (home.elo && away.elo) parts.push(`Elo ${home.elo}–${away.elo}`);
  if (home.out.length || away.out.length) parts.push(`Eksikler: ${[home.short + ': ' + (home.out.join(', ') || 'yok'), away.short + ': ' + (away.out.join(', ') || 'yok')].join(' · ')}`);
  m.note = parts.join('. ');
  return m;
}

// ---------- adımlar ----------
async function morning(date, prev) {
  log('== Sabah çalışması', date);
  const carry = Object.fromEntries(Object.entries((prev && prev.fixtures) || {}).filter(([, f]) => !f.scored));
  const state = { date, morning: date, fixtures: carry, ctx: {} };
  const window = [];
  for (const L of C.LEAGUES) {
    const r = await API.get('fixtures', { league: L.id, season: C.SEASON, from: addDays(date, -1), to: addDays(date, 7), timezone: C.TZ });
    window.push(...(r.response || []).map(fxLite));
  }
  window.sort((a, b) => a.ts - b.ts);
  const todays = window.filter((f) => f.date === date);
  const upcoming = window.filter((f) => f.date > date).slice(0, 40);
  const day = { date, updated: NOW.toISOString(), leagues: C.LEAGUES, tables: {}, matches: [], results: {}, importance: {}, upcoming, api: null };
  if (!todays.length) {
    log('Bugün maç yok.'); finish(day, state); return;
  }
  const elo = await ELO.load(date, P('cache/elo.json'));
  log('ClubElo kulüp sayısı:', elo.length);
  const ctx = { elo, used: new Set(), stats: {}, scorers: {}, inj: {}, odds: {}, avgGoals: 2.9 };
  const lineups = {};
  for (const L of C.LEAGUES) {
    const lf = todays.filter((f) => f.league === L.code); if (!lf.length) continue;
    // puan durumu
    const st = await API.get('standings', { league: L.id, season: C.SEASON });
    day.tables[L.code] = standRows(st.response);
    const T = day.tables[L.code], gp = T.reduce((s, t) => s + t.o, 0);
    if (gp > 20) ctx.avgGoals = Math.min(3.4, Math.max(2.4, (2 * T.reduce((s, t) => s + t.gf, 0)) / gp));
    // oranlar
    const odds = await API.all('odds', { league: L.id, season: C.SEASON, date });
    for (const o of odds) ctx.odds[o.fixture.id] = o;
    // sakat / cezalı
    const inj = await API.get('injuries', { league: L.id, season: C.SEASON, date });
    for (const x of inj.response || []) (ctx.inj[x.team.id] || (ctx.inj[x.team.id] = [])).push({ id: x.player.id, name: x.player.name, type: x.player.type || '', reason: x.player.reason || '' });
    // gol krallığı
    const ts = await API.get('players/topscorers', { league: L.id, season: C.SEASON });
    for (const x of ts.response || []) { const g = (x.statistics || [])[0]; ctx.scorers[x.player.id] = (g && g.goals && g.goals.total) || 0; }
    // muhtemel 11: her takımın bu turnuvadaki son maç kadrosu (+ oyuncu istatistikleri)
    const last = await API.get('fixtures', { league: L.id, season: C.SEASON, last: 40, timezone: C.TZ });
    const prevFor = {};
    for (const f of (last.response || []).sort((a, b) => b.fixture.timestamp - a.fixture.timestamp)) for (const s of ['home', 'away']) if (!prevFor[f.teams[s].id]) prevFor[f.teams[s].id] = f.fixture.id;
    const need = [...new Set(lf.flatMap((f) => [prevFor[f.home.id], prevFor[f.away.id]]).filter(Boolean))];
    for (const ids of chunk(need, 20)) {
      const r = await API.get('fixtures', { ids: ids.join('-') });
      Object.assign(ctx.stats, SQ.collectStats(r.response || []));
      for (const f of r.response || []) for (const lu of f.lineups || []) lineups[lu.team.id] = lu;
    }
  }
  // takım bazında son kadro, yalnız bugünkü takımlar için kullanılır
  for (const f of todays) {
    const m = makeMatch(f, ctx, lineups, false);
    log(`${f.time} ${m.home.name} – ${m.away.name} | λ ${m.home.lam}-${m.away.lam} | piyasa ${m.lamParts.market} | Elo ${m.lamParts.elo} | kadro ${m.lineup}`);
    m.home.anchorXI = m.home.xi.map((p) => ({ ...p })); m.away.anchorXI = m.away.xi.map((p) => ({ ...p }));
    day.matches.push(m);
    const res = runSims(m, 1000 + (m.fid % 1000));
    day.results[m.id] = res;
    logPrediction(m, res, 'sabah');
    state.fixtures[m.fid] = { ts: f.ts, lineup: false, scored: false, league: f.league };
  }
  for (const L of C.LEAGUES) {
    const ms = day.matches.filter((m) => m.league === L.code);
    if (ms.length && day.tables[L.code] && day.tables[L.code].length) day.importance[L.code] = importance(day.tables[L.code], ms, C.N_NIGHT);
  }
  state.ctx = { stats: ctx.stats, scorers: ctx.scorers, inj: ctx.inj, avgGoals: ctx.avgGoals };
  finish(day, state);
}

async function lineupsRun(date, state) {
  const day = rd(`days/${date}.json`, null); if (!day) return;
  const nowS = NOW.getTime() / 1000;
  const due = Object.entries(state.fixtures).filter(([, f]) => !f.lineup && f.ts - nowS < C.LINEUP_WINDOW_MIN * 60 && f.ts - nowS > -20 * 60).map(([id]) => +id);
  if (!due.length) { log('Kadro beklenen maç yok.'); return false; }
  log('== Resmi 11 kontrolü:', due.join(','));
  const elo = await ELO.load(date, P('cache/elo.json'));
  const ctx = { elo, used: new Set(day.matches.flatMap((m) => [m.home.short, m.away.short])), odds: {}, avgGoals: 2.9, ...state.ctx };
  let changed = false;
  for (const ids of chunk(due, 20)) {
    const r = await API.get('fixtures', { ids: ids.join('-'), timezone: C.TZ });
    for (const f of r.response || []) {
      const lus = f.lineups || [];
      if (lus.length < 2 || !lus.every((l) => (l.startXI || []).length === 11)) continue;
      const i = day.matches.findIndex((m) => m.fid === f.fixture.id); if (i < 0) continue;
      const old = day.matches[i], lineups = {}; for (const l of lus) lineups[l.team.id] = l;
      const m = makeMatch(fxLite(f), { ...ctx, used: new Set() }, lineups, true);
      // piyasa ve λ sabah değeri: kadro farkının etkisi oyuncu puanlarından gelir
      m.home.short = old.home.short; m.away.short = old.away.short;
      m.home.lam = old.home.lam; m.away.lam = old.away.lam; m.market = old.market; m.eloP = old.eloP; m.lamParts = old.lamParts; m.note = old.note;
      m.home.anchorXI = old.home.anchorXI || old.home.xi; m.away.anchorXI = old.away.anchorXI || old.away.xi;
      m.home.out = old.home.out; m.away.out = old.away.out;
      m.home.bench = m.home.bench.length ? m.home.bench : old.home.bench; m.away.bench = m.away.bench.length ? m.away.bench : old.away.bench;
      const res = runSims(m, 2000 + (m.fid % 1000));
      day.matches[i] = m; day.results[m.id] = res; logPrediction(m, res, 'resmi11');
      state.fixtures[f.fixture.id].lineup = true; changed = true;
      log(`Resmi 11: ${m.home.name}–${m.away.name} | 1/X/2 ${res.w.map((x) => (100 * x).toFixed(1)).join('/')}`);
    }
  }
  if (changed) {
    for (const L of C.LEAGUES) {
      const ms = day.matches.filter((m) => m.league === L.code && m.status === 'NS');
      if (ms.length && day.tables[L.code] && day.tables[L.code].length) day.importance[L.code] = importance(day.tables[L.code], day.matches.filter((m) => m.league === L.code), C.N_NIGHT);
    }
    day.updated = NOW.toISOString(); finish(day, state);
  }
  return changed;
}

async function resultsRun(state) {
  const nowS = NOW.getTime() / 1000;
  const due = Object.entries(state.fixtures).filter(([, f]) => !f.scored && nowS - f.ts > 110 * 60).map(([id]) => +id);
  if (!due.length) { log('Sonuç beklenen maç yok.'); return false; }
  log('== Sonuçlar:', due.join(','));
  const RES = rd('log/results.json', {});
  const days = new Set();
  for (const ids of chunk(due, 20)) {
    const r = await API.get('fixtures', { ids: ids.join('-'), timezone: C.TZ });
    for (const f of r.response || []) {
      const x = fxLite(f);
      if (!FIN.has(x.status) && !['PST', 'CANC', 'ABD', 'AWD', 'WO'].includes(x.status)) continue;
      const scorers = (f.events || []).filter((e) => e.type === 'Goal' && e.detail !== 'Missed Penalty').map((e) => ({ t: e.team.id, n: e.player && e.player.name, m: e.time.elapsed + (e.time.extra ? '+' + e.time.extra : ''), og: e.detail === 'Own Goal', pen: e.detail === 'Penalty' }));
      RES[x.fid] = { ft: x.goals, ht: x.ht, status: x.status, date: x.date, scorers };
      state.fixtures[x.fid].scored = true; days.add(x.date);
    }
  }
  wr('log/results.json', RES);
  for (const d of days) { // gün dosyasına gerçek sonucu yaz
    const day = rd(`days/${d}.json`, null); if (!day) continue;
    for (const m of day.matches) if (RES[m.fid]) { m.result = RES[m.fid]; m.status = RES[m.fid].status; }
    wr(`days/${d}.json`, day);
  }
  score(); tune();
  return true;
}

// ---------- başarı ölçümü ----------
function score() {
  const PR = rd('log/predictions.json', []), RES = rd('log/results.json', {});
  const last = {}; // maç başına son (başlama öncesi) sürüm
  for (const p of PR) { if (!last[p.fid] || p.t > last[p.fid].t) last[p.fid] = p; }
  const rows = [], agg = { model: [], market: [], elo: [] };
  for (const p of Object.values(last)) {
    const r = RES[p.fid]; if (!r || !FIN.has(r.status) || r.ft[0] == null) continue;
    const o = r.ft[0] > r.ft[1] ? 0 : r.ft[0] === r.ft[1] ? 1 : 2, tg = r.ft[0] + r.ft[1], sc = r.ft.join('-');
    const row = { fid: p.fid, date: p.date, league: p.league, match: `${p.home} – ${p.away}`, ft: sc, ht: r.ht && r.ht.join('-'), version: p.version, o };
    for (const k of ['model', 'market', 'elo']) {
      const w = p[k] && p[k].w; if (!w) continue;
      const fav = w.indexOf(Math.max(...w));
      const s = { rps: M.rps(w, o), ll: M.logloss(w, o), br: M.brier(w, o), hit: fav === o ? 1 : 0, p: w[o] };
      if (k === 'model') { s.exact = p.model.ft[0] && p.model.ft[0][0] === sc ? 1 : 0; s.top3 = p.model.ft.slice(0, 3).some((x) => x[0] === sc) ? 1 : 0; s.o25 = (p.model.o25 - (tg > 2.5 ? 1 : 0)) ** 2; s.o25hit = (p.model.o25 > 0.5) === (tg > 2.5) ? 1 : 0; s.htHit = r.ht && p.model.hw ? (p.model.hw.indexOf(Math.max(...p.model.hw)) === (r.ht[0] > r.ht[1] ? 0 : r.ht[0] === r.ht[1] ? 1 : 2) ? 1 : 0) : null; }
      row[k] = s; agg[k].push(s);
    }
    rows.push(row);
  }
  const mean = (a, k) => { const v = a.map((x) => x[k]).filter((x) => x != null); return v.length ? r4(v.reduce((s, x) => s + x, 0) / v.length) : null; };
  const summ = (a) => ({ n: a.length, rps: mean(a, 'rps'), ll: mean(a, 'll'), br: mean(a, 'br'), hit: mean(a, 'hit'), exact: mean(a, 'exact'), top3: mean(a, 'top3'), o25: mean(a, 'o25'), o25hit: mean(a, 'o25hit'), htHit: mean(a, 'htHit') });
  // kalibrasyon: model olasılık kovaları
  const bins = Array.from({ length: 10 }, () => ({ n: 0, p: 0, y: 0 }));
  for (const p of Object.values(last)) {
    const r = RES[p.fid]; if (!r || !FIN.has(r.status)) continue;
    const o = r.ft[0] > r.ft[1] ? 0 : r.ft[0] === r.ft[1] ? 1 : 2;
    p.model.w.forEach((x, i) => { const b = bins[Math.min(9, Math.floor(x * 10))]; b.n++; b.p += x; b.y += i === o ? 1 : 0; });
  }
  wr('perf.json', { updated: NOW.toISOString(), total: { model: summ(agg.model), market: summ(agg.market), elo: summ(agg.elo) },
    calib: bins.map((b) => (b.n ? { n: b.n, p: r4(b.p / b.n), y: r4(b.y / b.n) } : null)), rows: rows.sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 300) });
  log('Başarı:', JSON.stringify(summ(agg.model)), 'piyasa', JSON.stringify(summ(agg.market)));
}

// Harman ağırlığını geçmiş maçlara göre ayarla (en az 40 maç)
function tune() {
  const PR = rd('log/predictions.json', []), RES = rd('log/results.json', {});
  const last = {}; for (const p of PR) if (p.version === 'sabah' && p.lam && p.lam.market && p.lam.elo) last[p.fid] = p;
  const data = Object.values(last).map((p) => ({ p, r: RES[p.fid] })).filter((x) => x.r && FIN.has(x.r.status));
  if (data.length < 40) { log(`Ayar için ${data.length}/40 maç var.`); return; }
  let best = null;
  for (let w = 0; w <= 1.0001; w += 0.1) {
    let s = 0;
    for (const { p, r } of data) {
      const lam = M.blend([{ lam: p.lam.market, w }, { lam: p.lam.elo, w: 1 - w }]), q = M.dc(lam[0], lam[1]).w;
      s += M.rps(q, r.ft[0] > r.ft[1] ? 0 : r.ft[0] === r.ft[1] ? 1 : 2);
    }
    s /= data.length; if (!best || s < best.s) best = { w, s };
  }
  const blend = { market: r4(best.w), elo: r4(1 - best.w) };
  wr('tuning.json', { blend, n: data.length, rps: r4(best.s), updated: NOW.toISOString() });
  log('Yeni harman:', JSON.stringify(blend), 'RPS', best.s.toFixed(4));
}

// ---------- çıktı ----------
function finish(day, state) {
  day.api = { calls: API.stats.calls, remaining: API.stats.remaining, limit: API.stats.limit };
  wr(`days/${day.date}.json`, day);
  wr('state.json', state);
  const idx = rd('index.json', { days: [] });
  const slim = (m) => ({ fid: m.fid, league: m.league, time: m.time, status: m.status, home: m.home.short, away: m.away.short, result: m.result && m.result.ft });
  idx.days = [{ date: day.date, n: day.matches.length, matches: day.matches.map(slim) }].concat(idx.days.filter((d) => d.date !== day.date)).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 30);
  idx.updated = NOW.toISOString(); idx.today = ymd(NOW); idx.upcoming = day.upcoming || idx.upcoming || [];
  wr('index.json', idx);
  log(`Yazıldı: days/${day.date}.json · API istekleri ${API.stats.calls} · kalan kota ${API.stats.remaining}`);
}

(async () => {
  const mode = process.argv[2] || 'auto', date = process.argv[3] || ymd(NOW);
  const state = rd('state.json', {});
  try {
    if (mode === 'morning' || (mode === 'auto' && state.morning !== date)) { if (state.fixtures) { await resultsRun(state); wr('state.json', state); } await morning(date, state); }
    else if (mode === 'lineups') await lineupsRun(date, state);
    else if (mode === 'results') await resultsRun(state);
    else if (mode === 'score') { score(); tune(); }
    else { // auto: önce sonuçlar, sonra kadrolar
      await resultsRun(state);
      if (state.date === date) await lineupsRun(date, state);
      wr('state.json', state);
    }
  } catch (e) {
    console.error('HATA:', e.message); console.error(API.stats.log.join('\n'));
    const errs = rd('errors.json', []); errs.unshift({ t: NOW.toISOString(), mode, msg: e.message }); wr('errors.json', errs.slice(0, 30));
    process.exitCode = 1;
  }
  log(API.stats.log.join('\n'));
})();
