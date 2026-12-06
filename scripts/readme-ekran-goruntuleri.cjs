// README için ekran görüntüleri. Çalışan yerel demoya (varsayılan http://localhost:8090) demo
// hesaplarıyla girer; e-posta kodunu yerel Mailpit'ten okur (http://localhost:8093).
// Hiçbir şey değiştirmez, yalnızca okur. Yönetici hesabına dokunmaz.
//
//   npm i --no-save playwright-core        (kök dizinde; tarayıcı indirmez, kurulu Chrome'u kullanır)
//   node scripts/readme-ekran-goruntuleri.cjs
//
// Ortam: SITE_URL, MAILPIT_URL, DEMO_PAROLA, CHROME_YOLU (varsayılan: Chrome kanalı)
const { chromium } = require("playwright-core");
const path = require("node:path");

const SITE = process.env.SITE_URL || "http://localhost:8090";
const MAILPIT = process.env.MAILPIT_URL || "http://localhost:8093";
const PAROLA = process.env.DEMO_PAROLA || "Donanex2026Demo";
const CIKTI = path.join(__dirname, "..", "docs", "screenshots");

async function sonKod(eposta, oncekiId) {
  for (let i = 0; i < 30; i++) {
    const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent("to:" + eposta)}&limit=5`);
    const { messages = [] } = await r.json();
    // Liste yeniden eskiye sıralı: yalnızca bu girişten SONRA gelen postalara bakılır.
    const sonra = messages.slice(0, oncekiId ? Math.max(0, messages.findIndex((m) => m.ID === oncekiId)) : messages.length);
    const yeni = sonra.find((m) => /giriş kodunuz/i.test(m.Subject));
    if (yeni) {
      const g = await (await fetch(`${MAILPIT}/api/v1/message/${yeni.ID}`)).json();
      const m = /\b(\d{6})\b/.exec(`${g.Text}\n${g.Subject}`);
      if (m) return m[1];
    }
    await new Promise((s) => setTimeout(s, 500));
  }
  throw new Error("Giriş kodu e-postası bulunamadı");
}

async function girisYap(sayfa, eposta) {
  const once = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent("to:" + eposta)}&limit=1`)).json();
  const oncekiId = once.messages?.[0]?.ID;
  await sayfa.goto(`${SITE}/giris`);
  await sayfa.fill("#email", eposta);
  await sayfa.fill("#password", PAROLA);
  await sayfa.click("button[type=submit]");
  await sayfa.waitForSelector("#giris-kodu");
  // Altı hane tamamlanınca form kendiliğinden gönderilir; düğmeye basmaya gerek yok.
  await sayfa.fill("#giris-kodu", await sonKod(eposta, oncekiId));
  // Oturum açılınca istemci yetkilendirme kodunu jetona çevirir; bitmesini bekle.
  await sayfa.waitForFunction(() => !location.pathname.startsWith("/giris"), null, { timeout: 30000 }).catch(() => {});
  await sayfa.waitForLoadState("load");
  await sayfa.waitForTimeout(1500);
}

async function cek(sayfa, ad, adres, { tamSayfa = false, bekle = 2500 } = {}) {
  await sayfa.goto(`${SITE}${adres}`);
  await sayfa.waitForLoadState("load");
  await sayfa.waitForTimeout(bekle);
  await sayfa.screenshot({ path: path.join(CIKTI, `${ad}.png`), fullPage: tamSayfa });
  console.log("ok", ad);
}

(async () => {
  const tarayici = await chromium.launch({ channel: "chrome" });
  const bag = (opts) => tarayici.newContext({ locale: "tr-TR", colorScheme: "dark", ...opts });

  // Mağaza sahibi paneli
  const sahip = await bag({ viewport: { width: 1440, height: 900 } });
  const sp = await sahip.newPage();
  await girisYap(sp, "teknoloji@donanex.test");
  await cek(sp, "magaza-analitik", "/magaza/teknoloji-deposu/analitik", { bekle: 2000 });
  await sahip.close();

  // Müşteri
  const musteri = await bag({ viewport: { width: 1440, height: 900 } });
  const mp = await musteri.newPage();
  await girisYap(mp, "musteri@donanex.test");
  await cek(mp, "hesap-siparisler", "/hesabim/siparisler");
  await cek(mp, "hesap-guvenlik", "/hesabim/guvenlik");
  await musteri.close();

  // Telefon genişliği ve açık tema
  const telefon = await bag({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
  const tp = await telefon.newPage();
  await cek(tp, "telefon-anasayfa", "/");
  await telefon.close();
  const acik = await bag({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
  const ap = await acik.newPage();
  await cek(ap, "acik-tema-urunler", "/urunler");
  await acik.close();

  await tarayici.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
