# İlerleme günlüğü (otonom çalışma)

Bağlam kaybolursa buradan devam edilir. Kurallar: dal akışı test → uat → main (aynı sha'ya hızlı ileri sarma); push öncesi tam test paketi
(`docker compose -p donanex-banner -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from tests`, sonra `down -v`);
commitlerde Claude katkı satırı yok; .env, bootstrap-admin dosyası ve admin parolasına dokunulmaz.

## Tamamlananlar (özet)
- Karar 80–90: banner geçmişi/yayın izni, görsel iyileştirme, satın alma önerisi/performans, satın alma siparişi (taslak→verildi→kabul),
  sadakat puanı (kazanma/harcama/iade), kargo takip bağlantısı, sipariş iskonto/KDV/satır KDV, çift onay eşiği, tedarikçiye e-posta, PDF.

## Sürüyor
- (tamamlandı) PDF: karar 90.

## Kalan (planlı)
1. Güvenlik/bağımlılık denetimi (`npm audit`, gizli bilgi taraması, yetki kontrolü gözden geçirme).
2. Yeni uçlar için yetki/izolasyon (başka mağaza) testlerinin gözden geçirilmesi.
3. Erişilebilirlik/kullanılabilirlik gözden geçirme (yeni ekranlar).

## Dış müdahale gerektiren (yapılamaz, kayıtlı)
- e-Fatura (entegratör hesabı), gerçek kargo API'si (firma sözleşmesi), katalog pilotu (hak sorunu olmayan kaynak), çoklu para birimi
  (kur kaynağı), çoklu dil (çeviri onayı), iyzico (park), canlı SMTP denemesi, üretim kontrol listesi (HTTPS, gizli anahtar döndürme, yedek).
