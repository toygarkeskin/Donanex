# ADR-0042: `prompt=login`

OIDC'nin standart parametresi: açık tarayıcı oturumu olsa da kimlik yeniden soruluyor. Telefon
uygulaması her girişte gönderiyor. Sebep bir hataydı: oturum açıkken sunucu kodu doğrudan
veriyor, parola/kod adımı hiç çalışmıyordu — misafir sepeti yalnızca o adımda hesaba
taşındığından sepet sessizce kayboluyordu.
