# ADR-0010: Güvenlik etkisi olan adım, hata fırlatacak transaction'ın içinde durmaz

Yetkilendirme kodu doğrulamadan **önce** ve kendi transaction'ında tüketilir; çalınan yenileme
jetonunun ailesini iptal etmek de kendi transaction'ında kalıcı yapılır, hata sonra fırlatılır.

Aynı işleme konsalardı geri alma bu etkiyi de silerdi: saldırgan aynı kodla sınırsız deneme
yapabilir, çalınmış jeton ailesi iptal edilmemiş kalırdı. İkisi de entegrasyon testinde yakalandı.
