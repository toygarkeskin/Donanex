# Ana istek metni: madde madde karşılık

8 Aralık 2026 denetimi. Yöntem: tablolar, uçlar ve kod içinde arandı; marka, banner, medya ve yorum hakkı ölçütlerinin ayrıca testleri var.
"Var" ifadesi her alt davranışın elle denendiği anlamına gelmez.

## İşletme modülleri

| Modül | Var | Yok |
|---|---|---|
| Destek talepleri | siparişe bağlı talep, ek dosya, öncelik ve durum, yanıtlar, bildirim | — |
| Kampanya | mağaza kuponu, alt tutar, tarih, toplam ve kişi başı sınır, kullanım kaydı | marka/kategori bazlı indirim |
| Depo ve lojistik | stok hareketleri, mal kabul | çoklu depo, depolar arası transfer, barkod, depo raporu |
| Finans ve hakediş | komisyon, mutabakat, iade ve kesinti kayıtları | — |
| Dolandırıcılık önleme | risk puanı, elle inceleme (karar hep insanda) | — |
| SEO | sitemap, robots.txt, canonical, schema.org, 404 | yönlendirme yönetimi, Google Merchant veri akışı |
| KVKK | veri dökümü, hesap silme, saklama süresi temizliği, denetim kaydı | hukuki metinlerin uzman onayı |
| Bildirim | e-posta, uygulama içi, sipariş ve güvenlik bildirimleri | kullanıcı bildirim tercihleri, kampanya bildirimi |
| Arama | ad, kategori, marka, mağaza, fiyat aralığı, sıralama, öneriler | boş sonuç analizi |
| Fatura ve vergi | satın alma siparişinde KDV | e-Fatura / e-Arşiv, muhasebe |
| Kargo | firma ve takip numarası, takip bağlantısı | kargo firması API'si, etiket, kargo webhook'u, iade kargo takibi |
| Sadakat | puan kazanma, kullanma, iade, hareket geçmişi | üyelik seviyeleri, ödüller |
| Arka plan görevleri | kuyruk, yeniden deneme, ölü mektup kuyruğu, zamanlanmış görevler | görev performans raporu |
| Ürün soru-cevap | soru, mağaza yanıtı, bildirim | yönetici moderasyonu |
| Bakım | bakım modu, bakım ekranı, ayar geçmişi, hazır olma denetimi | kesinti bildirimi |
| Tedarik | tedarikçi, alış fiyatı geçmişi, satın alma siparişi, mal kabul, performans, öneri | — |
| İade ve garanti | talep, onay/ret, garanti süresi, servis talebi, para iadesi | iade kargo takibi |
| CRM | sipariş ve destek geçmişi | müşteri segmenti, memnuniyet ölçümü, etkileşim raporu |
| Fiyat denetimi | fiyat geçmişi, anormal değişim işareti | kâr marjı |
| Analitik | satış, en çok satanlar, kategori, tükenme tahmini, tekrar eden müşteri | ziyaretçi/dönüşüm, sepet terk, görüntülenme |
| Çoklu dil ve para | saat dilimi, yerel fiyat biçimi | çoklu dil, çoklu para birimi |

## Üretim hazırlığı

| Madde | Durum |
|---|---|
| Yedekten geri yükleme testi | her CI koşusunda |
| Güvenlik denetimi | CodeQL, bağımlılık ve gizli bilgi taraması |
| Tarayıcıda uçtan uca otomatik test | yok (sunucu tarafında entegrasyon testleri var) |
| Yük testi | yok |
| Gerçek ödeme sandbox denemesi | yapılmadı (iyzico park edildi) |
| Üretim ortamı | [SECURITY.md](SECURITY.md) içindeki elle yapılacaklar bekliyor |

## "Yok" olanlar neden eklenmedi

- **Dış hesap ya da sözleşme ister:** e-Fatura, kargo API'si, gerçek ödeme, çoklu para birimi kuru.
- **Büyük veritabanı ya da ürün kararı ister** (istek metni önce onay istiyor): çoklu depo, çoklu dil, CRM, ziyaretçi analitiği,
  bildirim tercihleri.
