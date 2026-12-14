# ADR-0025: Koyu tema belirteçle, bileşenle değil

Her bileşene `dark:` varyantı yazmak 39 dosyaya dokunmak ve her yeni ekranda unutulma riski
demekti. Bunun yerine renkler zaten tek yerdeydi: `@theme` belirteçleri.

Koyu tema `ink` rampasını ters çevirip `surface` belirtecini koyulaştırır — bileşenlerin hiçbiri
değişmez. Tek şart: bileşen ham renk yazmaz. Bu yüzden şablonlardaki 11 `bg-white` kullanımı
`bg-surface` ile değiştirildi.

Durum renkleri (kırmızı, sarı, yeşil) Tailwind'in sabit tonlarıdır; koyu temada `style.css` içinde tek
blokta açılır. Ürün fotoğrafları beyaz fonlu olduğu için zeminleri `.urun-zemin` ile "multiply"
karıştırılır.

**Tercih tarayıcıda durur**, sunucuda değil: hesaba bağlı bir ayar değil, cihaza ait bir görünüm
tercihidir. İlk ziyarette işletim sisteminin tercihi (`prefers-color-scheme`) kullanılır.

**Ekran titremesi** (`flash of wrong theme`) için tema, uygulama yüklenmeden önce uygulanmalıdır.
Katı CSP satır içi script'e izin vermediğinden bu iş ayrı bir dosyadadır (`public/tema.js`).
CSP'yi gevşetmek yerine dosyayı ayırmak tercih edildi.
