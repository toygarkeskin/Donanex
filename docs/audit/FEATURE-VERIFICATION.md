# Özellik doğrulaması

Sınıflar: **VERIFIED** bu denetimde çalışan bir testle görüldü · **IMPLEMENTED** kodda var, bu denetimde
ayrıca sınanmadı ya da yalnızca sahte bağımlılıkla sınandı · **NEEDS IMPROVEMENT** · **BLOCKED** ·
**NOT IMPLEMENTED** · **NOT APPLICABLE**. Test sonuçları: [TEST-RESULTS.md](TEST-RESULTS.md). Uçtan uca testler
[`api.test.ts`](../../backend/tests/integration/api.test.ts) içindedir.

| Özellik | Durum | Kanıt / not |
|---|---|---|
| Vitrin, arama, filtre, varyant | VERIFIED | uçtan uca testler |
| Misafir sepeti ve siparişi, sepet taşıma | VERIFIED | uçtan uca testler |
| Fiyat ve toplamın sunucuda hesaplanması | VERIFIED | "istemciden gelen fiyat ve toplam yok sayılır" |
| Stok: eşzamanlı sipariş, çift tıklama, Idempotency-Key | VERIFIED | uçtan uca testler |
| Sipariş durumları, mağaza paketleri, kargo | VERIFIED | uçtan uca testler, `p0.test.ts` |
| İptal, iade, garanti | VERIFIED | D1 düzeltmesiyle birlikte |
| Kupon, komisyon, mutabakat, hakediş | VERIFIED | A6 sınırıyla |
| Sadakat puanı | VERIFIED | yalnızca benzetim modunda açık |
| Ödeme (benzetim) | VERIFIED | |
| iyzico ödeme formu, webhook, iade, pazaryeri | IMPLEMENTED | yalnızca sahte sunucu; sandbox ile denenmedi |
| Gerçek tahsilat | BLOCKED | sağlayıcı hesabı gerekli |
| OAuth 2.1 / PKCE, yenileme döndürme, iptal | VERIFIED | resmi uyumluluk testi yapılmadı |
| Doğrulama uygulaması (TOTP) | VERIFIED | kodlar testte üretildi; gerçek telefon uygulaması denenmedi |
| E-posta kodu, passkey, kurtarma kodları, QR eşleştirme | VERIFIED | passkey yazılım taklitçisiyle; gerçek cihaz denenmedi |
| Roller, izinler, mağazalar arası yalıtım | VERIFIED | uçtan uca testler |
| Panelden içerik yönetimi, SEO | VERIFIED | uçtan uca ve `seo.test.ts` |
| Dosya yükleme ve ek türü denetimi | VERIFIED | uçtan uca ve `media.test.ts` |
| Outbox, bildirim tekrar koruması | IMPLEMENTED | gerçek RabbitMQ ile yeniden bağlanma, yeniden deneme, ölü mektup ve kesinti testli (messaging.test.ts); e-posta tekilleştirmesi Redis ile (A9 kapandı) |
| E-posta gönderimi | IMPLEMENTED | gerçek SMTP denenmedi |
| Yedekleme ve geri yükleme | bkz. [TEST-RESULTS.md](TEST-RESULTS.md) | `backup.test.ts` |
| Üretim HTTPS katmanı (Caddy) | IMPLEMENTED | alan adı olmadan denenemez |
| Mobil API uyumu | VERIFIED (yalnız yol ve yöntem) | 76 mobil çağrının tamamı 229 arka uç rotasıyla eşleşti; gövde biçimleri ve cihaz denemesi yapılmadı |
| Erişilebilirlik | IMPLEMENTED | `bilesenErisilebilirlik.test.js`; ekran okuyucu ile elle deneme yapılmadı |
| Yük ve performans | NOT IMPLEMENTED | yük testi yok |
| Çok dil | NOT IMPLEMENTED | arayüz yalnızca Türkçe |
