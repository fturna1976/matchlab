/* UCL MD6 – dakika bazlı maç motoru (8 Aralık 2026)
 * Model: oyuncu bazlı hücum/savunma endeksi -> takım xG hızı (piyasa+form λ'ya çapalı),
 * dakika dakika şut üretimi, şut başı xG dağılımı, bitiricilik & kaleci etkisi,
 * zaman profili, skor durumu (geride olan baskı, öndeki geri çekilme, kontra kalitesi),
 * kırmızı kart (oyuncu eksilir -> endeks düşer), penaltı, otomatik oyuncu değişikliği,
 * yorgunluk, şüpheli oyuncuların oynama olasılığı, uzatma dakikaları.
 */
(function (root) {
  'use strict';
  const WA = { DEF: 0.15, MID: 0.45, FWD: 1.0 };
  const WC = { DEF: 0.25, MID: 0.8, FWD: 0.45 };
  const WD = { DEF: 1.0, MID: 0.5, FWD: 0.12 };
  const SHOOT_W = { DEF: 0.27, MID: 0.6, FWD: 1.0 }; // 9 Ara: defans gol payı ~%10 (duran top/kafa), orta saha ~%25
  const EXP_A = 2.5, EXP_D = 2.5;
  const DEF_GS = 0.2;            // skor durumu etkisi: piyasa beraberlik oranlarına göre kalibre (ort. sapma ~0)
  const XGPS = 0.1174;           // ortalama şut başı xG (dağılımın ortalaması)
  const PROFILE = [0.88, 0.97, 1.02, 0.99, 1.03, 1.10]; // 15'lik dilimler (UCL gol zamanlaması)

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const pr = (p) => (p.pos === 'GK' ? 0 : p.a * WA[p.pos] + p.c * WC[p.pos] + p.d * WD[p.pos]);

  function attIdx(xi) {
    let s = 0;
    for (const p of xi) if (p.pos !== 'GK') s += (p.a * WA[p.pos] + p.c * WC[p.pos]) * (p.f || 1);
    return s;
  }
  function defIdx(xi) {
    let s = 0;
    for (const p of xi) {
      if (p.pos === 'GK') s += p.k * 2.5;
      else s += p.d * WD[p.pos] * (p.f || 1);
    }
    return s;
  }

  // Maç başı kadro kurulumu: şüpheliler p olasılıkla oynar, değilse aynı mevkiden en iyi yedek girer.
  function buildXI(team, rng, opts) {
    const forced = opts && opts.forceAnchor;
    const off = (opts && opts.off) || {};
    const sure = (opts && opts.sure) || {};
    const bench = team.bench.filter((b) => !off[b.n] && (forced || sure[b.n] || rng() < (b.p == null ? 1 : b.p)))
      .map((b) => ({ ...b, f: 1, on: false }));
    const xi = [];
    for (const p of team.xi) {
      const plays = !off[p.n] && (forced || sure[p.n] || rng() < (p.p == null ? 1 : p.p));
      if (plays) { xi.push({ ...p, f: 1, on: true, start: true }); continue; }
      let bi = -1, best = -1;
      bench.forEach((b, i) => {
        if (b.used) return;
        const same = b.pos === p.pos ? 1000 : (p.pos !== 'GK' && b.pos !== 'GK' ? 0 : -1e9);
        const v = same + pr(b);
        if (v > best) { best = v; bi = i; }
      });
      if (bi >= 0 && best > -1e8) { bench[bi].used = true; xi.push({ ...bench[bi], f: 1, on: true, start: true, rep: p.n }); }
      else xi.push({ n: 'Altyapı (' + p.pos + ')', pos: p.pos, a: 50, c: 50, d: 55, k: 65, f: 1, on: true, start: true });
    }
    return { xi, bench: bench.filter((b) => !b.used) };
  }

  function sampleXG(r) {
    const u = r();
    if (u < 0.62) return 0.02 + 0.05 * r();
    if (u < 0.90) return 0.08 + 0.14 * r();
    return 0.30 + 0.35 * r();
  }

  function pickShooter(xi, r) {
    let tot = 0;
    for (const p of xi) if (p.on && p.pos !== 'GK') tot += SHOOT_W[p.pos] * p.a * p.a;
    let x = r() * tot;
    for (const p of xi) {
      if (!p.on || p.pos === 'GK') continue;
      x -= SHOOT_W[p.pos] * p.a * p.a;
      if (x <= 0) return p;
    }
    return xi.find((p) => p.on && p.pos !== 'GK');
  }

  function gkOf(xi) { return xi.find((p) => p.on && p.pos === 'GK') || { k: 60, n: '?' }; }

  /**
   * Tek maç simülasyonu.
   * m: maç objesi (home/away: {name, lam, K, xi, bench})
   * opts: {r: rng, rec: olay kaydı, gs: skor durumu gücü (1=normal), redRate: kırmızı kart çarpanı,
   *        offH/offA: kadro dışı bırakılan oyuncular, forceAnchor}
   */
  function simMatch(m, opts) {
    const r = opts.r, rec = !!opts.rec, gs = opts.gs == null ? DEF_GS : opts.gs, rr = opts.redRate == null ? 1 : opts.redRate;
    const T = [m.home, m.away].map((tm, i) => {
      const b = buildXI(tm, r, { forceAnchor: opts.forceAnchor, off: i === 0 ? opts.offH : opts.offA, sure: i === 0 ? opts.sureH : opts.sureA });
      return { tm, xi: b.xi, bench: b.bench, g: 0, ght: 0, shots: 0, sot: 0, xg: 0, red: 0, subs: 0, A: 0, D: 0, subAt: [], scorers: [] };
    });
    // değişiklik zamanları
    for (const t of T) t.subAt = [58 + Math.floor(r() * 10), 68 + Math.floor(r() * 10), 78 + Math.floor(r() * 7)];
    const ev = rec ? [] : null;
    const refresh = () => { for (const t of T) { const on = t.xi.filter((p) => p.on); t.A = attIdx(on); t.D = defIdx(on); } };
    refresh();
    const base = T.map((t, i) => {
      const o = T[1 - i];
      return { A0: t.tm.A0, D0o: o.tm.D0 };
    });
    let firstGoal = null;
    const goalMins = [];

    const doSub = (t, i, min, mm, atm) => {
      if (!t.bench.length || t.subs >= 5) return;
      const diff = t.g - T[1 - i].g;
      // taktik: geride olan (65'+) orta saha/defans yerine forvet; 75'+ önde olan forvet yerine orta saha/defans;
      // diğer durumlarda mevkiye mevki, yorgun oyuncu taze oyuncuyla
      const tac = r() < Math.min(1, gs); // taktik değişiklik de skor durumu etkisine bağlı
      const mode = tac && diff < 0 && mm >= 65 ? 'chase' : tac && diff > 0 && mm >= 75 ? 'protect' : 'like';
      let best = null, bestV = -1e9;
      for (const p of t.xi) {
        if (!p.on || p.pos === 'GK') continue;
        t.bench.forEach((b, j) => {
          if (b.pos === 'GK') return;
          let ok, bonus = 0;
          if (mode === 'chase') { ok = b.pos === 'FWD' || b.pos === p.pos; bonus = b.pos === 'FWD' && p.pos !== 'FWD' ? 20 : 0; }
          else if (mode === 'protect') { ok = b.pos === p.pos || (p.pos === 'FWD' && b.pos !== 'FWD'); bonus = p.pos === 'FWD' && b.pos !== 'FWD' ? 20 : 0; }
          else ok = b.pos === p.pos;
          if (!ok) return;
          const v = pr(b) - pr(p) * p.f + bonus;
          if (v > bestV) { bestV = v; best = [p, j]; }
        });
      }
      if (!best || (mode === 'like' && bestV < -12)) return;
      const outP = best[0], bi = best[1];
      const inP = t.bench.splice(bi, 1)[0];
      inP.on = true; inP.f = 1; inP.sub = min;
      outP.on = false;
      t.xi.push(inP); t.subs++;
      if (rec) ev.push({ h: 2, tm: atm, m: min, s: i, t: 'sub', out: outP.n, in: inP.n });
    };

    let lastMin = 0;
    const sth = [];
    for (let half = 1; half <= 2; half++) {
      const st = half === 1 ? 1 + Math.floor(r() * 3.2) : 3 + Math.floor(r() * 5);
      sth.push(st);
      const start = half === 1 ? 1 : 46, end = (half === 1 ? 45 : 90) + st;
      for (let tm = start; tm <= end; tm++) {
        const mm = half === 1 ? Math.min(tm, 45) : Math.min(tm, 90);
        const label = half === 1 ? (tm > 45 ? '45+' + (tm - 45) : '' + tm) : (tm > 90 ? '90+' + (tm - 90) : '' + tm);
        // yorgunluk & değişiklik
        if (half === 2 && tm % 5 === 0 && tm > 55) {
          for (const t of T) for (const p of t.xi) if (p.on && p.pos !== 'GK') {
            const since = p.sub ? tm - p.sub : tm;
            p.f = p.sub ? 1 : Math.max(0.9, 1 - 0.0025 * Math.max(0, since - 60));
          }
          refresh();
        }
        if (half === 2) T.forEach((t, i) => { t.subAt.forEach((s, j) => { if (s === tm) { doSub(t, i, label, mm, tm); if (j === 1 && t.g < T[1 - i].g && r() < 0.6) doSub(t, i, label, mm, tm); refresh(); } }); });
        const prof = PROFILE[Math.min(5, Math.floor((mm - 1) / 15))];
        for (let i = 0; i < 2; i++) {
          const t = T[i], o = T[1 - i];
          const lam = t.tm.lam * Math.pow(t.A / base[i].A0, EXP_A) * Math.pow(base[i].D0o / o.D, EXP_D);
          let mult = prof;
          const diff = t.g - o.g;
          let qual = 1;
          const urg = t.tm.urg || 1; // motivasyon: kazanmak zorunda olan takım geride/beraberlikte son dakikalarda daha sert basar
          if (diff < 0) mult *= 1 + gs * urg * (0.07 * Math.min(-diff, 2) + (mm > 70 ? 0.08 : 0));
          else if (diff === 0 && urg > 1 && mm > 65) mult *= 1 + gs * (urg - 1) * 0.12;
          else if (diff > 0) { mult *= 1 - gs * (mm > 60 ? 0.12 : 0.06); qual = 1 + gs * 0.12; } // kontra: daha net pozisyon
          const pShot = t.tm.K * lam / (XGPS * 93) * mult;
          if (r() < pShot) {
            const sh = pickShooter(t.xi, r);
            let xg = Math.min(0.85, sampleXG(r) * qual);
            const gk = gkOf(o.xi);
            const pGoal = xg * (1 + (sh.a - 75) * 0.005) * (1 - (gk.k - 75) * 0.006);
            t.shots++; t.xg += xg;
            const isGoal = r() < pGoal;
            const onT = isGoal || r() < Math.min(0.95, 0.33 + xg * 1.1);
            if (onT) t.sot++;
            if (rec) ev.push({ h: half, tm, m: label, s: i, t: 'shot', xg, on: onT });
            if (isGoal) {
              t.g++; if (half === 1) t.ght++;
              t.scorers.push(sh.n); goalMins.push(mm);
              if (!firstGoal) firstGoal = { s: i, n: sh.n, m: mm };
              if (rec) ev.push({ h: half, tm, m: label, s: i, t: 'goal', n: sh.n, xg, sc: [T[0].g, T[1].g] });
            } else if (rec && xg >= 0.3) ev.push({ h: half, tm, m: label, s: i, t: 'miss', n: sh.n, xg, gk: gk.n });
          }
          // penaltı
          if (r() < 0.0019 * (lam / 1.5) * mult) {
            const on = t.xi.filter((p) => p.on && p.pos !== 'GK').sort((a, b) => b.a - a.a)[0];
            const gk = gkOf(o.xi);
            t.shots++; t.sot++; t.xg += 0.78;
            if (rec) ev.push({ h: half, tm, m: label, s: i, t: 'shot', xg: 0.78, on: true });
            if (r() < 0.78 * (1 - (gk.k - 75) * 0.004)) {
              t.g++; if (half === 1) t.ght++;
              t.scorers.push(on.n); goalMins.push(mm);
              if (!firstGoal) firstGoal = { s: i, n: on.n, m: mm };
              if (rec) ev.push({ h: half, tm, m: label, s: i, t: 'pen', n: on.n, sc: [T[0].g, T[1].g] });
            } else if (rec) ev.push({ h: half, tm, m: label, s: i, t: 'penmiss', n: on.n, gk: gk.n });
          }
          // kırmızı kart (UCL ort. ~0.13/maç)
          if (r() < 0.00055 * rr * (mm > 60 ? 1.3 : 1) * (t.g < o.g ? 1.15 : 1)) {
            const cand = t.xi.filter((p) => p.on && p.pos !== 'GK');
            const w = cand.map((p) => (p.pos === 'DEF' ? 1.4 : p.pos === 'MID' ? 1.2 : 0.7));
            let x = r() * w.reduce((a, b) => a + b, 0), k = 0;
            for (; k < cand.length - 1; k++) { x -= w[k]; if (x <= 0) break; }
            cand[k].on = false; t.red++;
            if (rec) ev.push({ h: half, tm, m: label, s: i, t: 'red', n: cand[k].n });
            refresh();
          }
        }
        lastMin = tm;
      }
      if (rec) ev.push({ h: half, tm: end + 0.5, m: half === 1 ? 'İY' : 'MS', t: 'whistle', sc: [T[0].g, T[1].g] });
    }
    return {
      hg: T[0].g, ag: T[1].g, hh: T[0].ght, ah: T[1].ght,
      st: T.map((t) => ({ shots: t.shots, sot: t.sot, xg: t.xg, red: t.red, scorers: t.scorers })),
      firstGoal, goalMins, ev, sth,
      xiH: T[0].xi.filter((p) => p.start).map((p) => p.n), xiA: T[1].xi.filter((p) => p.start).map((p) => p.n),
    };
  }

  function prepare(m) {
    for (const t of [m.home, m.away]) {
      const anchor = (t.anchorXI || t.xi);
      t.A0 = attIdx(anchor.map((p) => ({ ...p, f: 1 })));
      t.D0 = defIdx(anchor.map((p) => ({ ...p, f: 1 })));
      if (t.K == null) t.K = 1;
    }
  }

  // Çapa kadroyla ortalama gol = λ olacak şekilde K ölçekleri
  function calibrate(m, n, seed, gs) {
    prepare(m);
    const anch = (t) => ({ ...t, xi: t.anchorXI || t.xi });
    for (let it = 0; it < 3; it++) {
      const r = mulberry32(seed + it);
      const mm = { home: anch(m.home), away: anch(m.away) };
      let sh = 0, sa = 0;
      for (let i = 0; i < n; i++) { const o = simMatch(mm, { r, forceAnchor: true, gs: gs == null ? DEF_GS : gs }); sh += o.hg; sa += o.ag; }
      m.home.K *= m.home.lam / (sh / n);
      m.away.K *= m.away.lam / (sa / n);
    }
  }

  function batch(m, n, opts) {
    const r = mulberry32((opts && opts.seed) || 12345);
    const o = { r, gs: opts && opts.gs, redRate: opts && opts.redRate, offH: opts && opts.offH, offA: opts && opts.offA, sureH: opts && opts.sureH, sureA: opts && opts.sureA };
    const R = { n, ft: {}, ht: {}, htft: {}, w: [0, 0, 0], hw: [0, 0, 0], o15: 0, o25: 0, o35: 0, btts: 0, ht21: 0, ht12: 0,
      xg: [0, 0], shots: [0, 0], g: [0, 0], red: 0, first: {}, any: {}, timing: [0, 0, 0, 0, 0, 0], comeback: 0, noGoal: 0 };
    const res = (a, b) => (a > b ? 0 : a === b ? 1 : 2);
    for (let i = 0; i < n; i++) {
      const s = simMatch(m, o);
      const kf = s.hg + '-' + s.ag, kh = s.hh + '-' + s.ah;
      R.ft[kf] = (R.ft[kf] || 0) + 1; R.ht[kh] = (R.ht[kh] || 0) + 1;
      const a = res(s.hh, s.ah), b = res(s.hg, s.ag);
      const lab = ['1', 'X', '2'];
      const khf = lab[a] + '/' + lab[b]; R.htft[khf] = (R.htft[khf] || 0) + 1;
      R.w[b]++; R.hw[a]++;
      const tg = s.hg + s.ag;
      if (tg > 1.5) R.o15++; if (tg > 2.5) R.o25++; if (tg > 3.5) R.o35++;
      if (s.hg > 0 && s.ag > 0) R.btts++;
      if (s.hh === 2 && s.ah === 1) R.ht21++; if (s.hh === 1 && s.ah === 2) R.ht12++;
      R.xg[0] += s.st[0].xg; R.xg[1] += s.st[1].xg; R.shots[0] += s.st[0].shots; R.shots[1] += s.st[1].shots;
      R.g[0] += s.hg; R.g[1] += s.ag;
      if (s.st[0].red || s.st[1].red) R.red++;
      if (s.firstGoal) { const key = s.firstGoal.n + '|' + s.firstGoal.s; R.first[key] = (R.first[key] || 0) + 1; } else R.noGoal++;
      const seen = {};
      s.st.forEach((st, side) => st.scorers.forEach((nm) => { const key = nm + '|' + side; if (!seen[key]) { seen[key] = 1; R.any[key] = (R.any[key] || 0) + 1; } }));
      for (const gm of s.goalMins) R.timing[Math.min(5, Math.floor((gm - 1) / 15))]++;
      if ((a === 0 && b === 2) || (a === 2 && b === 0)) R.comeback++;
    }
    return R;
  }

  const api = { simMatch, batch, calibrate, prepare, mulberry32, DEF_GS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.UCLSim = api;
})(typeof window !== 'undefined' ? window : globalThis);
