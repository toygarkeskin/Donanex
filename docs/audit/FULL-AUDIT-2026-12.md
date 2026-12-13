# Kapsamlı denetim — Aralık 2026

Yalnızca bu depo. Temel commit `d087f2e` (dal `claude/redis-siz-giris`). Yük ve sızma ölçümleri ayrıca
[LOAD-AND-SECURITY-CHECK.md](LOAD-AND-SECURITY-CHECK.md) içindedir.

## 1. Özet

- Sipariş, stok, ödeme ya da yetki yanlışlığı bulunmadı. Bulunan tek yeni hata: e-posta adresi günlüğe açık yazılıyordu (düzeltildi).
- "Zaman zaman yavaşlık" için doğrulanmış sebep: aynı anda çok istekte ürün listesinin veritabanı havuzunu tıkaması
  (düzeltildi). Açık kalan: yoğun aramada p95 3,4 sn. Gerçek sunucuda ölçüm yapılmadı.
- Takip kodu akışında hata yok; biçim, üretim ve sipariş numarası değiştirilmedi.
- Takip kodu sorununu anlatan `DONANEX(20261211-062431).txt` bu bilgisayarda bulunamadı. `DONANEX.txt` denetim
  isteminin kendisidir. Takip kodu kuralları istemdeki maddelerden alındı.

## 2. Test geçmişi

| Tarih | Olay |
|---|---|
| 2026-10-24 | İlk commit (`15ebe60`). Test yok. |
| 2026-11-05 | İlk testler (`e49c43e`): 6 backend test dosyası. |
| 2026-11-06 | Pazaryeri yeniden yazımında 3 eski birim testi silindi (`b0a3b55`). |
| 2026-11-07 | Testler TypeScript'e taşındı (`4532722`). |
| 2026-11-28 | İlk CI (`3ba2ff6`). |
| 2026-12-09 | 33 backend, 3 frontend test dosyası; lint ve Vitest CI'da. |
| 2026-12-14 | 42 backend, 60 frontend test dosyası. |

- GitHub Actions: 911 koşu, 902 başarılı, kayıtlı `failure` yok. Yeniden çalıştırılan koşular eski sonucun üzerine yazdığı
  için bu, hiç hata olmadığı anlamına gelmez.
- Saklanan test raporu ya da kapsama çıktısı yok (yalnız 2 `dockerbuild` artefaktı). Geçmiş kapsama eğilimi çıkarılamaz.
- 2026-11-28 öncesi testlerin çalıştığına dair CI kanıtı yok.
- `skip`/`only`/`todo` ile kapatılmış test ve CI'da hata yutan adım bulunmadı.

## 3. Güncel sonuçlar

| Kontrol | Sonuç |
|---|---|
| Frontend lint, derleme, rota denetimi | PASS |
| Frontend testleri (Vitest) | PASS, 1316/1316 |
| `npm audit` (iki paket) | PASS, 0 açık |
| Backend tip denetimi | PASS |
| Backend testleri, kapsama açık, Docker dışı | 426/427; tek hata `pg_dump` kurulu değil (ortam) |
| Kapsama (backend, test dosyaları dahil olabilir) | satır %97,0 · dal %85,1 · fonksiyon %94,8 |
| Frontend kapsaması | NOT RUN (kapsama eklentisi kurulu değil) |
| Cihaz/tarayıcı E2E, erişilebilirlik | NOT RUN |
| iyzico sandbox | BLOCKED (hesap yok); yalnız sahte sunucuyla test edildi |
| Docker test paketi (3 yeni yarış/erişim testiyle) | PASS, 429/430, 1 atlandı. Maskeleme düzeltmesinden önce derlendi; o düzeltmeyle birim ve mimari testler 239/239 |

Eklenen testler: son stok yarışı (10 alıcı, 3 ürün), tek haklı kupon yarışı, müşteriler arası sipariş erişimi,
e-posta günlüğü maskeleme.

## 4. Takip kodu

Üretim: 64 haneli onaltılık. Saklama: arama için özet (`tracking_code_hash`), sahibine gösterim için şifreli
(`tracking_code_enc`, migration 047). Arama `idx_orders_tracking` dizinini kullanır.
100.001 siparişte sorgu 0,045 ms; uç nokta p50 6,9 ms, p95 10,5 ms, p99 12,4 ms (300 istek, tek istemci).
Testler: şifreli saklama, üç ekranda aynı kod, boşluk/büyük harfle yapıştırma, eski (şifresiz) siparişin takibi.

## 5. Durum geçişleri (`domain/ordering/OrderStatus.ts`)

| Sipariş | Geçebileceği |
|---|---|
| pending_payment | paid, payment_failed, cancelled |
| paid | completed, cancelled |
| payment_failed, cancelled, completed | — |

| Satıcı paketi | Geçebileceği |
|---|---|
| pending | preparing, cancelled |
| preparing | shipped, cancelled |
| shipped | delivered |
| delivered | refunded |
| cancelled, refunded | — |

## 6. Altyapı kararları

| Bileşen | Kullanım | Karar |
|---|---|---|
| PostgreSQL | Tek doğru kaynak; stok, kupon satır kilidiyle; bekleyen giriş | Keep |
| Redis | Katalog/yetki önbelleği, hız sınırı; 256 MB, LRU, kalıcı değil | Keep, ayarla |
| RabbitMQ | Outbox → e-posta ve bildirim; onaylı yayın, kalıcı mesaj, ölü mektup, prefetch 10 | Keep |
| Worker | Outbox, iki tüketici, 6 bakım işi (5 dk, `SKIP LOCKED`) | Keep; ayırmak için yük kanıtı yok |
| Seq | API ve worker, toplu gönderim, 5 sn zaman aşımı, hata olursa konsola | Keep; `Environment` alanı ekle |

Akış: tarayıcı → nginx → API → PostgreSQL / Redis; sipariş + outbox aynı işlemde → worker → RabbitMQ → e-posta, bildirim.

## 7. Yerel Seq (yalnız okuma, son 1000 kayıt)

875 bilgi, 125 uyarı, hata yok. `Environment` alanı yok, ortamlar ayırt edilemiyor. Örnekte e-posta adresi, 64 haneli kod
ya da jeton görülmedi. Saklama süresi doğrulanmadı. Kayıtlarda bir saat içinde 56 açılış uyarısı var; o anki sebebi
kayıtlardan anlaşılmıyor, kapsayıcıların yeniden başlatma sayacı şu an 0.

## 8. Açık bulgular

| Kimlik | Önem | Bulgu | Güven | Öneri / doğrulama |
|---|---|---|---|---|
| F-01 | P2 | Yoğun farklı aramada p95 3,4 sn; `ILIKE` için dizin yok (`PgCatalogReadModel.ts:70`) | Yüksek (ölçüldü) | `pg_trgm` GIN dizini; aynı yük betiğiyle önce/sonra |
| F-02 | P2 | Her siparişte tüm `catalog:` önbelleği siliniyor (`PlaceOrder.ts`); yoğun satışta isabet düşer | Orta (koddan) | Önce isabet oranını ölç |
| F-03 | P2 | Ödeme çağrısı istek içinde 15 sn'ye kadar bekler; devre kesici yok (`IyzicoGateway.ts`) | Orta (koddan) | Yavaş sahte sağlayıcıyla yük testi |
| F-04 | P3 | Kuyruk mesajı yeniden teslim edilirse aynı e-posta iki kez gidebilir (`emailConsumer.ts`) | Orta (koddan) | Olay kimliğiyle gönderim kaydı |
| F-05 | P3 | Tekrar anahtarı yalnız Redis'te: Redis kapalıyken yeniden gönderim 409 alır. İkinci sipariş açılmaz | Orta (koddan, denenmedi) | Kaydı PostgreSQL'e taşımak; takip kodu açık saklanmamalı |
| F-06 | P3 | SMTP `socketTimeout` ayarlı değil; asılan sunucu tüketiciyi uzun bekletir | Orta (koddan) | Zaman aşımı ekle |
| F-07 | P3 | LRU baskısında ya da Redis kesintisinde iptal edilen oturum, jeton süresi dolana dek geçerli kalabilir | Orta (koddan) | Yol haritasında |

## 9. Yapılmayanlar

Gereksinim–kod–test izlenebilirlik matrisi ve tam yetki matrisi çıkarılmadı. Test envanteri suite düzeyindedir, test
başına tablo yoktur. Checkout aşama süreleri, kuyruk yaşı, kilit bekleme, önbellek isabeti ölçülmedi: uygulama bu
metrikleri toplamıyor. Bağımsız sızma testi, konteyner taraması, gizli anahtar taraması ve felaket kurtarma
provası yapılmadı.
