# ADR-0091: Tarayıcı denemesinde bulunan arayüz hataları

- Ayrı (atılacak) bir kopyada mağaza ve müşteri akışları elle denendi; sunucu testlerinin yakalayamadığı eksikler bulundu ve düzeltildi:
  "PDF indir" düz bağlantıydı ve 401 alıyordu (jeton bellekte; artık `api.download`); onay eşiğini ayarlayacak ekran yoktu (eklendi,
  eşik sipariş listesinden okunur); ürün aramasında "sonuç yok" mesajı yoktu; satır KDV kutusu yazıyı kesiyordu; müşteri sipariş
  detayında puan indirimi görünmüyordu; iptalde geri verilen puan "İade edildi" yazıyordu.
- **Denenen:** tedarikçi ekleme, sipariş oluşturma (iskonto/KDV hesabı), sipariş verme, PDF indirme (200), eşik kaydetme, puanla ödeme,
  iptalde puanın geri dönmesi. **Denenmeyen:** onay düğmesi (ikinci yetkili gerekir; sunucu testinde var), e-posta düğmesi, mobil genişlik.
