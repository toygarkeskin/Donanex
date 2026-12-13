# ADR-0074: İçerik yönetimi 4. dilim: footer/iletişim/sosyal medya panelden, SSS soru-cevap düzenleyici

**Karar:** Footer bağlantı grupları, güven şeridi, iletişim, sosyal medya ve tanıtım cümlesi tek belge olarak `site_settings`
(`key = footer`, JSON) tablosunda tutulur; `site_setting_revisions` değişmez geçmiştir (migration 035). Kalıp sayfa
yönetimiyle aynı: taslak/yayın, sürüm kilidi (`409`), denetim kaydı, `content:` önbelleğinin hemen temizlenmesi,
yetki `content:manage` (yeni izin eklenmedi). Bağlantılar sunucuda doğrulanır: site içi yol ya da **izin listesindeki**
sitelerde `https`; `javascript:`, `data:`, `http:`, `//dis.adres` ve kullanıcı bilgili adresler reddedilir. Kayıt yok ya da
taslaksa vitrin koddaki varsayılan footer'a döner (`frontend/src/lib/footerAyari.js`); varsayılan iletişim bilgisi
`content/sirketBilgisi.js`'ten gelir (boşsa footer'da görünmez, uydurma değer yok).
**SSS:** ayrı tablo açılmadı. SSS zaten `sss` bilgi sayfasıydı ve FAQPage verisi sayfa metninden üretiliyor; panelde soru/cevap
listesi olarak düzenlenir, kayıtta mevcut `## soru` + cevap biçimine çevrilir. Böylece tek kaynak, tek sürüm kilidi ve
SEO verisiyle çakışma yok.
**Slider:** zaten banner'lardan besleniyordu (karar 66); yedek (kategori slaytları) bilinçli olarak kodda kaldı.
**Neden:** Footer içeriği iletişim/sosyal medya gibi sık değişen ve kurumsal bilgi taşıyan alandır; kodla değişmesi dağıtım
gerektiriyordu. İzin listesi, panelden girilecek dış bağlantıyla kimlik avı/betik enjeksiyonu riskini kapatır.
**Üst menü:** aynı tabloda `header` anahtarıyla (1–8 bağlantı, yalnız site içi yol; boş menü reddedilir). Yolun var olduğu sunucuda doğrulanamaz, panel uyarır.
**Sınır:** Telefon alt çubuğu, site logosu, banner alanı çeşitliliği ve yeni sayfa adresi kodda kaldı; yönetim ekranı tarayıcıda
denenmedi (yönetici girişi yok). Ayrıntı: `docs/ICERIK-ENVANTERI.md`.
