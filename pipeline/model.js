// Olasılık modeli: Dixon-Coles, oranlardan marj temizleme, piyasa ve Elo'dan λ, harman
const C = require('./config');

function pois(l, k) { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; }
function tau(x, y, lh, la, rho) {
  if (x === 0 && y === 0) return 1 - lh * la * rho;
  if (x === 0 && y === 1) return 1 + lh * rho;
  if (x === 1 && y === 0) return 1 + la * rho;
  if (x === 1 && y === 1) return 1 - rho;
  return 1;
}
function dc(lh, la, rho = C.RHO, max = 10) {
  const ph = [], pa = [];
  for (let k = 0; k <= max; k++) { ph.push(pois(lh, k)); pa.push(pois(la, k)); }
  let h = 0, d = 0, a = 0, o25 = 0, btts = 0, s = 0; const M = [];
  for (let x = 0; x <= max; x++) {
    M.push([]);
    for (let y = 0; y <= max; y++) {
      const p = ph[x] * pa[y] * tau(x, y, lh, la, rho);
      M[x].push(p); s += p;
      if (x > y) h += p; else if (x === y) d += p; else a += p;
      if (x + y > 2.5) o25 += p; if (x > 0 && y > 0) btts += p;
    }
  }
  return { w: [h / s, d / s, a / s], o25: o25 / s, btts: btts / s, M, s };
}

const median = (a) => { const b = a.slice().sort((x, y) => x - y); const n = b.length; return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : null; };
// Güç yöntemiyle marj temizleme (favori-sürpriz yanlılığına orantılı yöntemden daha dayanıklı)
function devigPower(odds) {
  const q = odds.map((o) => 1 / o);
  let lo = 0.5, hi = 2;
  for (let i = 0; i < 60; i++) { const k = (lo + hi) / 2, s = q.reduce((t, x) => t + Math.pow(x, k), 0); if (s > 1) lo = k; else hi = k; }
  const k = (lo + hi) / 2; return q.map((x) => Math.pow(x, k));
}

// API-Football odds yanıtından piyasa olasılıkları (bahisçiler arası medyan)
function marketFromOdds(entry) {
  const W = [[], [], []], O = [], HT = [[], [], []], books = [];
  for (const b of (entry && entry.bookmakers) || []) {
    books.push(b.name);
    for (const bet of b.bets || []) {
      const v = Object.fromEntries((bet.values || []).map((x) => [String(x.value), +x.odd]));
      if (bet.id === 1 || bet.name === 'Match Winner') {
        if (v.Home > 1 && v.Draw > 1 && v.Away > 1) devigPower([v.Home, v.Draw, v.Away]).forEach((p, i) => W[i].push(p));
      } else if (bet.id === 5 || bet.name === 'Goals Over/Under') {
        if (v['Over 2.5'] > 1 && v['Under 2.5'] > 1) O.push(devigPower([v['Over 2.5'], v['Under 2.5']])[0]);
      } else if (bet.id === 13 || bet.name === 'First Half Winner') {
        if (v.Home > 1 && v.Draw > 1 && v.Away > 1) devigPower([v.Home, v.Draw, v.Away]).forEach((p, i) => HT[i].push(p));
      }
    }
  }
  if (!W[0].length) return null;
  const w = W.map(median), s = w[0] + w[1] + w[2];
  const ht = HT[0].length ? HT.map(median) : null;
  return { w: w.map((x) => x / s), o25: O.length ? median(O) : null, ht: ht ? ht.map((x) => x / (ht[0] + ht[1] + ht[2])) : null, n: W[0].length, books: books.slice(0, 6) };
}

// (λh, λa) uydurma: hedef 1X2 (+ varsa Ü2.5), yoksa toplam gol önceli
function pOver(M, line) { let s = 0, t = 0; for (let x = 0; x < M.length; x++) for (let y = 0; y < M[x].length; y++) { t += M[x][y]; if (x + y > line) s += M[x][y]; } return s / t; }
function fitLambdas(target, totalPrior = 2.85) {
  let best = null;
  const err = (lh, la) => {
    const r = dc(lh, la, C.RHO, 8);
    let e = (r.w[0] - target.w[0]) ** 2 + (r.w[1] - target.w[1]) ** 2 + (r.w[2] - target.w[2]) ** 2;
    if (target.ou && target.ou.line != null) e += 0.6 * (pOver(r.M, target.ou.line) - target.ou.p) ** 2;
    else if (target.o25 != null) e += 0.6 * (r.o25 - target.o25) ** 2;
    else e += 0.002 * (lh + la - totalPrior) ** 2;
    return e;
  };
  for (let lh = 0.3; lh <= 4.2; lh += 0.1) for (let la = 0.2; la <= 4; la += 0.1) { const e = err(lh, la); if (!best || e < best.e) best = { lh, la, e }; }
  let step = 0.05;
  for (let it = 0; it < 40; it++) {
    let moved = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const lh = best.lh + dx * step, la = best.la + dy * step; if (lh < 0.1 || la < 0.1) continue;
      const e = err(lh, la); if (e < best.e) { best = { lh, la, e }; moved = true; }
    }
    if (!moved) step /= 2; if (step < 0.002) break;
  }
  return [best.lh, best.la];
}

// Elo -> beklenen skor (galibiyet + yarım beraberlik) -> λ
function eloLambdas(eloH, eloA, total = 2.85) {
  const dr = eloH - eloA + C.HFA_ELO, we = 1 / (1 + Math.pow(10, -dr / 400));
  let lo = -3, hi = 3;
  for (let i = 0; i < 50; i++) {
    const s = (lo + hi) / 2, lh = total / 2 + s / 2, la = total / 2 - s / 2;
    if (lh <= 0.05 || la <= 0.05) { if (s > 0) hi = s; else lo = s; continue; }
    const r = dc(lh, la, C.RHO, 8), e = r.w[0] + 0.5 * r.w[1];
    if (e < we) lo = s; else hi = s;
  }
  const s = (lo + hi) / 2;
  return { lam: [Math.max(0.15, total / 2 + s / 2), Math.max(0.15, total / 2 - s / 2)], we };
}

// Tek kaynaklı (ESPN/DraftKings) oranlardan piyasa olasılığı
function marketFromSimple(o) {
  if (!o || !(o.home > 1 && o.draw > 1 && o.away > 1)) return null;
  const w = devigPower([o.home, o.draw, o.away]);
  let ou = null;
  if (o.line != null && o.over > 1 && o.under > 1) ou = { line: o.line, p: devigPower([o.over, o.under])[0] };
  return { w, ou, o25: ou && ou.line === 2.5 ? ou.p : null, n: 1, books: [o.book || 'DraftKings'] };
}
// Form: bu sezonki turnuva puan durumundan atak/savunma (ampirik Bayes büzülmesi, k=4)
function formLambdas(H, A, avgGoals = 2.9, k = 4) {
  if (!H || !A || !H.o || !A.o) return null;
  const mu = avgGoals / 2, ga = (r) => r.gf - r.gd;
  const att = (r) => (r.gf + k * mu) / (r.o + k) / mu, def = (r) => (ga(r) + k * mu) / (r.o + k) / mu;
  return [Math.max(0.2, mu * att(H) * def(A) * 1.08), Math.max(0.2, mu * att(A) * def(H) * 0.93)];
}
function blend(parts) { // parts: [{lam:[h,a], w}]
  const P = parts.filter((p) => p && p.lam && p.w > 0), W = P.reduce((s, p) => s + p.w, 0);
  if (!W) return null;
  return [0, 1].map((i) => Math.exp(P.reduce((s, p) => s + (p.w / W) * Math.log(p.lam[i]), 0)));
}

// Değerlendirme ölçüleri
function rps(p, o) { // o: 0 ev,1 X,2 dep
  const c1 = p[0] - (o === 0 ? 1 : 0), c2 = p[0] + p[1] - (o <= 1 ? 1 : 0);
  return (c1 * c1 + c2 * c2) / 2;
}
const logloss = (p, o) => -Math.log(Math.max(1e-6, p[o]));
const brier = (p, o) => p.reduce((s, x, i) => s + (x - (i === o ? 1 : 0)) ** 2, 0);

module.exports = { formLambdas, pOver, marketFromSimple, dc, devigPower, marketFromOdds, fitLambdas, eloLambdas, blend, rps, logloss, brier, median };
