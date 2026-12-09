// Puan durumu: sıralama, canlı skorla yeniden hesap, bölgeler
(function (root) {
  function rank(t) { return t.slice().sort((x, y) => y.p - x.p || y.gd - x.gd || (y.gf || 0) - (x.gf || 0) || y.w - x.w || String(x.n).localeCompare(String(y.n), 'tr')); }
  function live(base, scores) {
    const t = base.map((x) => ({ ...x, live: null })), ix = Object.fromEntries(t.map((x, i) => [x.c, i]));
    for (const s of scores) for (const [c, f, g] of [[s.h, s.hg, s.ag], [s.a, s.ag, s.hg]]) {
      const x = t[ix[c]]; if (!x) continue;
      x.o++; x.gd += f - g; x.gf = (x.gf || 0) + f; x.live = { f, g, st: f > g ? 'W' : f === g ? 'D' : 'L' };
      if (f > g) { x.w++; x.p += 3; } else if (f === g) { x.d++; x.p += 1; } else x.l++;
    }
    return rank(t);
  }
  const zone = (r) => (r <= 8 ? 'top8' : r <= 24 ? 'po' : 'out');
  root.ML_TABLE = { rank, live, zone };
})(window);
