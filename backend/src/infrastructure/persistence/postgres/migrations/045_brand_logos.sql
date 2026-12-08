/*
 * Uygulamayla gelen marka logolarını (frontend/public/images/markalar) markalara bağlar.
 *
 * Dosyalar depoda duruyordu ama kayıt yoktu: sıfırdan kurulumda bütün markalar harf
 * karosuyla görünüyordu. Yalnızca BOŞ olan doldurulur; panelden yüklenen logoya dokunulmaz.
 * excalibur ve kingston dosyaları resmî logo değil, adın düz yazı hâlidir.
 */
UPDATE brands
   SET logo_url = '/images/markalar/' || slug || '.svg'
 WHERE logo_url IS NULL
   AND slug IN ('8bitdo', 'a4tech', 'amd', 'asus', 'excalibur', 'gigabyte', 'hp', 'hyperx', 'intel', 'keychron',
                'kingston', 'lg', 'logitech', 'microsoft', 'msi', 'razer', 'samsung', 'steelseries', 'western-digital');
