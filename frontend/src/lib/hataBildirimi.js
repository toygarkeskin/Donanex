/*
 * Tarayıcıdaki JavaScript hatalarını yönetimin "Sistem" sayfasına bildirir.
 *
 * - Yalnızca hata mesajı ve sayfa YOLU gider (sorgu dizesi ve "#" kısmı
 *   gönderilmez: giriş ve QR adreslerinde belirteç taşınıyor). Sunucu ayrıca
 *   e-posta, uzun sayı ve belirteçleri maskeliyor.
 * - Aynı hata bir sayfa yüklemesinde bir kez, toplam en fazla 10 bildirim:
 *   döngüye giren bir hata sunucuyu boğmasın.
 * - fetch ile, uygulamanın API istemcisi kullanılmadan ve sessizce: bildirimin
 *   kendisi yeni bir hata ya da bildirim üretmesin.
 */
const gonderilen = new Set();
let sayac = 0;

export function hataBildir(hata, kaynak = "") {
  try {
    const mesaj = String(hata?.message || hata || "").slice(0, 500);
    if (!mesaj || sayac >= 10) return;
    // Tarayıcı eklentilerinden ve dış betiklerden gelen gürültü.
    if (/^Script error\.?$/i.test(mesaj) || /ResizeObserver loop/i.test(mesaj)) return;
    const anahtar = `${kaynak}|${mesaj}`;
    if (gonderilen.has(anahtar)) return;
    gonderilen.add(anahtar);
    sayac += 1;
    fetch("/api/telemetry/errors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: kaynak ? `${kaynak}: ${mesaj}` : mesaj, path: window.location.pathname }),
      keepalive: true,
      credentials: "same-origin"
    }).catch(() => {});
  } catch {
    /* bildirim asla yeni hata üretmez */
  }
}

/** Uygulama açılışında bir kez: genel hata ve yakalanmamış söz (promise) dinleyicileri. */
export function hataBildiriminiBaslat(app) {
  window.addEventListener("error", (olay) => hataBildir(olay.error || olay.message, "window"));
  window.addEventListener("unhandledrejection", (olay) => {
    // API'nin beklenen hataları (400, 401, 409…) kullanıcıya zaten gösteriliyor; kayda girmiyor.
    if (olay.reason?.status && olay.reason.status < 500) return;
    hataBildir(olay.reason, "promise");
  });
  const onceki = app.config.errorHandler;
  app.config.errorHandler = (hata, vm, bilgi) => {
    hataBildir(hata, `vue:${bilgi}`);
    if (onceki) onceki(hata, vm, bilgi);
    else console.error(hata);
  };
}
