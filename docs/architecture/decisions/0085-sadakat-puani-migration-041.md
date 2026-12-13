# ADR-0085: Sadakat puanı (migration 041)

- **Kural:** teslim edilen paketin **ödenen net tutarının** (ara toplam − kupon indirimi − iadeler) her 10 TL'si 1 puan, kuruş artığı sayılmaz.
  Misafir siparişi puan biriktirmez.
- **Kazanma ve geri alma tek yerde:** `sadakat_esitle(paket)` paketin puanını "olması gereken" değere eşitler. Paket durumu değişince
  ya da `refunds` tablosuna kayıt eklenince **veritabanı tetikleyicisi** çağırır; hangi yoldan (elle iade, iade talebi, garanti
  değişimi, iptal, sağlayıcı iadesi) olursa olsun geri alınır, uygulama koduna dokunulmaz. Kısmi iade orantılı puan düşer.
  Aynı fonksiyon idempotenttir: tekrar çağrılınca fark yoksa satır yazmaz.
- **Defter:** `loyalty_ledger` yalnız eklenir (UPDATE ve elle DELETE reddedilir; kullanıcı/paket zincirleme silmesi geçer).
  Bakiye satırların toplamıdır, ayrı sayaç yok. Mevcut teslim edilmiş paketlere migration'da geriye dönük puan verildi.
- **Kapsam dışı (bilinçli):** puanı ödemede kullanma. Bu, sipariş toplamı, kupon ve iade tutarlarını (karar 79) etkiler; ayrı
  tasarım ister (puan→indirim oranı, iadede puanın geri verilmesi, mağaza payı kimin hesabına yazılır). Puan şimdilik yalnız
  biriktirilir, ekranda da böyle yazılıdır.
- **Görünürlük:** `GET /api/me/loyalty` yalnız oturumdaki kişinin bakiyesi ve son 50 hareketi; kişisel veri dökümüne eklendi.
  Hesap silinince kullanıcı anonimleşir, defter kimliksiz kalır.
- **Test:** `api.test.ts` "sadakat puanı".
