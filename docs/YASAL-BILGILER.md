# Gerçek satışa geçiş kontrol listesi

Donanex bir okul/portföy projesidir; gerçek bir şirketle satış yapılmaz. Bu yüzden şirkete ait hiçbir bilgi
uydurma değerle doldurulmaz. Yasal sayfalarda şirket alanları boşken "Gerçek satışa geçilirken doldurulacak."
notu görünür, KVKK veri sorumlusu cümlesi de durumu açıkça söyler.

**Tek kaynak:** `frontend/src/content/sirketBilgisi.js`
- `SIRKET`: unvan, MERSİS, vergi dairesi, vergi no, adres, telefon, e-posta, KVKK başvuru kanalı, ETBİS,
  çalışma saatleri. Şu an hepsi boş. Doldurulunca KVKK, gizlilik, çerez, mesafeli satış, iptal-iade sayfaları,
  "Bize ulaşın" bloğu ve footer bu değerleri gösterir, not kaybolur.
- `PROJE`: sayfalarda görünen "okul/portföy projesidir" açıklaması (yasal sayfaların üstü ve footer).

## Gerçek satışa geçerken

Yalnız `SIRKET` alanlarını doldurmak başlangıç için yeter; ardından aşağıdakiler tamamlanmalı.

**Şirket bilgileri** (kaynak: ticaret sicil gazetesi, vergi levhası, KEP/ETBİS hesabı)
- [ ] Ticaret unvanı, MERSİS no, vergi dairesi ve vergi no, tescilli adres
- [ ] Müşteri telefonu, e-postası (KEP varsa), çalışma saatleri
- [ ] KVKK başvuru kanalı
- [ ] ETBİS kaydı ve numarası

**Hukuki metinler** (hukukçu onayı şart; `PROJE.uyari` ve sayfalardaki `ornekMetin` bayrağı bu aşamada kaldırılır)
- [ ] KVKK aydınlatma, gizlilik ve çerez politikası: saklama süreleri, aktarılan taraflar, yurt dışı aktarım
- [ ] Mesafeli satış sözleşmesi, iptal-iade ve cayma istisnaları
- [ ] Kullanım şartları (ayrı sayfa şu an yok) ve uyuşmazlık/yetkili mahkeme bilgisi
- [ ] Donanex satıcı mı aracı hizmet sağlayıcı mı, kararı ve metne yansıması
- [ ] Metinleri panelden (`docs/ICERIK.md`) yayınlamak: yayınlanan metinde örnek uyarısı çıkmaz

**Ödeme ve işletme**
- [ ] Gerçek ödeme kuruluşu (iyzico sandbox doğrulaması sonrası canlı anahtar), komisyon ve iade koşulları
- [ ] Footer notunun (`PROJE.altBilgi`) ve "Hakkımızda"daki proje bölümünün güncellenmesi

**Teknik**
- [ ] Gerçek alan adı (`PUBLIC_URL`): sitemap ve canonical bundan üretilir
- [x] Paylaşım önizlemesi için 1200×630 marka görseli (karar 94; kurumsal kimlik v1.0)
- [ ] İsteğe bağlı ölçüm: `ANALITIK_ALAN`, nginx CSP'si ve çerez politikası metni (docs/SEO.md "Analitik açma")
