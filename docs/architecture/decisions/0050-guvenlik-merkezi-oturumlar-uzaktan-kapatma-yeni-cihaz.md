# ADR-0050: Güvenlik merkezi: oturumlar, uzaktan kapatma, yeni cihaz bildirimi, güvenlik puanı

**Uzaktan oturum kapatma gerçekten hemen etkili.** Erişim jetonu 15 dk yaşıyor ve oturum kimliğini
(`sid`) taşıyor. Önceden tek bir oturumu kapatmak yalnızca yenilemeyi engellerdi; elindeki jeton
15 dk daha geçerli kalırdı. Kapatılan oturum için önbelleğe jeton ömrü kadar bir "kapatıldı"
işareti yazılıyor; kimlik doğrulama ara katmanı bu işareti görünce isteği `401` ile reddediyor.
Üç adım birlikte: oturum kapanıyor (sessiz giriş olmaz), ona bağlı yenileme jetonları iptal
(yeni jeton alınamaz), elindeki jeton işaretle reddediliyor. "Diğerlerini kapat" mevcut cihazı
oturumda bırakıyor. Kullanıcı yalnızca kendi oturumunu kapatabiliyor (başkasınınki `404`).

**Yeni cihazdan giriş bildirimi.** Hesapta daha önce oturum açılmış ama bu tarayıcı/uygulamayla
hiç açılmamışsa sahibine e-posta ve bildirim gidiyor. İlk giriş muaf. Cihaz tanıma için yalnızca
tarayıcı bilgisi kullanılıyor; parmak izi çıkarılmıyor, ek kişisel veri toplanmıyor.

**Güvenlik puanı (0–100) yalnızca gerçek kontrollere dayanıyor** (`domain/identity/SecurityScore`):
passkey 40, e-posta doğrulandı 20, son 30 günde kilitlenme/başarısız passkey yok 15, açık oturum
≤ 5 15, hatırlanan cihaz ≤ 3 10. Yapay zekâ ya da tahmin yok; parolanın gücü ölçülmüyor (parola
saklanmıyor). Her geçmeyen kontrol arayüzde öneri olarak çıkıyor. Birim testleri ağırlıkları ve
sınırları sabitliyor.

**Son güvenlik olayları** denetim kaydından okunuyor (giriş ve yöntemi, parola, passkey,
kilitlenme, oturum kapatma, hatırlanan cihazlar); kayıtlarda parola, kod ya da jeton yok.

**Kapsam dışı (bilerek):** "Yapay zekâ ile tehdit algılama" ve yönetici güvenlik paneli ayrı bir
iş. Kural tabanlı sinyaller (başarısız denemeler, yeni cihaz) bu fazın verisiyle zaten var;
yapay zekâ kimlik doğrulamanın yerine geçmeyecek, yalnızca inceleme desteği olacak.
