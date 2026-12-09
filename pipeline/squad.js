// Kadro ve oyuncu puanları: API kadrolarından motorun beklediği oyuncu listesi
const POS = { G: 'GK', D: 'DEF', M: 'MID', F: 'FWD' };
const STOP = /\b(fc|cf|ac|sc|ssc|as|afc|sk|fk|osc|cp|sv|bk|if|ca|cd|rc|kv|club|calcio|1907|1909|de|del|der|ud)\b/gi;
const KNOWN = { 'paris saint germain': 'PSG', 'borussia dortmund': 'BVB', 'inter': 'INT', 'internazionale': 'INT', 'juventus': 'JUV', 'atletico madrid': 'ATM',
  'liverpool': 'LIV', 'arsenal': 'ARS', 'chelsea': 'CHE', 'tottenham': 'TOT', 'fenerbahce': 'FB', 'galatasaray': 'GS', 'besiktas': 'BJK', 'barcelona': 'BAR',
  'real madrid': 'RMA', 'manchester city': 'MCI', 'manchester united': 'MUN', 'bayern munchen': 'BAY', 'bayern munich': 'BAY', 'ac milan': 'MIL', 'napoli': 'NAP',
  'rb leipzig': 'RBL', 'bayer leverkusen': 'B04', 'psv eindhoven': 'PSV', 'aston villa': 'AVL', 'newcastle': 'NEW', 'benfica': 'BEN', 'porto': 'POR', 'sporting cp': 'SCP' };
const plain = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ø/gi, 'o').replace(/ı/g, 'i');
function shortCode(name, used) {
  const p = plain(name).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  let c = KNOWN[p];
  if (!c) {
    const w = p.replace(STOP, ' ').trim().split(/\s+/).filter(Boolean);
    c = (w.length >= 2 ? w[0][0] + w[w.length - 1].slice(0, 2) : (w[0] || p).slice(0, 3)).toUpperCase();
  }
  let k = c, i = 2; while (used && used.has(k)) k = c.slice(0, 2) + i++;
  if (used) used.add(k); return k;
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Oyuncu istatistiklerini topla (fixtures?ids yanıtındaki players dizisinden)
function collectStats(fixtures) {
  const S = {};
  for (const f of fixtures) for (const tp of f.players || []) for (const pl of tp.players || []) {
    const st = (pl.statistics || [])[0] || {}, g = st.games || {};
    if (!g.minutes) continue;
    const id = pl.player.id, o = S[id] || (S[id] = { n: pl.player.name, min: 0, r: [], g: 0, a: 0, sh: 0, kp: 0, tk: 0, sv: 0, pos: g.position });
    o.min += g.minutes; const rt = parseFloat(g.rating); if (isFinite(rt) && rt > 0) o.r.push(rt);
    o.g += (st.goals && st.goals.total) || 0; o.a += (st.goals && st.goals.assists) || 0; o.sv += (st.goals && st.goals.saves) || 0;
    o.sh += (st.shots && st.shots.total) || 0; o.kp += (st.passes && st.passes.key) || 0;
    o.tk += ((st.tackles && st.tackles.total) || 0) + ((st.tackles && st.tackles.interceptions) || 0);
  }
  return S;
}

// Takım seviyesi: Elo'dan 55–90 arası taban puan
const baseFromElo = (elo) => clamp(Math.round(70 + ((elo || 1650) - 1700) / 18), 55, 90);

function player(pl, base, stats, scorers) {
  const pos = POS[pl.pos] || 'MID', st = stats[pl.id], tg = scorers[pl.id] || 0;
  let mod = 0;
  if (st && st.r.length) mod += clamp((st.r.reduce((a, b) => a + b, 0) / st.r.length - 6.9) * 5, -5, 7);
  if (st && st.min >= 60 && pos !== 'GK') {
    const p90 = 90 / st.min;
    if (pos !== 'DEF') mod += clamp(((st.g + 0.6 * st.a) * p90) * 4 + (st.sh * p90) * 0.4, 0, 5);
    else mod += clamp(st.tk * p90 * 0.5, 0, 3);
  }
  if (tg && pos !== 'GK') mod += Math.min(6, tg * 1.1);
  mod = Math.round(clamp(isFinite(mod) ? mod : 0, -6, 12));
  const n = pl.name || '?';
  if (pos === 'GK') return { n, id: pl.id, pos, a: 0, c: 0, d: 0, k: base + mod };
  if (pos === 'DEF') return { n, id: pl.id, pos, a: base - 28 + Math.round(mod / 3), c: base - 14 + Math.round(mod / 2), d: base + mod };
  if (pos === 'MID') return { n, id: pl.id, pos, a: base - 12 + Math.round(mod / 2), c: base + mod, d: base - 8 };
  return { n, id: pl.id, pos, a: base + mod, c: base - 8 + Math.round(mod / 2), d: base - 38 };
}
const generic = (base) => [['Yedek stoper', 'D'], ['Yedek orta saha', 'M'], ['Yedek kanat', 'F'], ['Yedek forvet', 'F'], ['Yedek bek', 'D'], ['Yedek kaleci', 'G']]
  .map(([n, p], i) => player({ id: -1 - i, name: n, pos: p }, base - 6, {}, {}));

/**
 * lineup: API lineup objesi ({startXI, substitutes, formation}) — muhtemel (önceki maç) ya da resmi
 * injuries: [{id, name, type, reason}]
 */
function buildTeam(info, lineup, base, stats, scorers, injuries, official) {
  const inj = {}; for (const x of injuries || []) inj[x.id] = x;
  const L = (arr) => (arr || []).map((x) => x.player).filter((p) => p && p.name);
  const startRaw = lineup ? L(lineup.startXI) : [], subsRaw = lineup ? L(lineup.substitutes) : [];
  const mk = (p) => player(p, base, stats, scorers);
  let xi = startRaw.map(mk), bench = subsRaw.map(mk).filter((b) => !(inj[b.id] && /missing/i.test(inj[b.id].type)));
  const out = [];
  if (!official) {
    // muhtemel 11: kesin eksikleri yedekle değiştir, şüphelilere %50 ver
    xi = xi.map((p) => {
      const j = inj[p.id]; if (!j) return p;
      if (/questionable|doubt/i.test(j.type)) return { ...p, p: 0.5, s: j.reason || 'şüpheli' };
      out.push(p.n);
      const bi = bench.findIndex((b) => b.pos === p.pos); const rep = bi >= 0 ? bench.splice(bi, 1)[0] : generic(base).find((g) => g.pos === p.pos);
      return { ...rep, rep: p.n };
    });
  }
  for (const j of injuries || []) if (/missing/i.test(j.type) && !out.includes(j.name) && !xi.some((p) => p.id === j.id)) out.push(j.name);
  if (xi.length < 11) { // kadro bilgisi yoksa genel 4-3-3
    const P = (n, p) => player({ id: -100 - xi.length, name: n, pos: p }, base, {}, {});
    xi = [P('Kaleci', 'G'), P('Sağ bek', 'D'), P('Stoper', 'D'), P('Stoper', 'D'), P('Sol bek', 'D'), P('Orta saha', 'M'), P('Orta saha', 'M'), P('Orta saha', 'M'), P('Kanat', 'F'), P('Forvet', 'F'), P('Kanat', 'F')];
  }
  bench = bench.concat(generic(base)).slice(0, 9);
  // sahada okunur kısa adlar: soyad (van Dijk, Da Cunha gibi ekler korunur), aynı soyad varsa baş harf
  const PART = /^(de|da|das|do|dos|di|del|della|van|von|der|den|le|la|el|al|ben|bin|mac|mc|st\.?)$/i;
  const sn = (full) => { const w = String(full).trim().split(/\s+/); if (w.length === 1) return w[0]; let i = w.length - 1; while (i > 0 && PART.test(w[i - 1])) i--; return w.slice(i).join(' '); };
  const all = xi.concat(bench), cnt = {};
  all.forEach((p) => { if (p.id > 0) { p.full = p.n; p.n = sn(p.n); cnt[p.n] = (cnt[p.n] || 0) + 1; } });
  all.forEach((p) => { if (p.id > 0 && cnt[p.n] > 1 && p.full) p.n = p.full.trim()[0] + '. ' + p.n; });
  return { id: info.id, code: String(info.id), name: info.name, logo: info.logo, xi, bench, out: out.slice(0, 8), formation: lineup && lineup.formation, base };
}

module.exports = { buildTeam, collectStats, shortCode, baseFromElo };
