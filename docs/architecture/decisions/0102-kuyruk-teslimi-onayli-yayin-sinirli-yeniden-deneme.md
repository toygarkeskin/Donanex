# ADR-0102: Kuyruk teslimi: onaylı yayın, sınırlı yeniden deneme, sınırsız outbox

- **Bağlam:** Kuyruk kesintisinde outbox on denemeden sonra olayı bir daha seçmiyordu; bağlantı
  yeniden kurulduğunda tüketiciler abone olmuyordu; tek bir SMTP hatası mesajı doğrudan ölü mektuba
  atıyordu.
- **Seçenekler:** (a) deneme sınırını büyütmek, (b) sınırı kaldırıp başarısız kaydı sıranın sonuna
  almak; tüketici tarafında (c) anında requeue, (d) TTL'li bekleme kuyruğu, (e) gecikmeli mesaj eklentisi.
- **Karar:** (b) ve (d). Ek eklenti gerektirmez, mevcut kuyruk tanımları değişmez.
- **Sonuç:** Olay kesinti süresine bağlı olmadan korunur. Kalıcı olarak yayınlanamayan bir kayıt
  sürekli denenir ve yönetim "Sistem" sayfasında bekleyen olay olarak görünür.
- **Yeniden bakma koşulu:** E-postanın tam bir kez gitmesi gerekirse tüketiciye gelen-olay tablosu
  eklenmeli.
