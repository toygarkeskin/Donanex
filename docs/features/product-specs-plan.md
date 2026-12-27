# Tasarım: ürün özellikleri, karşılaştırma ve PC toplama

**Durum: yapılmadı, yalnızca plan.** Üç özelliğin ortak ön koşulu aynı: bugün teknik özellikler açıklama metninin
içinde. Metinden okunan değerle karşılaştırma ya da uyum denetimi yapılırsa yanlış sonuç üretir.

## 1. adım: yapılandırılmış özellikler

| Tablo | Alanlar |
|---|---|
| `spec_definitions` | `category_id`, `code` (`socket`, `ram_type`, `tdp_w`), `label`, `type` (`number` / `enum` / `bool`), `unit`, `options`, `filterable` |
| `product_specs` | `product_id`, `spec_id`, `value_number` / `value_text`; birincil anahtar (ürün, özellik) |

- Tanımı yalnızca platform yöneticisi yapar; mağaza değer girer. Aksi hâlde "DDR5" ve "ddr-5" ayrı değer olur.
- Değer tanımın türüne göre domain katmanında doğrulanır. Boş değer "bilinmiyor"dur, "yok" değildir.
- Varyant ayrı ürün satırı olduğu için özellik de varyant başınadır.
- İlk kategoriler: işlemci, anakart, bellek, ekran kartı, güç kaynağı, kasa. CSV aktarma aynı alanları alır.

**Tamam sayılması:** kategori süzgeçleri bu değerlerle çalışır; vitrindeki ürünlerin en az %80'inde zorunlu alanlar dolu.

## 2. adım: karşılaştırma

- Aynı kategoriden en fazla 4 ürün; liste adreste durur (`/karsilastir?u=a,b`), hesap ve yeni tablo gerekmez.
- Tek okuma ucu; farklı satırlar vurgulanır, eksik değer "bilinmiyor" yazar.

## 3. adım: PC toplama

Uyum, saf işlevler olarak domain katmanında yazılır; her kural `uyumlu / uyumsuz / bilinmiyor` döner:

| Kural | Karşılaştırılan |
|---|---|
| Soket | işlemci ↔ anakart |
| Bellek türü, yuva sayısı ve kapasite sınırı | bellek ↔ anakart |
| Form | anakart ↔ kasa |
| Ekran kartı uzunluğu, soğutucu yüksekliği | parça ↔ kasa |
| Güç | toplam tüketim × 1,3 ≤ güç kaynağı |

- **Bilinmeyen değer "uyumlu" gösterilmez.** Uyumsuzlukta satış engellenmez, müşteri açıkça uyarılır.
- BIOS sürümü gibi verisi olmayan koşullar "satıcıya sorun" diye belirtilir; sistem garanti vermez.
- Toplama sepete tek tek ürün olarak eklenir; sipariş, iade ve paket akışı değişmez.

## Sıra ve risk

Her adım ayrı yayınlanır ve yalnızca yeni tablo ekler. En büyük risk kod değil veridir: özellikler girilmeden 2 ve 3.
adım değer üretmez. Bu yüzden 1. adımın doluluk ölçütü sağlanmadan sonrakilere başlanmaz.
