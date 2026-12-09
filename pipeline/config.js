// MatchLab ayarları
const now = new Date();
module.exports = {
  LEAGUES: [
    { id: 2, code: 'UCL', slug: 'uefa.champions', name: 'Şampiyonlar Ligi', short: 'ŞL' },
    { id: 3, code: 'UEL', slug: 'uefa.europa', name: 'Avrupa Ligi', short: 'AL' },
  ],
  TZ: 'Europe/Istanbul',
  SEASON: now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1, // 2026/27 -> 2026
  N_SIM: +process.env.N_SIM || 50000,   // maç başına toplu simülasyon
  N_CAL: 6000,                           // kalibrasyon turu
  N_NIGHT: +process.env.N_NIGHT || 10000, // maç önemi için gece simülasyonu
  BUDGET_FLOOR: 8,                       // günlük kotada bu kadar istek kalınca dur
  LINEUP_WINDOW_MIN: 95,                 // başlama saatinden bu kadar dakika önce resmi 11'i dene
  RHO: -0.08,                            // Dixon-Coles düşük skor bağımlılığı
  DEFAULT_BLEND: { market: 0.6, form: 0.15, pi: 0.15, elo: 0.1 }, // tuning.json ile otomatik güncellenir
  PI_SLUGS: ['uefa.champions', 'uefa.europa', 'uefa.europa.conf', 'uefa.champions_qual', 'uefa.europa_qual', 'uefa.europa.conf_qual'],
  TUNE_MIN: 15, TUNE_PRIOR: 30,
  HFA_ELO: 55,                           // Avrupa maçlarında iç saha Elo avantajı
  ZONES: { top: 8, po: 24 },             // ilk 8 son 16, 9-24 play-off
};
