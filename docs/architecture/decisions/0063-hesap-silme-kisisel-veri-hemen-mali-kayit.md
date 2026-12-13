# ADR-0063: Hesap silme: kişisel veri hemen, mali kayıt 10 yıl

**Karar (kullanıcı, 2026-11-30):** Vergi Usul Kanunu saklama süresi 10 yıl. Hesap satırı silinmez,
anonimleşir; siparişlerde ad, telefon, açık adres ve not silinir (il kalır), tutarlar kalır. Yorumlar
"Silinmiş kullanıcı" adıyla kalır, güvenlik kayıtlarında IP ve tarayıcı bilgisi silinir. Mağaza sahipliği,
tamamlanmamış sipariş ya da açık iade/garanti varken silinmez (müşterinin hakkı ve satıcının yükümlülüğü
yarıda kalmasın). Parola + yazılı onay zorunlu; erişim politikası önbelleği temizlenir, eski jeton anında
geçersiz olur.
