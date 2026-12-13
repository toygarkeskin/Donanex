# ADR-0060: İade sağlayıcıya worker'la iletilir; sonucu bilinmeyen çağrı tekrarlanmaz

**Karar:** para iadesi kaydı (`refunds`) değiştirilemez defter olarak kalır; sağlayıcıya iletim ayrı bir
durum tablosunda izlenir. İletilecek iade, veritabanı tetikleyicisiyle işaretlenir (gerçek sağlayıcıyla
ödenmiş siparişler). Worker tutarı kalem işlemlerine dağıtır ve her çağrıdan önce parçayı kaydeder;
çağrı sonucu kaydedilemezse otomatik tekrar yerine insan incelemesi: çift iade, eksik iadeden daha zor
geri alınır. Reddedilen iade yönetici tarafından yeniden denenir (yalnızca kalan tutar).

**Mobil:** ödeme sayfası uygulama içi tarayıcıda (expo-web-browser); dönüşte sonuç sunucudan sorulur.
