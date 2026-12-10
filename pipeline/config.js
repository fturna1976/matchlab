// MatchLab ayarları
const now = new Date();
// Motivasyon katmanı: gruptan çıkma şansının bu maça bağlılığı (stake) → küçük gol beklentisi farkı + geride kalınca daha sert baskı.
// Katsayı küçük başlar; tune() sonuçlara göre ayarlar (önsel değere büzülerek).
const MOT_K0 = 0.08, MOT_CAP = 0.06;
module.exports = { MOT_K0, MOT_CAP,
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
  // İç ligler: takım gücü öğrenmesi için (Avrupa maçları ligleri birbirine bağlar). Değer: lig seviyesi önseli (pi birimi)
  DOMESTIC: { 'eng.1': 0.6, 'esp.1': 0.55, 'ita.1': 0.5, 'ger.1': 0.5, 'fra.1': 0.4, 'por.1': 0.3, 'ned.1': 0.3, 'bel.1': 0.2, 'tur.1': 0.2,
    'sco.1': 0.1, 'aut.1': 0.1, 'gre.1': 0.1, 'sui.1': 0.05, 'den.1': 0.05, 'cze.1': 0.05, 'nor.1': 0, 'swe.1': 0, 'pol.1': 0, 'cro.1': 0, 'srb.1': -0.05,
    'ukr.1': 0, 'isr.1': -0.05, 'cyp.1': -0.1, 'hun.1': -0.1, 'rou.1': -0.1, 'svk.1': -0.15, 'bul.1': -0.15, 'aze.1': -0.2, 'slo.1': -0.15, 'kaz.1': -0.25 },
  ALERT_DELTA: 0.04, // 1X2'de 4 puanlık oynama "kayda değer" sayılır
  HFA_ELO: 55,                           // Avrupa maçlarında iç saha Elo avantajı
  ZONES: { top: 8, po: 24 },             // ilk 8 son 16, 9-24 play-off
};
