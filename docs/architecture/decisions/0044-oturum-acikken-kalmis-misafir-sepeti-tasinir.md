# ADR-0044: Oturum açıkken kalmış misafir sepeti taşınır

Misafir sepeti giriş adımında (parola, kod, kayıt) hesaba taşınıyordu. Giriş bu adımdan
geçmediğinde — tarayıcıda açık oturum varken yetkilendirme sessizce tamamlanınca — misafirken
eklenen ürünler kayboluyordu. Sepet uçları artık oturum açık bir istekte misafir sepeti
çerezini görünce sepeti kullanıcıya taşıyor (`AdoptGuestCart`) ve çerezi siliyor. Başka
bir kullanıcıya bağlanmış sepet taşınmıyor; aynı sepet iki kez taşınmıyor (test var).
