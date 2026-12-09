// ESPN açık veri kaynağı (anahtarsız, ücretsiz): fikstür, oran (DraftKings), kadro, oyuncu istatistiği, puan durumu, sonuç
const fs = require('fs'), path = require('path');
const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer/';
const STAND = 'https://site.api.espn.com/apis/v2/sports/soccer/';
const MOCK = process.env.ESPN_MOCK;
const stats = { calls: 0, log: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, once) {
  stats.calls++;
  if (MOCK) { const f = path.join(MOCK, url.replace(/[^\w]+/g, '_').slice(-180) + '.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}; }
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 MatchLab' } });
      if (r.ok) { const j = await r.json(); stats.log.push('OK ' + url.replace(/https:\/\/[^/]+/, '') + ' keys=' + Object.keys(j).join(',') + (j.events ? ' events=' + j.events.length : '')); await sleep(180); return j; }
      stats.log.push(r.status + ' ' + url);
      if (r.status === 400 || r.status === 404) return {};
    } catch (e) { stats.log.push('ERR ' + url + ' ' + e.message); }
    await sleep(1500);
  }
  return {};
}
const ymd8 = (s) => s.replace(/-/g, '');
const num = (x) => (x == null || x === '' ? null : +x);
const american = (ml) => { const v = num(ml); if (v == null || !isFinite(v) || v === 0) return null; return v > 0 ? 1 + v / 100 : 1 + 100 / Math.abs(v); };
const statOf = (arr, ...names) => { for (const n of names) { const s = (arr || []).find((x) => x.name === n || x.abbreviation === n || x.type === n); if (s) return num(s.value != null ? s.value : s.displayValue); } return null; };
function posGroup(ab) {
  const a = String(ab || '').toUpperCase();
  if (/^G/.test(a)) return 'G';
  if (/^(CD|CB|LB|RB|D|SW|LWB|RWB|WB)/.test(a)) return 'D';
  if (/^(F|CF|ST|LW|RW|SS|LF|RF)/.test(a)) return 'F';
  return 'M';
}

// Oran çıkarımı: scoreboard/summary içindeki farklı biçimleri tolere eder
function oddsFrom(comp, summary) {
  const cands = [];
  for (const o of (comp && comp.odds) || []) cands.push(o);
  for (const o of (summary && summary.pickcenter) || []) cands.push(o);
  for (const o of (summary && summary.odds) || []) cands.push(o);
  for (const o of cands) {
    if (!o || typeof o !== 'object') continue;
    const ml = (side) => {
      const a = o[side + 'TeamOdds'] || o[side] || {}; if (!a || typeof a !== 'object') return null;
      return american(a.moneyLine != null ? a.moneyLine : (a.close && a.close.odds) || (a.current && a.current.odds) || (a.open && a.open.odds));
    };
    const h = ml('home'), a = ml('away');
    const dObj = o.drawOdds || o.draw || {}; if (!dObj || typeof dObj !== 'object') continue;
    const d = american(dObj.moneyLine != null ? dObj.moneyLine : (dObj.close && dObj.close.odds) || (dObj.current && dObj.current.odds));
    if (!(h && a && d)) continue;
    const line = num(o.overUnder != null ? o.overUnder : tot.over && tot.over.close && String(tot.over.close.line || '').replace(/[ou]/i, ''));
    const tot = (o.total && typeof o.total === 'object') ? o.total : {};
    const over = american(o.overOdds != null ? o.overOdds : tot.over && tot.over.close && tot.over.close.odds);
    const under = american(o.underOdds != null ? o.underOdds : tot.under && tot.under.close && tot.under.close.odds);
    return { home: h, draw: d, away: a, line: line && isFinite(line) ? line : null, over, under, book: (o.provider && o.provider.name) || 'DraftKings' };
  }
  return null;
}

function fxFrom(ev, L, tzYmd, tzHm) {
  const c = (ev.competitions || [])[0] || {};
  const H = (c.competitors || []).find((x) => x.homeAway === 'home') || {}, A = (c.competitors || []).find((x) => x.homeAway === 'away') || {};
  const st = (c.status || ev.status || {}).type || {};
  const ts = Math.floor(Date.parse(ev.date) / 1000);
  const ls = (x) => (x.linescores || []).map((l) => num(l.value));
  const hs = ls(H), as = ls(A);
  const status = st.completed ? (/PEN|SHOOTOUT/i.test(st.name || '') ? 'PEN' : /EXTRA|AET/i.test(st.name || '') ? 'AET' : 'FT') : st.state === 'in' ? 'LIVE' : /POSTPONED/i.test(st.name || '') ? 'PST' : /CANCEL/i.test(st.name || '') ? 'CANC' : 'NS';
  const team = (x) => ({ id: String((x.team || {}).id), name: (x.team || {}).displayName || (x.team || {}).name, logo: (x.team || {}).logo || ((x.team || {}).logos || [{}])[0].href, abbr: (x.team || {}).abbreviation });
  const scorers = (c.details || []).filter((d) => d.scoringPlay || /goal/i.test((d.type && d.type.text) || '')).map((d) => ({ t: String((d.team || {}).id), n: ((d.athletesInvolved || [])[0] || {}).displayName, m: (d.clock && d.clock.displayValue || '').replace("'", ''), og: !!d.ownGoal, pen: !!d.penaltyKick }));
  return { fid: +ev.id, league: L.code, round: (c.notes && c.notes[0] && c.notes[0].headline) || (ev.season && ev.season.slug) || '', ts, date: tzYmd(new Date(ts * 1000)), time: tzHm(new Date(ts * 1000)),
    status, elapsed: null, home: team(H), away: team(A), goals: status === 'NS' ? [null, null] : [num(H.score), num(A.score)],
    ht: hs.length >= 1 && as.length >= 1 && status !== 'NS' ? [hs[0], as[0]] : null, scorers, _odds: oddsFrom(c), _leaders: [H, A].map((x) => x.leaders || []) };
}

const addD = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
async function scoreboard(L, from, to, tzYmd, tzHm) {
  { // ESPN futbolda tarih aralığı kabul etmiyor: gün gün
    var evs = []; const seen = new Set();
    for (let d = from; d <= to; d = addD(d, 1)) {
      const k = await get(`${BASE}${L.slug}/scoreboard?dates=${ymd8(d)}`, true);
      for (const e of k.events || []) if (!seen.has(e.id)) { seen.add(e.id); evs.push(e); }
    }
  }
  return evs.map((ev) => fxFrom(ev, L, tzYmd, tzHm));
}
async function standings(L) {
  const j = await get(`${STAND}${L.slug}/standings`);
  const groups = (j.children || []).length ? j.children : [j];
  const rows = [];
  for (const g of groups) for (const e of ((g.standings || {}).entries || [])) {
    const s = e.stats || [];
    rows.push({ c: String(e.team.id), n: e.team.displayName || e.team.name, o: statOf(s, 'gamesPlayed', 'GP') || 0, w: statOf(s, 'wins', 'W') || 0, d: statOf(s, 'ties', 'D') || 0,
      l: statOf(s, 'losses', 'L') || 0, gd: statOf(s, 'pointDifferential', 'GD') || 0, gf: statOf(s, 'pointsFor', 'F') || 0, p: statOf(s, 'points', 'P') || 0, rank: statOf(s, 'rank', 'R') });
  }
  return rows;
}
async function summary(L, id) { return get(`${BASE}${L.slug}/summary?event=${id}`); }

// summary -> { teamId: lineup(API-Football biçiminde) } + oyuncu istatistikleri
function lineupsFrom(sum) {
  const out = {}, st = {};
  for (const r of sum.rosters || []) {
    const tid = String((r.team || {}).id), roster = r.roster || [];
    if (!roster.length) continue;
    const P = (x) => ({ player: { id: +(x.athlete || {}).id || 0, name: (x.athlete || {}).displayName || (x.athlete || {}).shortName, pos: posGroup((x.position || {}).abbreviation), grid: x.formationPlace } });
    const start = roster.filter((x) => x.starter).map(P), subs = roster.filter((x) => !x.starter).map(P);
    out[tid] = { team: { id: tid }, formation: r.formation, startXI: start, substitutes: subs };
    for (const x of roster) {
      const a = x.athlete || {}; if (!a.id) continue;
      const played = x.starter || x.subbedIn; if (!played) continue;
      const s = x.stats || [], g = statOf(s, 'totalGoals', 'G') || 0, as = statOf(s, 'goalAssists', 'A') || 0, sh = statOf(s, 'totalShots', 'SH') || 0, sv = statOf(s, 'saves', 'SV') || 0;
      st[+a.id] = { n: a.displayName, min: x.starter ? (x.subbedOut ? 70 : 90) : 25, r: [], g, a: as, sh, kp: 0, tk: 0, sv, pos: posGroup((x.position || {}).abbreviation) };
    }
  }
  return { lineups: out, stats: st };
}
function mergeStats(A, B) { for (const [k, v] of Object.entries(B)) { const o = A[k]; if (!o) A[k] = { ...v }; else { o.min += v.min; o.g += v.g; o.a += v.a; o.sh += v.sh; o.sv += v.sv; } } return A; }

// Lig takvimi: maç olan günler (scoreboard yanıtındaki calendar alanı)
async function calendar(slug) {
  const j = await get(`${BASE}${slug}/scoreboard`, true);
  const lg = (j.leagues || [])[0] || {}, out = new Set();
  const add = (x) => { const d = typeof x === 'string' ? x : x && (x.startDate || x.value || x.date); if (d && /^\d{4}-\d{2}-\d{2}/.test(d)) out.add(d.slice(0, 10)); };
  for (const c of lg.calendar || []) { if (c && c.entries) c.entries.forEach((e) => add(e.startDate)); else add(c); }
  const r = [...out].sort(); r.valid = !!(j.leagues && j.leagues.length); return r;
}
async function results(slug, date) {
  const j = await get(`${BASE}${slug}/scoreboard?dates=${ymd8(date)}`, true);
  const out = [];
  for (const ev of j.events || []) {
    const c = (ev.competitions || [])[0] || {}, st = ((c.status || ev.status || {}).type) || {};
    if (!st.completed) continue;
    const H = (c.competitors || []).find((x) => x.homeAway === 'home'), A = (c.competitors || []).find((x) => x.homeAway === 'away');
    if (!H || !A) continue;
    out.push({ id: ev.id, ts: Date.parse(ev.date), h: String(H.team.id), a: String(A.team.id), hg: +H.score, ag: +A.score, neutral: !!c.neutralSite });
  }
  return out;
}
module.exports = { calendar, results, stats, scoreboard, standings, summary, lineupsFrom, mergeStats, oddsFrom, american };
