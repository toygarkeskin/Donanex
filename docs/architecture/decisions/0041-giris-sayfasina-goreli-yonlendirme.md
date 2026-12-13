# ADR-0041: Giriş sayfasına göreli yönlendirme

`/oauth/authorize` giriş gerektiğinde `${PUBLIC_URL}/giris` yerine `/giris`'e gönderiyor.
`PUBLIC_URL` bir tünel adresiyken tünel ölünce bilgisayardan da giriş yapılamıyor, kullanıcı
"Bağlantı yok" görüyordu. Göreli adresle kullanıcı geldiği adreste kalıyor; PKCE doğrulayıcısı
da başladığı adresin deposunda olduğu için zaten orada kalması gerekiyordu. `PUBLIC_URL`
jetonların `iss` alanı ve e-posta bağlantıları için kullanılmaya devam ediyor.
