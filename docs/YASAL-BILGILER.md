# Yasal metin için gerekli bilgiler

**Karar (2026-12-06): Donanex demo olarak kalır.** Bu yüzden aşağıdaki bilgiler şimdilik GEREKMEZ; yasal sayfalar kırmızı "DEMO — geçerli bir hukuk metni değildir" uyarısıyla, iletişim bilgileri "(örnek)" etiketiyle yayınlanır. Liste, ileride gerçek satışa çıkılırsa kullanılmak üzere durur.

Gizlilik, KVKK aydınlatma, kullanım şartları, çerez ve mesafeli satış metinleri gerçek bir işletmenin bilgisini
ister. Bu bilgiler **uydurulmadı**. Bugün sitede bu metinler "örnek metin" uyarısıyla duruyor ve
`frontend/src/content/bilgiSayfalari.js` içindeki `ILETISIM` değerleri **örnek/demo** (telefon `0850 000 00 00`,
adres "Örnek Mah. ...", e-posta `destek@donanex.test`). Yayından önce aşağıdakiler verilmeli; sonra metinler
(tercihen panelden, `docs/ICERIK.md`) gerçek bilgiyle yayınlanmalı ve hukukçuya okutulmalı.

## Veri sorumlusu / satıcı bilgileri (hepsi zorunlu)

- [ ] Ticaret unvanı (tam)
- [ ] MERSİS numarası
- [ ] Vergi dairesi ve vergi numarası
- [ ] Tescilli adres (ve varsa şube adresi)
- [ ] Müşteri iletişim telefonu
- [ ] Müşteri iletişim e-postası (KEP adresi varsa o da)
- [ ] KVKK başvuru kanalı (e-posta/KEP/posta adresi)
- [ ] Çalışma saatleri (yazılacaksa)

## Pazaryeri işlemi (karar gerekir)

- [ ] Donanex satıcı mı, aracı hizmet sağlayıcı mı? (Mesafeli satış ve 6563 sayılı Kanun yükümlülükleri buna bağlı.)
- [ ] ETBİS kaydı var mı / numarası
- [ ] Ödeme kuruluşu (şu an iyzico planlı) ve komisyon/iade koşulları, cayma hakkı istisnaları

## Saklama ve paylaşım (işletme belirler, metne ben yazmadım)

- [ ] Kişisel veri türlerine göre saklama süreleri
- [ ] Veri aktarılan taraflar (kargo, ödeme kuruluşu, e-posta/barındırma sağlayıcısı) ve yurt dışı aktarım var mı
- [ ] Çerez envanteri: hangi çerezler, süreleri (şu an yalnız oturum yenileme çerezi)
- [ ] Ölçüm aracı kullanılacaksa hangisi, hangi veri, nerede tutulur

## Kullanım şartları

- [ ] Üyelik/mağaza kuralları, yasaklı içerik/ürün politikası, sorumluluk sınırları (hukukçu metni)
- [ ] Uyuşmazlık: yetkili mahkeme / tüketici hakem heyeti bilgisi

## Teknik (yayın için)

- [ ] Gerçek alan adı (`PUBLIC_URL`), sitemap ve canonical bundan üretilir
- [ ] Paylaşım önizlemesi için 1200×630 marka görseli (PNG/JPG)
- [ ] (İsteğe bağlı) ölçüm hizmeti alan adı: `ANALITIK_ALAN`
