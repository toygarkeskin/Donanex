# ADR-0092: Sitede kayıtlı olmayan passkey için açık mesaj

- Gerçek kullanımda görüldü: tarayıcı aynı alan adına (`localhost`) ait bütün passkey'leri öneriyor; silinmiş deneme ortamlarında
  oluşturulanlar da listede kalıyor. Bunlardan biri seçilince sunucu genel "giriş yapılamadı" mesajı veriyordu ve kullanıcı nedenini
  anlayamıyordu.
- Artık passkey sunucuda bulunamazsa (ya da başka alan adına kayıtlıysa) "bu sitede kayıtlı değil, başka passkey seçin ya da parolayla
  girip yenisini ekleyin" deniyor. Kimlik bilgisi rastgele ve hiçbir hesaba bağlı olmadığı için bu ayrım kullanıcı/e-posta sızdırmaz.
  İmza, sayaç ve tören hataları genel mesajda kaldı.
- **Test:** `api.test.ts` (silinmiş passkey ve hiç kaydedilmemiş cihaz).
