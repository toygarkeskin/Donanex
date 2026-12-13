# ADR-0058: Analitik sayar, kişiyi göstermez

**Karar:** mağaza ve platform analitiği ödemesi alınmış satışlardan hesaplanır (mutabakatla aynı
satış tanımı). Mağaza: en çok satanlar, kategoriler, iade oranı, stok tükenme tahmini ve
yeni/tekrar eden müşteri sayısı; platform: tahsilat, ortalama sepet, mağaza ve kategori dağılımı.
Müşteriler yalnızca sayılır: satıcıya müşteri listesi (CRM) açmak kişisel veri paylaşımı demek ve
bunun hukuki dayanağı işletmenin kararı. Stok tahmini basit bir hız hesabı (son 30 gün / 30),
mevsimselliği bilmez; uyarı amaçlıdır.

**Arayüz notu:** ızgara içindeki kartlarda `min-w-0` zorunlu; uzun ve tek satıra sığdırılan bir ürün
adı aksi halde kartı ve sayfayı telefonda yatay taşırır. Telefon kontrolü `innerWidth` ile
`visualViewport.width` karşılaştırılarak yapılmalı; yalnızca `scrollWidth` taşmayı göstermeyebilir.
