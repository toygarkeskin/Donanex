# Kimlik doğrulama ve yetkilendirme (denetim özeti)

Akışların ayrıntılı anlatımı [docs/security/authentication.md](authentication.md) içindedir ve burada yinelenmez. Bu sayfa denetim
açısından neyin kanıtlandığını özetler.

| Konu | Uygulama | Kanıt |
|---|---|---|
| Yetkilendirme kodu + PKCE | [authentication.md](authentication.md#akış-yetkilendirme-kodu--pkce) | uçtan uca test |
| Yenileme döndürme ve yeniden kullanım tespiti | [authentication.md](authentication.md#döndürmeli-yenileme-ve-hırsızlık-tespiti) | uçtan uca test; eşzamanlı istek testi eklendi |
| Jeton iptali, çıkış, uzaktan oturum kapatma | `/oauth/revoke`, güvenlik merkezi | uçtan uca test |
| İki adım, passkey, kurtarma kodu | [authentication.md](authentication.md#girişte-e-posta-kodu) | uçtan uca test |
| Roller ve kapsam | [authentication.md](authentication.md#roller-ve-izinler), [`Role.ts`](../../backend/src/domain/identity/Role.ts) | uçtan uca test |

## Eşzamanlı yenileme davranışı

Aynı yenileme jetonuyla aynı anda gelen isteklerden yalnızca biri yeni jeton alır; diğerleri 401 alır ve oturum
ailesi iptal edilmez. Harcanmış jeton sonradan yeniden kullanılırsa aile ve oturum iptal edilir. İstemciler
yenilemeyi tek uçuşta yapmalıdır (web arayüzü ve mobil uygulama böyle yapar).

## Sınırlar

Resmi OAuth 2.1 / OpenID Connect uyumluluk testi yapılmadı; "uyumlu" iddiası yoktur. İki adımlı doğrulama hiçbir
rol için zorunlu değildir.
