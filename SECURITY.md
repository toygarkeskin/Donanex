# Güvenlik politikası

## Güvenlik açığı bildirme

**Lütfen güvenlik açığı için herkese açık issue açmayın.**

[GitHub Security Advisories](https://github.com/toygarkeskin/Donanex/security/advisories/new) üzerinden
özel olarak bildirin; bu, yalnızca depo sahibinin gördüğü bir kanal açar.

Şunları yazın:

- Açığın ne olduğu ve etkisi
- Yeniden üretme adımları ya da kanıt
- Etkilenen sürüm, adres ya da dosya
- Varsa düzeltme öneriniz

Bildirimi birkaç gün içinde yanıtlamaya çalışırım. Aksini istemedikçe duyuruda adınız anılır. Bu bir
portföy projesi olduğu için ödül (bug bounty) yoktur.

## Kapsam

**Kapsam içi**

- Bir mağazanın ya da müşterinin başkasının kaydını görmesi ya da değiştirmesi
- Kimlik doğrulama, oturum, jeton ve passkey akışlarındaki zayıflıklar
- Fiyat, stok, iade, puan ya da komisyon kurallarının atlatılması
- Parola, jeton ya da kişisel verinin günlüklere, hata mesajlarına ya da yedeklere sızması
- Dosya yükleme, CSV aktarma ve panelden girilen içerik üzerinden saldırılar

**Kapsam dışı**

- Kendi kurulumunuzdaki yanlış yapılandırma (zayıf `.env` değerleri, açık bırakılmış portlar)
- Sunucuya yönetici erişimi gerektiren saldırılar
- Hizmet engelleme ve hız sınırı denemeleri
- Sosyal mühendislik
- Bağımlılıkların kendi açıkları (Dependabot ve CodeQL ile izlenir)

Demo ortamında gerçek para ve gerçek kişisel veri yoktur. Yine de başkasının kurulumuna karşı test yapmayın.

## Tasarım incelemesi

Tasarım herkese açıktır ve eleştirilmesi istenir. Güvenlik açığı olmayan tasarım görüşleri normal issue
olarak açılabilir.

- [Tehdit modeli](docs/security/threat-model.md)
- [Kimlik ve yetkilendirme](docs/security/authentication.md)
- [Alan şifreleme](docs/security/encryption.md) · [Yedekleme](docs/operations/backup.md)
- [Alınan önlemler ve yayın öncesi liste](docs/security/hardening.md)

Bağımsız bir güvenlik incelemesi ya da sızma testi **yapılmadı**.

## Desteklenen sürümler

Yalnızca `main` dalının son hâli desteklenir.
