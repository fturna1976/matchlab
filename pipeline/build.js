// MatchLab günlük veri hattı
// Kullanım: node pipeline/build.js [auto|morning|lineups|results] [YYYY-MM-DD]
// Çıktılar data/ klasörüne (ayrı "data" dalı) yazılır; site bu dosyaları okur, yeniden yayınlama gerekmez.
const fs = require('fs'), path = require('path');
const C = require('./config'), API = require('./espn'), M = require('./model'), ELO = require('./elo'), SQ = require('./squad');
const S = require('../site/engine.js');
const PI = require('./pi');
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


// ---------- motivasyon katmanı ----------
// stake = (kazanırsa − kaybederse) gruptan çıkma değeri; değer = 0,6·ilk 8 + 0,4·ilk 24 olasılığı.
// need = (kazanırsa − berabere) değeri: beraberlik yetmiyorsa son dakikalarda daha sert baskı (urg).
function motivation(day) {
  const TU = rd('tuning.json', {}) || {}, k = TU.motK != null ? TU.motK : C.MOT_K0;
  const val = (o) => (o ? 0.6 * o.p8 + 0.4 * o.p24 : null);
  for (const m of day.matches) {
    const I = (day.importance || {})[m.league] || {}, ih = I[m.home.code], ia = I[m.away.code];
    if (!ih || !ia || !ih.W || !ih.L || !ia.W || !ia.L) continue;
    const st = (o) => Math.max(0, val(o.W) - val(o.L)), nd = (o) => Math.max(0, val(o.W) - (o.D ? val(o.D) : val(o.L)));
    const sh = st(ih), sa = st(ia), adj = Math.max(-C.MOT_CAP, Math.min(C.MOT_CAP, k * (sh - sa)));
    const uh = r4(1 + Math.min(1, 2 * nd(ih))), ua = r4(1 + Math.min(1, 2 * nd(ia)));
    m.motiv = { stake: [r4(sh), r4(sa)], need: [r4(nd(ih)), r4(nd(ia))], adj: r4(adj), k: r4(k), urg: [uh, ua] };
    m.home.urg = uh; m.away.urg = ua;
    if (Math.abs(adj) < 0.004 && uh < 1.05 && ua < 1.05) continue;
    m.lamParts.mot = [r4(1 + adj), r4(1 - adj)];
    m.home.lam = r4(m.home.lam * (1 + adj)); m.away.lam = r4(m.away.lam * (1 - adj));
    day.results[m.id] = runSims(m, 1000 + (m.fid % 1000));
    log(`Motivasyon ${m.home.name}–${m.away.name}: stake ${m.motiv.stake.join('/')} → λ ${adj >= 0 ? '+' : ''}${(100 * adj).toFixed(1)}% / ${adj >= 0 ? '−' : '+'}${Math.abs(100 * adj).toFixed(1)}% · baskı ${uh}/${ua}`);
  }
}
// ---------- tahmin kaydı ----------
function logPrediction(m, res, version) {
  const L = rd('log/predictions.json', []);
  const rec = { fid: m.fid, date: m.date, league: m.league, home: m.home.name, away: m.away.name, version, t: NOW.toISOString(),
    model: { w: res.w, hw: res.hw, o25: res.o25, btts: res.btts, ft: res.ft.slice(0, 5), ht21: res.ht21, ht12: res.ht12 },
    market: m.market ? { w: m.market.w.map(r4), o25: m.market.o25 && r4(m.market.o25), ou: m.market.ou } : null,
    elo: m.eloP ? { w: m.eloP.map(r4) } : null, mot: m.motiv || null, lam: { final: [m.home.lam, m.away.lam].map(r4), base: m.lamParts.base, market: m.lamParts.market, elo: m.lamParts.elo, form: m.lamParts.form, pi: m.lamParts.pi } };
  wr('log/predictions.json', L.filter((x) => !(x.fid === m.fid && x.version === version)).concat([rec]));
}

// ---------- maç objesi ----------
function blendW() { const T = rd('tuning.json', null); return (T && T.blend) || C.DEFAULT_BLEND; }
function makeMatch(f, ctx, lineups, official) {
  const used = ctx.used, mk = (side) => {
    const info = f[side], eloRow = ELO.match(ctx.elo, info.name); if (!eloRow && ctx.elo.length) API.stats.log.push('Elo eşleşmedi: ' + info.name); const base = SQ.baseFromElo(eloRow && eloRow.elo);
    const t = SQ.buildTeam(info, lineups[info.id], base, ctx.stats, ctx.scorers, ctx.inj[info.id], official);
    t.short = info.abbr && /^[A-Z0-9]{2,4}$/.test(info.abbr) && !used.has(info.abbr) ? (used.add(info.abbr), info.abbr) : SQ.shortCode(info.name, used); t.elo = eloRow ? Math.round(eloRow.elo) : null; return t;
  };
  const home = mk('home'), away = mk('away');
  const m = { ...f, id: String(f.fid), home, away };
  const mk1 = (ctx.mkt && ctx.mkt[f.fid]) || (ctx.odds && ctx.odds[f.fid] ? M.marketFromOdds(ctx.odds[f.fid]) : null);
  const total = (mk1 && (mk1.o25 != null || mk1.ou)) ? null : ctx.avgGoals;
  const lamMarket = mk1 ? M.fitLambdas(mk1, ctx.avgGoals) : null;
  const totForElo = lamMarket ? lamMarket[0] + lamMarket[1] : (total || ctx.avgGoals);
  const E = home.elo && away.elo ? M.eloLambdas(home.elo, away.elo, totForElo) : null;
  const bw = blendW();
  const tab = ctx.tab || {}, F = M.formLambdas(tab[String(home.id)], tab[String(away.id)], ctx.avgGoals);
  const piL = ctx.pi && ctx.pi.n > 30 ? PI.lambdas(ctx.pi, String(home.id), String(away.id), totForElo) : null;
  const base = M.blend([lamMarket && { lam: lamMarket, w: bw.market }, E && { lam: E.lam, w: bw.elo || 0 }, F && { lam: F, w: bw.form || 0 }, piL && { lam: piL, w: bw.pi || 0 }]) || [ctx.avgGoals * 0.55, ctx.avgGoals * 0.45];
  const TU = rd('tuning.json', {}), gm = TU.goalMult || 1, hm = TU.homeMult || 1;
  const lam = [base[0] * gm * Math.sqrt(hm), base[1] * gm / Math.sqrt(hm)];
  home.lam = r4(lam[0]); away.lam = r4(lam[1]);
  m.market = mk1; m.eloP = E ? M.dc(E.lam[0], E.lam[1]).w : null;
  m.lamParts = { market: lamMarket && lamMarket.map(r4), elo: E && E.lam.map(r4), form: F && F.map(r4), pi: piL && piL.map(r4), base: base.map(r4), mult: [gm, hm], blend: bw };
  m.lineup = official ? 'resmi' : (lineups[home.id] || lineups[away.id]) ? 'muhtemel' : 'genel';
  const parts = [];
  if (mk1) parts.push(`Piyasa (${mk1.books.join(', ')}): ${(100 * mk1.w[0]).toFixed(0)}-${(100 * mk1.w[1]).toFixed(0)}-${(100 * mk1.w[2]).toFixed(0)}`);
  if (home.elo && away.elo) parts.push(`Elo ${home.elo}–${away.elo}`);
  if (F) parts.push(`Sezon formu λ ${F[0].toFixed(2)}–${F[1].toFixed(2)}`);
  if (piL) parts.push(`Pi-rating λ ${piL[0].toFixed(2)}–${piL[1].toFixed(2)}`);
  if (home.out.length || away.out.length) parts.push(`Eksikler: ${[home.short + ': ' + (home.out.join(', ') || 'yok'), away.short + ': ' + (away.out.join(', ') || 'yok')].join(' · ')}`);
  m.note = parts.join('. ');
  return m;
}

// ---------- pi-rating öğrenmesi ----------
async function piSync(date) {
  let P = rd('pi.json', null);
  if (!P || P.v !== 3) P = { v: 3, teams: {}, seen: {}, last: null, n: 0, err: 0, leagues: {} };
  const start = P.last || `${C.SEASON}-07-01`, yest = addDays(date, -1);
  const range = (a, b) => { const o = []; for (let d = a; d <= b; d = addDays(d, 1)) o.push(d); return o; };
  const prior = {}, evs = [];
  const scan = async (slug, isDom) => {
    const cal = await API.calendar(slug); if (!cal.valid) return;
    let days = cal.filter((d) => d >= start && d <= yest);
    if (P.last) days = range(start, yest); // günlük artış: yalnızca son günler
    else if (!/_qual$/.test(slug) && days.length < 20) days = range(start, yest).filter((d) => !isDom || [0, 5, 6, 1].includes(new Date(d + 'T12:00:00Z').getUTCDay()));
    let k = 0;
    for (const d of days) for (const e of await API.results(slug, d)) {
      evs.push(e); k++;
      if (isDom) { if (prior[e.h] == null) prior[e.h] = C.DOMESTIC[slug]; if (prior[e.a] == null) prior[e.a] = C.DOMESTIC[slug]; }
    }
    P.leagues[slug] = (P.leagues[slug] || 0) + k;
  };
  for (const slug of Object.keys(C.DOMESTIC)) await scan(slug, true);
  for (const slug of C.PI_SLUGS) await scan(slug, false);
  evs.sort((a, b) => a.ts - b.ts);
  let k = 0;
  const before = {}; for (const [t, v] of Object.entries(P.teams)) before[t] = (v.h + v.a) / 2;
  for (const e of evs) { if (P.seen[e.id] || !isFinite(e.hg) || !isFinite(e.ag)) continue; PI.update(P, e.h, e.a, e.hg, e.ag, prior); P.seen[e.id] = 1; k++; }
  if (k && P.n > k) piLearn(P, before, k);
  P.last = yest; P.updated = NOW.toISOString();
  wr('pi.json', P);
  log(`Pi-rating: ${k} yeni maç öğrenildi, toplam ${P.n}, takım ${Object.keys(P.teams).length}`);
  API.stats.log.push(`Pi-rating: +${k} maç (toplam ${P.n}) · ligler ${Object.entries(P.leagues).filter(([, v]) => v).map(([l, v]) => l + ':' + v).join(' ')}`);
  return P;
}


// ---------- öğrenme günlüğü (uygulamadaki "Ne öğrendi?" ekranı) ----------
function learnPush(e) { const L = rd('log/learn.json', []); L.push(Object.assign({ t: NOW.toISOString() }, e)); wr('log/learn.json', L.slice(-200)); }
function teamNames() { // takım id → ad (son 30 günün gün dosyalarından)
  const N = {};
  for (let i = 0; i < 30; i++) { const d = rd(`days/${addDays(ymd(NOW), -i)}.json`, null); if (!d) continue; for (const m of d.matches || []) { N[m.home.id] = m.home.name; N[m.away.id] = m.away.name; } }
  return N;
}
function piLearn(P, before, k) {
  const N = teamNames(), mv = [];
  for (const [t, v] of Object.entries(P.teams)) if (N[t] && before[t] != null) { const d = (v.h + v.a) / 2 - before[t]; if (Math.abs(d) > 0.005) mv.push({ team: N[t], d: r4(d) }); }
  mv.sort((a, b) => b.d - a.d);
  learnPush({ kind: 'puan', k, total: P.n, up: mv.slice(0, 3), down: mv.slice(-3).reverse().filter((x) => x.d < 0) });
}
// İlk yarı skoru: ESPN skor tablosunda yoksa gol dakikalarından çıkar (45+x ilk yarı sayılır)
function htFromScorers(sc, hid, aid) {
  if (!sc || !sc.length) return [0, 0];
  const h = [0, 0];
  for (const g of sc) { const m = String(g.m || ''); const base = parseInt(m, 10); if (!isFinite(base)) return null; const first = base < 45 || (base === 45); if (!first) continue; if (String(g.t) === String(hid)) h[0]++; else if (String(g.t) === String(aid)) h[1]++; else return null; }
  return h;
}
function backfillHT(RES) {
  let k = 0;
  for (const [fid, r] of Object.entries(RES)) {
    if (r.ht || !r.ft || r.ft[0] == null) continue;
    const d = rd(`days/${r.date}.json`, null), m = d && (d.matches || []).find((x) => String(x.fid) === String(fid)); if (!m) continue;
    const ht = htFromScorers(r.scorers, m.home.id, m.away.id); if (!ht || ht[0] > r.ft[0] || ht[1] > r.ft[1]) continue;
    r.ht = ht; r.htSrc = 'gol dakikası'; m.result = r; wr(`days/${r.date}.json`, d); k++;
  }
  if (k) log(`İlk yarı skoru gol dakikalarından tamamlandı: ${k} maç`);
  return k;
}
// ---------- adımlar ----------
const LGC = Object.fromEntries(C.LEAGUES.map((l) => [l.code, l]));
function scorersFrom(fxs) {
  const S = {};
  for (const f of fxs) for (const side of f._leaders || []) for (const cat of side || []) {
    if (!/goal/i.test(cat.name || cat.displayName || '')) continue;
    for (const l of cat.leaders || []) { const id = +((l.athlete || {}).id); if (id) S[id] = Math.max(S[id] || 0, +l.value || 0); }
  }
  return S;
}
async function morning(date, prev) {
  log('== Sabah çalışması', date);
  const carry = Object.fromEntries(Object.entries((prev && prev.fixtures) || {}).filter(([, f]) => !f.scored));
  const state = { date, morning: date, fixtures: carry, ctx: {} };
  const window = [], past = [];
  for (const L of C.LEAGUES) {
    window.push(...await API.scoreboard(L, addDays(date, -1), addDays(date, 7), ymd, hm));
    past.push(...(await API.scoreboard(L, addDays(date, -30), addDays(date, -1), ymd, hm)).filter((f) => FIN.has(f.status)));
  }
  const strip = (f) => { const { _odds, _leaders, ...x } = f; return x; };
  window.sort((a, b) => a.ts - b.ts);
  const todays = window.filter((f) => f.date === date);
  const upcoming = window.filter((f) => f.date > date).slice(0, 40).map(strip);
  const day = { date, updated: NOW.toISOString(), leagues: C.LEAGUES, tables: {}, matches: [], results: {}, importance: {}, upcoming, api: null, source: 'ESPN + ClubElo' };
  if (!todays.length) { log('Bugün maç yok.'); finish(day, state); return; }
  const elo = await ELO.load(date, P('cache/elo.json'), API.stats.log);
  log('ClubElo kulüp sayısı:', elo.length);
  const pi = await piSync(date);
  const ctx = { elo, pi, used: new Set(), stats: {}, scorers: scorersFrom(past.concat(todays)), inj: {}, odds: {}, mkt: {}, avgGoals: 2.9 };
  const lineups = {};
  for (const L of C.LEAGUES) {
    const lf = todays.filter((f) => f.league === L.code); if (!lf.length) continue;
    day.tables[L.code] = await API.standings(L);
    const T = day.tables[L.code], gp = T.reduce((s, t) => s + t.o, 0);
    ctx.tab = Object.assign(ctx.tab || {}, Object.fromEntries(T.map((r) => [r.c, r])));
    if (gp > 20) ctx.avgGoals = Math.min(3.4, Math.max(2.4, (2 * T.reduce((s, t) => s + t.gf, 0)) / gp));
    // oranlar: scoreboard'da yoksa maç özetinden
    for (const f of lf) {
      let o = f._odds;
      if (!o) { const sm = await API.summary(L, f.fid); o = API.oddsFrom(null, sm); }
      if (o) ctx.mkt[f.fid] = M.marketFromSimple(o);
    }
    // muhtemel 11: her takımın bu turnuvadaki son iki maçı (kadro + oyuncu istatistiği)
    const pl = past.filter((f) => f.league === L.code).sort((a, b) => b.ts - a.ts);
    const need = new Set();
    for (const f of lf) for (const t of [f.home.id, f.away.id]) pl.filter((x) => x.home.id === t || x.away.id === t).slice(0, 2).forEach((x) => need.add(x.fid));
    const latest = {};
    for (const fid of need) {
      const ev = pl.find((x) => x.fid === fid), sm = await API.summary(L, fid), r = API.lineupsFrom(sm);
      API.mergeStats(ctx.stats, r.stats);
      for (const [tid, lu] of Object.entries(r.lineups)) if (!latest[tid] || latest[tid].ts < ev.ts) latest[tid] = { ts: ev.ts, lu };
    }
    for (const [tid, x] of Object.entries(latest)) if ((x.lu.startXI || []).length === 11) lineups[tid] = x.lu;
  }
  for (const f0 of todays) {
    const f = strip(f0);
    const m = makeMatch(f, ctx, lineups, false);
    log(`${f.time} ${m.home.name} – ${m.away.name} | λ ${m.home.lam}-${m.away.lam} | piyasa ${m.lamParts.market} | Elo ${m.lamParts.elo} | kadro ${m.lineup}`);
    m.home.anchorXI = m.home.xi.map((p) => ({ ...p })); m.away.anchorXI = m.away.xi.map((p) => ({ ...p }));
    day.matches.push(m);
    day.results[m.id] = runSims(m, 1000 + (m.fid % 1000));
    state.fixtures[m.fid] = { ts: f.ts, lineup: false, scored: false, league: f.league, date: f.date };
  }
  for (const L of C.LEAGUES) {
    const ms = day.matches.filter((m) => m.league === L.code);
    if (ms.length && day.tables[L.code] && day.tables[L.code].length) day.importance[L.code] = importance(day.tables[L.code], ms, C.N_NIGHT);
  }
  motivation(day);
  for (const m of day.matches) logPrediction(m, day.results[m.id], 'sabah');
  state.ctx = { stats: ctx.stats, scorers: ctx.scorers, inj: ctx.inj, avgGoals: ctx.avgGoals, tab: ctx.tab };
  finish(day, state);
}

async function lineupsRun(date, state) {
  const day = rd(`days/${date}.json`, null); if (!day) return false;
  const nowS = NOW.getTime() / 1000;
  const due = Object.entries(state.fixtures).filter(([, f]) => !f.lineup && f.ts - nowS < C.LINEUP_WINDOW_MIN * 60 && f.ts - nowS > -20 * 60).map(([id]) => +id);
  if (!due.length) { log('Kadro beklenen maç yok.'); return false; }
  log('== Resmi 11 kontrolü:', due.join(','));
  const elo = await ELO.load(date, P('cache/elo.json'), API.stats.log);
  const ctx = { elo, odds: {}, mkt: {}, avgGoals: 2.9, ...state.ctx, pi: rd('pi.json', null) };
  let changed = false;
  for (const fid of due) {
    const i = day.matches.findIndex((m) => m.fid === fid); if (i < 0) continue;
    const old = day.matches[i], L = LGC[old.league];
    const r = API.lineupsFrom(await API.summary(L, fid));
    const lh = r.lineups[old.home.code], la = r.lineups[old.away.code];
    if (!lh || !la || lh.startXI.length !== 11 || la.startXI.length !== 11) continue;
    const lineups = { [old.home.code]: lh, [old.away.code]: la };
    const f = { ...old, home: { id: old.home.id, name: old.home.name, logo: old.home.logo }, away: { id: old.away.id, name: old.away.name, logo: old.away.logo } };
    const m = makeMatch(f, { ...ctx, used: new Set() }, lineups, true);
    m.home.short = old.home.short; m.away.short = old.away.short;
    m.home.lam = old.home.lam; m.away.lam = old.away.lam; m.market = old.market; m.eloP = old.eloP; m.lamParts = old.lamParts; m.note = old.note;
    m.home.anchorXI = old.home.anchorXI || old.home.xi; m.away.anchorXI = old.away.anchorXI || old.away.xi;
    m.home.out = old.home.out; m.away.out = old.away.out;
    m.motiv = old.motiv; m.home.urg = old.home.urg; m.away.urg = old.away.urg;
    const res = runSims(m, 2000 + (m.fid % 1000));
    const prev = day.results[m.id];
    if (prev) {
      const dmax = Math.max(...res.w.map((x, j) => Math.abs(x - prev.w[j]))), fav = (w) => w.indexOf(Math.max(...w));
      const names = (xi) => new Set((xi || []).map((p) => p.n));
      const diff = (t) => { const A = names(t.anchorXI), O = names(t.xi); return { out: [...A].filter((n) => !O.has(n)), in: [...O].filter((n) => !A.has(n)) }; };
      const ch = { t: NOW.toISOString(), reason: 'Resmî 11 açıklandı', from: prev.w, to: res.w, ftFrom: prev.ft[0] && prev.ft[0][0], ftTo: res.ft[0] && res.ft[0][0],
        o25: [prev.o25, res.o25], lineup: { home: diff(m.home), away: diff(m.away) } };
      ch.big = dmax >= C.ALERT_DELTA || fav(prev.w) !== fav(res.w);
      ch.delta = r4(dmax);
      day.changes = day.changes || {}; day.changes[m.id] = ch;
    }
    day.matches[i] = m; day.results[m.id] = res; logPrediction(m, res, 'resmi11');
    state.fixtures[fid].lineup = true; changed = true;
    log(`Resmi 11: ${m.home.name}–${m.away.name} | 1/X/2 ${res.w.map((x) => (100 * x).toFixed(1)).join('/')}`);
  }
  if (changed) {
    for (const L of C.LEAGUES) {
      const ms = day.matches.filter((m) => m.league === L.code);
      if (ms.length && day.tables[L.code] && day.tables[L.code].length) day.importance[L.code] = importance(day.tables[L.code], ms, C.N_NIGHT);
    }
    day.updated = NOW.toISOString(); finish(day, state);
  }
  return changed;
}

async function resultsRun(state) {
  const nowS = NOW.getTime() / 1000;
  const due = Object.entries(state.fixtures || {}).filter(([, f]) => !f.scored && nowS - f.ts > 110 * 60);
  if (!due.length) { log('Sonuç beklenen maç yok.'); return false; }
  log('== Sonuçlar:', due.map(([id]) => id).join(','));
  const RES = rd('log/results.json', {}), days = new Set(), seen = {}, fresh = [];
  for (const [id, f] of due) {
    const L = LGC[f.league], d = f.date || ymd(new Date(f.ts * 1000)), key = L.code + d;
    if (!seen[key]) seen[key] = await API.scoreboard(L, addDays(d, -1), addDays(d, 1), ymd, hm);
    const x = seen[key].find((e) => e.fid === +id); if (!x) continue;
    if (!FIN.has(x.status) && !['PST', 'CANC'].includes(x.status)) continue;
    RES[x.fid] = { ft: x.goals, ht: x.ht || (FIN.has(x.status) ? htFromScorers(x.scorers, x.home.id, x.away.id) : null), status: x.status, date: x.date, scorers: x.scorers };
    if (!x.ht && RES[x.fid].ht) RES[x.fid].htSrc = 'gol dakikası';
    fresh.push(+x.fid);
    state.fixtures[id].scored = true; days.add(x.date);
  }
  wr('log/results.json', RES);
  for (const d of days) {
    const day = rd(`days/${d}.json`, null); if (!day) continue;
    for (const m of day.matches) if (RES[m.fid]) { m.result = RES[m.fid]; m.status = RES[m.fid].status; }
    wr(`days/${d}.json`, day);
  }
  const T0 = rd('tuning.json', null);
  tune(); const P = score();
  resultLearn(fresh, P, T0, rd('tuning.json', null));
  return true;
}
function resultLearn(fresh, P, T0, T1) {
  if (!fresh.length || !P) return;
  const rows = P.rows.filter((r) => fresh.includes(r.fid) && r.model);
  if (!rows.length) return;
  const avg = (k, f) => r4(rows.reduce((s, r) => s + (r[k] ? r[k][f] : 0), 0) / rows.length);
  const sur = rows.slice().sort((a, b) => a.model.p - b.model.p)[0];
  const e = { kind: 'sonuc', date: rows[0].date, n: rows.length, model: { rps: avg('model', 'rps'), hit: rows.filter((r) => r.model.hit).length }, market: { rps: avg('market', 'rps'), hit: rows.filter((r) => r.market && r.market.hit).length },
    surprise: { match: sur.match, ft: sur.ft, p: r4(sur.model.p) }, cum: { n: P.total.model.n, model: P.total.model.rps, market: P.total.market.rps } };
  if (!T1 || !T1.blend) e.tune = { wait: P.total.model.n, need: C.TUNE_MIN };
  else e.tune = { from: T0 && T0.blend ? { blend: T0.blend, goalMult: T0.goalMult, homeMult: T0.homeMult, motK: T0.motK != null ? T0.motK : C.MOT_K0 } : { blend: C.DEFAULT_BLEND, goalMult: 1, homeMult: 1, motK: C.MOT_K0 }, to: { blend: T1.blend, goalMult: T1.goalMult, homeMult: T1.homeMult, motK: T1.motK }, n: T1.n };
  learnPush(e);
}

// ---------- başarı ölçümü ----------
function score() {
  const PR = rd('log/predictions.json', []), RES = rd('log/results.json', {});
  if (backfillHT(RES)) wr('log/results.json', RES);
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
      if (k === 'model') { // her tahmin türü için: tuttu mu + modelin kendi beklentisi (verdiği olasılık)
        const bt = r.ft[0] > 0 && r.ft[1] > 0, ft = p.model.ft || [];
        Object.assign(s, { pFav: Math.max(...w), pExact: ft[0] ? ft[0][1] : null, pTop3: ft.slice(0, 3).reduce((a, x) => a + x[1], 0), pO25: Math.max(p.model.o25, 1 - p.model.o25),
          bttsHit: p.model.btts != null ? ((p.model.btts > 0.5) === bt ? 1 : 0) : null, pBtts: p.model.btts != null ? Math.max(p.model.btts, 1 - p.model.btts) : null, pHt: p.model.hw ? Math.max(...p.model.hw) : null });
        s.exact = p.model.ft[0] && p.model.ft[0][0] === sc ? 1 : 0; s.top3 = p.model.ft.slice(0, 3).some((x) => x[0] === sc) ? 1 : 0; s.o25 = (p.model.o25 - (tg > 2.5 ? 1 : 0)) ** 2; s.o25hit = (p.model.o25 > 0.5) === (tg > 2.5) ? 1 : 0; s.htHit = r.ht && p.model.hw ? (p.model.hw.indexOf(Math.max(...p.model.hw)) === (r.ht[0] > r.ht[1] ? 0 : r.ht[0] === r.ht[1] ? 1 : 2) ? 1 : 0) : null; }
      row[k] = s; agg[k].push(s);
    }
    rows.push(row);
  }
  const mean = (a, k) => { const v = a.map((x) => x[k]).filter((x) => x != null); return v.length ? r4(v.reduce((s, x) => s + x, 0) / v.length) : null; };
  const summ = (a) => ({ n: a.length, rps: mean(a, 'rps'), ll: mean(a, 'll'), br: mean(a, 'br'), hit: mean(a, 'hit'), exact: mean(a, 'exact'), top3: mean(a, 'top3'), o25: mean(a, 'o25'), o25hit: mean(a, 'o25hit'), htHit: mean(a, 'htHit'),
    bttsHit: mean(a, 'bttsHit'), exp: { hit: mean(a, 'pFav'), exact: mean(a, 'pExact'), top3: mean(a, 'pTop3'), o25hit: mean(a, 'pO25'), bttsHit: mean(a, 'pBtts'), htHit: mean(a, 'pHt') } });
  // kalibrasyon: model olasılık kovaları
  const bins = Array.from({ length: 10 }, () => ({ n: 0, p: 0, y: 0 }));
  for (const p of Object.values(last)) {
    const r = RES[p.fid]; if (!r || !FIN.has(r.status)) continue;
    const o = r.ft[0] > r.ft[1] ? 0 : r.ft[0] === r.ft[1] ? 1 : 2;
    p.model.w.forEach((x, i) => { const b = bins[Math.min(9, Math.floor(x * 10))]; b.n++; b.p += x; b.y += i === o ? 1 : 0; });
  }
  const TU = rd('tuning.json', null), PIX = rd('pi.json', null);
  const out = { learn: { motK: TU && TU.motK != null ? TU.motK : C.MOT_K0, tuning: TU && { blend: TU.blend, goalMult: TU.goalMult, homeMult: TU.homeMult, motK: TU.motK, n: TU.n, history: (TU.history || []).slice(-20) }, pi: PIX && { n: PIX.n, teams: Object.keys(PIX.teams).length, mae: PIX.n ? r4(PIX.err / PIX.n) : null }, need: C.TUNE_MIN, log: rd('log/learn.json', []).slice(-40) }, updated: NOW.toISOString(), total: { model: summ(agg.model), market: summ(agg.market), elo: summ(agg.elo) },
    calib: bins.map((b) => (b.n ? { n: b.n, p: r4(b.p / b.n), y: r4(b.y / b.n) } : null)), rows: rows.sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 1500) };
  wr('perf.json', out);
  log('Başarı:', JSON.stringify(summ(agg.model)), 'piyasa', JSON.stringify(summ(agg.market)));
  return out;
}

// Öğrenme: harman ağırlıkları + gol/iç saha kalibrasyonu (geçmiş sonuçlara göre, önsel değere büzülerek)
function tune() {
  const PR = rd('log/predictions.json', []), RES = rd('log/results.json', {});
  const last = {}; for (const p of PR) if (p.version === 'sabah' && p.lam && p.lam.market) last[p.fid] = p;
  const data = Object.values(last).map((p) => ({ p, r: RES[p.fid] })).filter((x) => x.r && FIN.has(x.r.status) && x.r.ft[0] != null);
  const T = rd('tuning.json', { history: [] }), n = data.length, D = C.DEFAULT_BLEND;
  if (n < C.TUNE_MIN) { log(`Öğrenme için ${n}/${C.TUNE_MIN} maç var.`); return; }
  const comps = ['market', 'form', 'pi', 'elo'].filter((k) => k === 'market' || data.filter((x) => x.p.lam[k]).length >= n * 0.6);
  const outc = (r) => (r.ft[0] > r.ft[1] ? 0 : r.ft[0] === r.ft[1] ? 1 : 2);
  const score = (w) => {
    let s = 0;
    for (const { p, r } of data) {
      const lam = M.blend(comps.map((k) => p.lam[k] && { lam: p.lam[k], w: w[k] || 0 })) || p.lam.market;
      s += M.rps(M.dc(lam[0], lam[1]).w, outc(r));
    }
    return s / n;
  };
  let best = null; const grid = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
  const rec = (i, left, w) => {
    if (i === comps.length - 1) { const ww = { ...w, [comps[i]]: +left.toFixed(2) }; const sc = score(ww); if (!best || sc < best.sc) best = { w: ww, sc }; return; }
    for (const g of grid) if (g <= left + 1e-9) rec(i + 1, left - g, { ...w, [comps[i]]: g });
  };
  rec(0, 1, {});
  const k = C.TUNE_PRIOR, sh = {}; let tot = 0;
  for (const c of comps) { sh[c] = (n * (best.w[c] || 0) + k * (D[c] || 0)) / (n + k); tot += sh[c]; }
  for (const c of comps) sh[c] = r4(sh[c] / tot);
  // gol düzeyi ve iç saha kalibrasyonu (çarpansız taban λ'ya göre)
  let ah = 0, aa = 0, eh = 0, ea = 0;
  for (const { p, r } of data) { const b = p.lam.base || p.lam.final; ah += r.ft[0]; aa += r.ft[1]; eh += b[0]; ea += b[1]; }
  const q = 20, rH = (ah + q * 1.55) / (eh + q * 1.55), rA = (aa + q * 1.3) / (ea + q * 1.3), cl = (x) => r4(Math.max(0.9, Math.min(1.12, x)));
  // motivasyon katsayısı: önem farkı olan maçlarda hangi k sonuçları en iyi açıklıyor? (önsel C.MOT_K0'a büzülür)
  let motK = T.motK != null ? T.motK : C.MOT_K0, motN = 0;
  const md = data.filter(({ p }) => p.mot && p.lam.final && Math.abs(p.mot.stake[0] - p.mot.stake[1]) > 0.02);
  if (md.length >= 8) {
    const sc = (kk) => md.reduce((a, { p, r }) => { const d = p.mot.stake[0] - p.mot.stake[1], adj0 = p.mot.adj || 0, adj = Math.max(-C.MOT_CAP, Math.min(C.MOT_CAP, kk * d));
      const l0 = [p.lam.final[0] / (1 + adj0), p.lam.final[1] / (1 - adj0)]; return a + M.rps(M.dc(l0[0] * (1 + adj), l0[1] * (1 - adj)).w, outc(r)); }, 0);
    let bk = 0, bs = Infinity; for (let kk = 0; kk <= 0.2001; kk += 0.02) { const v = sc(kk); if (v < bs) { bs = v; bk = kk; } }
    motN = md.length; motK = r4((motN * bk + 30 * C.MOT_K0) / (motN + 30));
  }
  const out = { blend: sh, goalMult: cl(Math.sqrt(rH * rA)), homeMult: cl(rH / rA), motK, motN, n, rps: r4(best.sc), rpsDefault: r4(score(D)), updated: NOW.toISOString(), history: (T.history || []).slice(-60) };
  out.history.push({ t: NOW.toISOString().slice(0, 10), n, blend: sh, goalMult: out.goalMult, homeMult: out.homeMult, motK, rps: out.rps });
  wr('tuning.json', out);
  log('Öğrenme güncellendi:', JSON.stringify({ blend: sh, goalMult: out.goalMult, homeMult: out.homeMult, n }));
}

// ---------- çıktı ----------
function finish(day, state) {
  day.api = { calls: API.stats.calls };
  wr(`days/${day.date}.json`, day);
  wr('state.json', state);
  const idx = rd('index.json', { days: [] });
  const slim = (m) => ({ fid: m.fid, league: m.league, time: m.time, status: m.status, home: m.home.short, away: m.away.short, result: m.result && m.result.ft });
  idx.days = [{ date: day.date, n: day.matches.length, matches: day.matches.map(slim) }].concat(idx.days.filter((d) => d.date !== day.date)).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 30);
  idx.updated = NOW.toISOString(); idx.today = ymd(NOW); idx.upcoming = day.upcoming || idx.upcoming || [];
  if (day.date === ymd(NOW)) idx.alerts = Object.entries(day.changes || {}).filter(([, c]) => c.big).map(([id, c]) => { const m = day.matches.find((x) => x.id === id) || {}; return { id, t: c.t, match: `${m.home && m.home.short} – ${m.away && m.away.short}`, from: c.from, to: c.to, ftFrom: c.ftFrom, ftTo: c.ftTo }; });
  wr('index.json', idx);
  log(`Yazıldı: days/${day.date}.json · veri isteği ${API.stats.calls}`);
}

(async () => {
  const mode = process.argv[2] || 'auto', date = process.argv[3] || ymd(NOW);
  const state = rd('state.json', {});
  try {
    const piOld = (rd('pi.json', {}) || {}).v !== 3; // öğrenme yapısı değiştiyse sabah adımını yeniden kur
    if (mode === 'morning' || (mode === 'auto' && (state.morning !== date || piOld))) { if (state.fixtures) { await resultsRun(state); wr('state.json', state); } await morning(date, state); }
    else if (mode === 'lineups') await lineupsRun(date, state);
    else if (mode === 'results') await resultsRun(state);
    else if (mode === 'mottest') { const d = rd(`days/${date}.json`, null); const before = Object.fromEntries(d.matches.map((m) => [m.id, d.results[m.id].w])); motivation(d); for (const m of d.matches) log(m.home.name, '-', m.away.name, JSON.stringify(m.motiv), (before[m.id] || []).join('/'), '→', d.results[m.id].w.join('/')); if (process.env.MOT_WRITE) wr(`days/${date}.json`, d); }
    else if (mode === 'score') { tune(); let P = score(); if (P && !rd('log/learn.json', []).length && P.rows.length) { const d0 = P.rows[0].date; resultLearn(P.rows.filter((r) => r.date === d0).map((r) => r.fid), P, null, rd('tuning.json', null)); P = score(); } }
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
  try { const lg = API.stats.log; wr('debug/last-run.json', { t: NOW.toISOString(), mode, calls: lg.length, log: lg.filter((l) => !/events=0$/.test(l)).slice(-150) }); } catch (e) {}
})();
