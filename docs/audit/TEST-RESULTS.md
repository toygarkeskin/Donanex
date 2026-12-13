# Test sonuçları

12 Aralık 2026, `7f441d8` + bu denetimin değişiklikleri. Windows 11, Docker Desktop.

## Arka uç

| Komut | Sonuç |
|---|---|
| `docker compose -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from tests` | 406 test: **405 geçti, 0 başarısız, 1 atlandı** (nginx/Caddy ayar testi kapsayıcıda depo kökünü bulamaz) |
| `npm test` (yerel, tek kullanımlık PostgreSQL ve Redis) | 406 test: 405 geçti, **1 başarısız**: yedekleme testi, yerelde `pg_dump` yok (`ENOENT`) |
| `npx tsc -p tsconfig.json` | hata yok |
| `npm audit` | 0 açık |

İki koşunun birleşiminde 406 testin her biri en az bir ortamda geçti.

### Düzeltmelerden önce başarısız olan testler

- Garanti: iade edilen adet için yeniden talep 409 beklerken 201 döndü (D1).
- iyzico: kesinti sonrası yeniden gönderilen webhook "tekrar" sayıldı (D2).
- Yenileme: aynı jetonla 8 eşzamanlı istekten 4'ü başarılı oldu (D3).

Hesap başına giriş sınırı eklendikten sonra (13 Aralık 2026) Docker paketi: 412 test, **411 geçti, 0 başarısız, 1 atlandı**;
arayüz yine 1316 test geçti.

13 Aralık 2026 son koşu (sadakat iadesi, kuyruk dayanıklılığı ve kategori doğrulaması sonrası; test yığınında artık RabbitMQ da var):
Docker paketi 420 test, **419 geçti, 0 başarısız, 1 atlandı**; arayüz lint temiz, 60 dosyada **1316 test geçti**;
arka uç tip kontrolü ve derleme, arayüz derlemesi, `api` ve `web` imajları başarılı; `npm audit` 0 açık.

Aynı gün yük altındaki makinede arayüz testlerinde bir koşuda 2 zaman aşımı görüldü; tek başına koşuda geçtiler.

## Arayüz

| Komut | Sonuç |
|---|---|
| `npm run lint` | temiz |
| `npm test` | 60 dosya, **1316 test geçti** |
| `npm run build` | başarılı |
| `npm run rota-denetimi` | başarılı |
| `npm audit`, `npm audit --omit=dev` | 0 açık |

Denetimin başında, makine yük altındayken yapılan ilk koşuda 691 testin 3'ü başarısız olmuştu. Başarısız
testlerin adları kaydedilmedi; sonraki tam koşuda hepsi geçti. Neden büyük olasılıkla zaman aşımıdır,
doğrulanmadı.

## İmajlar ve mobil uyum

| Komut | Sonuç |
|---|---|
| `docker build --target runtime backend` | başarılı |
| `docker build frontend` | başarılı |
| Mobil uygulama çağrıları ile arka uç rotalarının eşleştirilmesi (tek seferlik betik) | 76 çağrı, 229 rota, eşleşmeyen yok |

## Çalıştırılmayanlar

Gerçek iyzico, gerçek SMTP, yük testi, sızma testi, gerçek tarayıcıda uçtan uca akış, mobil cihaz denemesi.
Sürüm akışı (`release.yml`) yalnızca sürüm yayımlanınca çalışır; sabitlenmiş sürümleriyle henüz denenmedi.
CI ve CodeQL akışları [PR #91](https://github.com/toygarkeskin/Donanex/pull/91) üzerinde geçti (imaj derleme işi dahil).
