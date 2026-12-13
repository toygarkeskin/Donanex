# ADR-0086: Kargo takip bağlantısı otomatik üretilir

- **Karar:** Mağaza takip bağlantısını boş bırakırsa, kargo firması (Yurtiçi, Aras, MNG, PTT, Sürat, UPS) ve takip numarasından firmanın
  herkese açık takip sayfası üretilir. Elle girilen bağlantı her zaman önceliklidir. Numara yalnız harf, rakam ve tire (4–40
  karakter) ise üretilir; aksi halde bağlantı boş kalır ve kayıt hata vermez. Numara URL'ye `encodeURIComponent` ile girer.
- **Sınır (önemli):** Bu bir **entegrasyon değildir**. Kargo firmalarının API'leriyle konuşmuyoruz (hesap, anahtar ve sözleşme gerekir):
  durum çekme, etiket basma ve teslim bildirimi yok. Bağlantı kalıpları firmaların kamuya açık sitelerinden alındı ve
  değişebilir; canlıya çıkmadan önce her firma için bir gerçek numarayla elle denenmeli. Doğrulanmadı.
- **Test:** `tests/unit/domain.test.ts` (createShipping), `api.test.ts` kargo bilgisi testi.
