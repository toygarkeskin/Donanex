# ADR-0107: Parolasız demo girişi: ayrı hesap, ayrı mağaza, salt okunur

- **Bağlam:** Projeyi gezen kişi üye olmadan hesap ve mağaza ekranlarını görebilmeli; hiçbir kaydı değiştirememeli,
  gerçek bir kişinin verisini görmemeli.
- **Seçenekler:** (a) hazır demo hesaplarının parolasını yayınlamak, (b) var olan demo mağazasını göstermek, (c) iki
  ayrı demo hesabı ve yalnızca onlara ait bir mağaza.
- **Karar:** (c). `DEMO_LOGIN` varsayılan kapalıdır, üretim ayarlarıyla açılamaz. Mağaza "askıda" kurulur: vitrinde
  yer almaz, sipariş ve destek talebi almaz; panelinde bu yüzden yalnızca uydurma kişiler bulunur. (b) seçilseydi o
  mağazadan alışveriş yapan gerçek kişinin adresi ve telefonu herkese görünürdü.
- **Salt okunurluk iki kattır:** yazan her istek `403` ile durur; kalan istekler veritabanında `READ ONLY`
  transaction ile çalışır. Kural oturuma değil hesaba bağlıdır, `DEMO_LOGIN` kapatılsa da sürer.
- **Gizlilik:** Demo oturumu 2 saat sürer; IP adresi ve tarayıcı bilgisi oturuma ve denetim kaydına yazılmaz. Misafir
  sepeti demo hesabına taşınmaz. Demo hesabına başka mağazada ya da sistemde rol verilemez.
- **Sonuç:** Göç gerekmez. Yeni eklenen her yazma ucu kendiliğinden kapalıdır; test rota dosyalarını okuyup hepsini dener.
- **Yeniden bakma koşulu:** Gerçek satışa geçilirse demo ayrı bir kuruluma taşınır.
