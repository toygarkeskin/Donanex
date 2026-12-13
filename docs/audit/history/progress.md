# İlerleme günlüğü (otonom çalışma)

> Tarihsel çalışma notu. Güncel dal akışı: özellik dalı → PR → `main` (bkz. [CONTRIBUTING.md](../../../CONTRIBUTING.md)).

Bağlam kaybolursa buradan devam edilir. Kurallar: dal akışı test → uat → main (aynı sha'ya hızlı ileri sarma); push öncesi tam test paketi
(`docker compose -p donanex-banner -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from tests`, sonra `down -v`);
commitlerde Claude katkı satırı yok; .env, bootstrap-admin dosyası ve admin parolasına dokunulmaz.

## Tamamlananlar (özet)
- Karar 80–90: banner geçmişi/yayın izni, görsel iyileştirme, satın alma önerisi/performans, satın alma siparişi (taslak→verildi→kabul),
  sadakat puanı (kazanma/harcama/iade), kargo takip bağlantısı, sipariş iskonto/KDV/satır KDV, çift onay eşiği, tedarikçiye e-posta, PDF.

- Karar 91–95: yeni ekranların tarayıcı denemesi, passkey mesajı, onay/e-posta/mobil görünüm, ek sayfalar ve rota denetimi.
- Karar 96: web ve mobil görsel yenileme, yönetim ve mağaza paneli.
- Karar 97: marka logoları kurulumla geliyor; mobilde marka şeridi.
- Karar 98: baştan sona denetim (giriş gerektiren sayfalar dahil), tablo taşması, abartılı mağaza ifadeleri, güncel ekran görüntüleri.
- Karar 99: arama önerileri; ana istek metninin madde madde karşılığı (ISTEK-KARSILIK.md).
- Karar 100: bildirim tercihleri (kargo, destek, soru/yorum; e-posta ve site içi).

## Sürüyor
- Yok.

## Kalan (planlı)
1. (tamamlandı) npm audit temiz (0 açık), gizli bilgi taraması temiz.
2. (tamamlandı) Sipariş uçları için mağazalar arası izolasyon testi (c7288b6).
3. (tamamlandı, karar 91) Yeni ekranlar tarayıcıda denendi, bulunan 6 hata düzeltildi.
4. (tamamlandı, karar 92) Sitede kayıtlı olmayan passkey için açık mesaj.
5. (tamamlandı, karar 93) Onay, e-posta ve mobil görünüm tarayıcıda denendi; 4 arayüz eksiği düzeltildi.

## Dış müdahale gerektiren (yapılamaz, kayıtlı)
- e-Fatura (entegratör hesabı), gerçek kargo API'si (firma sözleşmesi), katalog pilotu (hak sorunu olmayan kaynak), çoklu para birimi
  (kur kaynağı), çoklu dil (çeviri onayı), iyzico (park), canlı SMTP denemesi, üretim kontrol listesi (HTTPS, gizli anahtar döndürme, yedek).
