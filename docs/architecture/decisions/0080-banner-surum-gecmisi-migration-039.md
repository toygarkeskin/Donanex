# ADR-0080: Banner sürüm geçmişi (migration 039)

- **Karar:** `banners` tablosundaki her ekleme ve güncelleme (düzenleme, durum geçişi) `banner_revisions` tablosuna tetikleyiciyle
  anlık görüntü olarak yazılır; uygulama kodu unutsa bile kayıt düşer. Mevcut bannerlar migration'da başlangıç sürümü olarak eklenir.
- **Değiştirilemez:** geçmiş tablosunda UPDATE/DELETE reddedilir; yalnızca banner silinirken zincirleme silme geçer (banner silme
  yolu uygulamada yok).
- **Geri alma:** yönetim ekranı geçmişi listeler (`GET /api/admin/banners/:id/revisions`, `content:manage`); "Forma yükle" eski
  alanları forma koyar, kaydedince yeni sürüm olur. Sayfa ve ayar geçmişiyle aynı model.
- **Test:** `backend/tests/integration/api.test.ts` "banner sürüm geçmişi".
