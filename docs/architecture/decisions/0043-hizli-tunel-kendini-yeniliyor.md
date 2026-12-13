# ADR-0043: Hızlı tünel kendini yeniliyor

Cloudflare'in hızlı tüneli bağlantı bir an kopunca siliniyor ve cloudflared ölü tünele sonsuza
dek bağlanmaya çalışıyor. `scripts/tunel.js` artık bunu iki yoldan yakalıyor: günlükteki
"Tunnel not found" ve 30 sn'lik yoklama (Cloudflare'in 530'u ya da adın DNS'ten kalkması;
DNS hatası ancak adres bir kez yanıt verdikten sonra sayılıyor, yoksa yeni tünel kendi DNS
kaydı yayılmadan kendini öldürürdü). Yeni tünel açılıyor ve `PUBLIC_URL` güncelleniyor.
Kalıcı çözüm adlandırılmış bir tünel (sabit alan adı); hesap gerektirdiği için şimdilik yok.
