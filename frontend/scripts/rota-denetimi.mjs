/*
 * Rota denetimi (CI'da derlemeden sonra çalışır).
 *
 * Neden var: vue-router yol kalıbındaki bir sözdizimi hatası derlemede
 * yakalanmıyor, uygulama tarayıcıda açılırken bütünüyle çöküyor (karar 95'te
 * "(?:...)" grubu boş sayfaya yol açtı). Ayrıca nginx yalnız bilinen üst
 * düzey adresleri index.html'e düşürüyor; yeni üst düzey rota oraya
 * eklenmezse sayfa 404 durum koduyla gidiyor.
 *
 * 1. router/index.js'teki her `path: "..."` vue-router'ın kendi eşleyicisiyle
 *    derlenir; geçersiz kalıp hata verir.
 * 2. Vitrin düzeninin altındaki her üst düzey adres nginx listesinde olmalı.
 */
import { readFileSync } from "node:fs";
import { createRouterMatcher } from "vue-router";

const kok = new URL("..", import.meta.url);
const router = readFileSync(new URL("src/router/index.js", kok), "utf8");
const nginx = readFileSync(new URL("nginx/default.conf", kok), "utf8");

const hatalar = [];
const yollar = [...router.matchAll(/\bpath:\s*"([^"]*)"/g)].map((m) => m[1]);
if (yollar.length < 20) hatalar.push(`Beklenenden az rota bulundu (${yollar.length}); denetim kalıbı bozulmuş olabilir.`);

for (const yol of yollar) {
  try {
    createRouterMatcher([{ path: yol.startsWith("/") ? yol : `/${yol}`, component: {} }], {});
  } catch (e) {
    hatalar.push(`Geçersiz rota kalıbı "${yol}": ${e.message}`);
  }
}

// nginx @spa listesi: "if ($uri ~ ^/(a|b|c)(/|$))"
const liste = nginx.match(/\$uri ~ \^\/\(([^)]+)\)\(\/\|\$\)/);
if (!liste) {
  hatalar.push("nginx bilinen adres listesi bulunamadı.");
} else {
  const bilinen = new Set(liste[1].split("|"));
  /*
   * Üst düzey adresler: path "/" olan düzenlerin (vitrin, sade) DOĞRUDAN
   * çocukları ve "/magaza", "/yonetim" gibi kökler. Doğrudan çocuk, bloğun
   * en sığ girintisindeki kayıttır ("{ path:" satırı ya da "{" altındaki
   * "path:" satırı); /hesabim altındaki "siparisler" gibi torunlar sayılmaz.
   */
  const satirlar = router.split(/\r?\n/);
  const ustDuzey = new Set();
  let blok = null;
  const bloklar = [];
  satirlar.forEach((satir) => {
    const kok = satir.match(/^\s*(?:\{\s*)?path:\s*"\/([^"]*)"/);
    if (kok) {
      if (kok[1] === "") bloklar.push((blok = []));
      else {
        blok = null;
        const ilk = kok[1].split("/")[0];
        if (/^[a-z][a-z-]*$/.test(ilk)) ustDuzey.add(ilk);
      }
      return;
    }
    const cocuk = satir.match(/^(\s*)(\{\s*)?path:\s*"([^"/:][^"]*)"/);
    if (blok && cocuk) blok.push({ girinti: cocuk[1].length - (cocuk[2] ? 0 : 2), yol: cocuk[3] });
  });
  for (const b of bloklar) {
    const sig = Math.min(...b.map((c) => c.girinti));
    for (const c of b) if (c.girinti === sig) ustDuzey.add(c.yol.split("/")[0]);
  }
  for (const parca of ustDuzey) {
    if (!bilinen.has(parca)) hatalar.push(`"/${parca}" nginx bilinen adres listesinde yok (frontend/nginx/default.conf): sayfa 404 durum koduyla gider.`);
  }
}

if (hatalar.length) {
  console.error("Rota denetimi başarısız:\n- " + hatalar.join("\n- "));
  process.exit(1);
}
console.log(`Rota denetimi: ${yollar.length} rota geçerli, nginx listesi tam.`);
