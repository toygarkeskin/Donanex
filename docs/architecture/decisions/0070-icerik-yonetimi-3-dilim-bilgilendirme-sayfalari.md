# ADR-0070: İçerik yönetimi 3. dilim: bilgilendirme sayfaları

**Karar:** Dokuz bilgilendirme sayfası (sabit adres listesi) panelden düz yazı olarak yönetilir (`content:manage`).
Güncel hâl `site_pages`, değişmez geçmiş `site_page_revisions` tablosunda; her kayıt sürüm kilidi, denetim kaydı ve
vitrin önbelleği temizliğiyle yapılır. Kayıt yok ya da taslaksa vitrin koddaki varsayılan metne döner.
**Neden:** Metin değişikliği için kod ve dağıtım gerekmesin; ama HTML yazılamaması betik/etiket enjeksiyonunu kapatır,
sabit adres listesi yeni rota ve yönlendirme yükü getirmez. Geçmiş, hukuki metinde "hangi sürüm ne zaman yayındaydı"
sorusunu cevaplar. **Sınır:** Yeni sayfa adresi, menü/footer ve SSS soru-cevap yapısı sonraki dilimlerde.
