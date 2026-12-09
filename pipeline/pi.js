// Pi-rating (Constantinou & Fenton): her maçtan sonra kendini güncelleyen takım gücü.
// Her takımın ayrı iç saha ve deplasman puanı vardır; beklenen gol farkı ile gerçekleşen arasındaki hata kadar düzeltilir.
const B = 10, CC = 3, LR = 0.045, GAMMA = 0.7; // LR: öğrenme hızı
const psi = (r) => Math.sign(r) * (Math.pow(B, Math.abs(r) / CC) - 1);
const psiInv = (e) => CC * Math.log10(1 + e);

function expectedGD(P, h, a) {
  const H = P.teams[h] || { h: 0, a: 0 }, A = P.teams[a] || { h: 0, a: 0 };
  return psi(H.h) - psi(A.a);
}
function update(P, h, a, hg, ag, prior = {}) {
  const T = P.teams;
  if (!T[h]) { const v = prior[h] || 0; T[h] = { h: v, a: v * 0.9, n: 0 }; }
  if (!T[a]) { const v = prior[a] || 0; T[a] = { h: v, a: v * 0.9, n: 0 }; }
  const gd = hg - ag, e = gd - expectedGD(P, h, a), w = Math.sign(e) * psiInv(Math.abs(e));
  const dh = w * LR, da = -w * LR;
  T[h].h += dh; T[h].a += dh * GAMMA; T[a].a += da; T[a].h += da * GAMMA;
  T[h].n++; T[a].n++;
  P.n = (P.n || 0) + 1; P.err = (P.err || 0) + Math.abs(e);
}
// beklenen gol farkı + toplam gol -> λ çifti (az maçlı takımda farkı küçült)
function lambdas(P, h, a, total) {
  const nh = (P.teams[h] || {}).n || 0, na = (P.teams[a] || {}).n || 0, conf = Math.min(1, Math.min(nh, na) / 8);
  const gd = Math.max(-2.5, Math.min(2.5, expectedGD(P, h, a) * conf));
  return [Math.max(0.2, (total + gd) / 2), Math.max(0.2, (total - gd) / 2)];
}
module.exports = { update, lambdas, expectedGD };
