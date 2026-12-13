# ADR-0006: Sepet sunucuda, tarayıcıda yalnızca sepet çerezi

Misafir sepetini `localStorage`'da tutmak kolaydı. Ama spec'in açık maddesi şu: *kullanıcı sepeti
doldurduktan sonra "kayıt olarak devam et" derse sepet kaybolmamalı*.

Sepet veritabanındadır (`carts.user_id IS NULL` → misafir), tarayıcı yalnızca HttpOnly bir sepet
kimliği taşır. Kayıt/giriş anında misafir sepeti kullanıcının sepetiyle birleştirilir.

**Kazanç:** sepet stok ve fiyat denetiminden geçer; istemci fiyat belirleyemez; sepet cihaz
değiştirse de (giriş sonrası) durur.
