# Güvenlik politikası

## Güvenlik açığı bildirme

Bir güvenlik açığı bulduysanız **herkese açık issue açmayın.** Bunun yerine GitHub'ın özel bildirim
kanalını kullanın: depoda **Security → Report a vulnerability**
([doğrudan bağlantı](https://github.com/toygarkeskin/Donanex/security/advisories/new)).

Bildirimde şunlar işi kolaylaştırır: etkilenen yer (adres ya da dosya), yeniden üretme adımları,
beklenen ve gözlenen sonuç, varsa etkisi. Bildirimi birkaç gün içinde yanıtlamaya çalışırım.
Bu bir portföy projesi olduğu için ödül (bug bounty) yoktur.

## Kapsam

- Bu depodaki kod: backend, frontend, kimlik sunucusu, derleme ve dağıtım dosyaları.
- Kapsam dışı: kendi kurulumunuzdaki yanlış yapılandırma (zayıf `.env` değerleri, açık bırakılmış
  portlar), bağımlılıkların kendi açıkları (bunlar için Dependabot ve CodeQL açık), hız sınırı
  denemeleri ve hizmet engelleme testleri.
- Demo ortamında gerçek para ve gerçek kişisel veri yoktur. Yine de başkasının kurulumuna karşı test
  yapmayın.

## Bilinen tasarım ve denetim notları

Güvenlik denetiminin bulguları, alınan önlemler ve canlıya almadan önce tamamlanacak liste:
[docs/security/hardening.md](docs/security/hardening.md). Şifreleme ve yedekleme ayrıntıları:
[docs/security/encryption.md](docs/security/encryption.md), [docs/operations/backup.md](docs/operations/backup.md).

## Desteklenen sürümler

Yalnızca `main` dalının son hâli desteklenir.
