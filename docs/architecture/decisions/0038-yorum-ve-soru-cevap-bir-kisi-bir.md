# ADR-0038: Yorum ve soru-cevap: bir kişi bir yorum, "Satın aldı" hesaplanır, kimlik gizli

- Bir kullanıcının bir ürüne **tek yorumu** var; yeniden yazınca güncelleniyor
  (`ON CONFLICT … DO UPDATE`, `xmax = 0` ile "yeni mi" ayırt ediliyor). Puan şişirilemiyor.
- **"Satın aldı" rozeti istemciden gelmiyor**; ödenmiş ve iptal edilmemiş bir siparişte ürün
  geçiyorsa sunucu koyuyor. Sıralamada önce bunlar, sonra fotoğraflılar geliyor.
- Mağaza kendi ürününe yorum yazamıyor (409).
- Ad "Ayşe Y." biçiminde kısaltılıyor; yanıtta kullanıcı kimliği yok.
- Fotoğraflar yorumdan **sonra** ayrı istekle yükleniyor (en fazla 3, kilit altında sayılıyor).
  Yorumu yazan dışında kimse fotoğraf ekleyemiyor. Dosya transaction'dan önce yazılıyor;
  kayıt başarısız olursa siliniyor.
- Soruyu giriş yapmış herkes soruyor; **yanıtı satıcı** (o mağazada `support:respond`) ya da
  yönetim veriyor ve yanıtın altında kişi değil mağaza adı görünüyor. Soru mağazaya, yanıt soru
  sahibine bildirim + e-posta olarak gidiyor — mevcut outbox zincirinden, yeni bir kanal açmadan.
