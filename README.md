# MatchLab

Şampiyonlar Ligi ve Avrupa Ligi maçları için her gün otomatik güncellenen maç simülatörü.

- `site/` — uygulama (Netlify yalnızca bu klasör değişince yayınlar)
- `pipeline/` — veri hattı (GitHub Actions ile çalışır)
- `data` dalı — günlük veri, tahmin kayıtları ve başarı karnesi (yayın tetiklemez, site doğrudan okur)

Gizli anahtar: depo ayarlarında `APISPORTS_KEY` (API-Football).
