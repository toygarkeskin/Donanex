# ADR-0001: Kendi yetkilendirme sunucumuz, sosyal giriş değil

Google/GitHub ile giriş eklemek daha az iş olurdu ama demo bir dış hesaba ve internet erişimine
bağımlı hale gelirdi; ayrıca rol/izin modelinin kalbi olan jeton üretimini kendimiz görmezdik.

OAuth 2.1 + OIDC'yi kendimiz uyguladık: authorization_code + PKCE, refresh rotation,
client_credentials, JWKS, keşif belgesi.

**Reddedilen:** Auth0/Keycloak. Keycloak çalışır ama demo için iki kat kaynak ister ve projenin
göstermek istediği şeyi (yetkilendirmenin nasıl kurulduğunu) kutunun içine saklar.

**Gözden geçir:** gerçek kurumsal SSO gerekirse harici bir IdP'yi **üst** kimlik sağlayıcı olarak
bağlamak, kendi sunucumuzu atmaktan kolaydır.
