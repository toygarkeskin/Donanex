# Yük ve sızma denemesi

Tek bir geliştirici bilgisayarında, tek API süreci, tek kullanımlık PostgreSQL ve Redis, 5000 ek ürün.
Sayılar kapasite sözü değildir; yük üreten süreç de aynı bilgisayardadır. **Bağımsız bir sızma testi değildir.**

## Yük (düzeltmeden sonra, 10 sn'lik koşular)

| Senaryo | 10 eşzamanlı | 50 | 200 |
|---|---|---|---|
| Ürün listesi, istek/sn (p95) | 866 (18 ms) | 1200 (63 ms) | 1096 (239 ms) |
| Arama, her istek farklı | 135 (182 ms) | 852 (210 ms) | 763 (3433 ms) |
| Ürün detayı | 863 (22 ms) | 1459 (56 ms) | 1541 (211 ms) |

- Hata yok. Düzeltmeden önce 200 eşzamanlıda ürün listesi 34 istekte 500 veriyordu: önbellek süresi dolunca
  herkes aynı sorguyu çalıştırıp havuzu tıkıyordu.
- Stoğu 50 olan ürüne 200 eşzamanlı sipariş: 50 kabul, 150 ret (409), kalan stok 0.
- **Açık:** 200 eşzamanlı farklı aramada p95 3,4 sn. Arama `ILIKE` ile yapılıyor; dizin eklenmedi.

## Sızma denemeleri

226 rota anonim, 120 yönetim/mağaza ucu müşteri jetonuyla denendi; ayrıca SQL enjeksiyonu, açık yönlendirme,
sahte jeton, yabancı kaynaktan istek, CORS, dosya yolu kaçışı, büyük/bozuk gövde, rol yükseltme.

- Yetki, jeton, yönlendirme ve dosya yolunda bulgu yok.
- Bulunan 9 durumun hepsi boş karakter ya da aşırı büyük sayıda 500 dönmesiydi; veri sızmıyordu. Düzeltildi.
- Denenmeyenler: medya rotaları bu taramanın dışında, TLS/sunucu yapılandırması, bağımlılık sömürüsü,
  iyzico akışı.
