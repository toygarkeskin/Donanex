import { watch } from "vue";
import { analitikIzni } from "./cerezTercihi";

/**
 * Gizlilik dostu ölçüm (Plausible uyumlu): çerez yazmaz, kişisel tanımlayıcı
 * toplamaz. Yine de YALNIZCA kullanıcı kabul ederse yüklenir.
 *
 * Gerekli ortam değişkenleri (derleme zamanı):
 *   VITE_ANALITIK_ALAN   Ölçülen alan adı (örn. "donanex.example"). Yoksa hiçbir şey yüklenmez.
 *   VITE_ANALITIK_BETIK  İsteğe bağlı betik adresi; yoksa Plausible'ın barındırılan betiği.
 *                        Yalnızca https:// kabul edilir.
 *
 * ÖNEMLİ — CSP: frontend/nginx/default.conf "script-src 'self'" ve
 * "connect-src 'self'" diyor; betik adresi ve olay uç noktası oraya
 * eklenmeden tarayıcı betiği engeller. Bu bilinçli: analitik hizmeti
 * seçilip alan adı belli olunca CSP o tek adresle genişletilmeli
 * (bkz. docs/features/seo.md, "Analitik açma").
 *
 * Kabul geri alınırsa betik sayfadan kaldırılır; ancak çalışmış betiğin
 * belleğini boşaltmak için sayfa yenilemesi gerekir, bu yüzden geri alma
 * bir sonraki yüklemede tam etki eder.
 */

const BETIK_ID = "analitik-betigi";

function betikAdresi() {
  const ayar = String(import.meta.env.VITE_ANALITIK_BETIK || "https://plausible.io/js/script.js");
  try {
    const url = new URL(ayar);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function yukle() {
  if (document.getElementById(BETIK_ID)) return;
  const adres = betikAdresi();
  const alan = String(import.meta.env.VITE_ANALITIK_ALAN || "").trim();
  if (!adres || !alan) return;
  const betik = document.createElement("script");
  betik.id = BETIK_ID;
  betik.defer = true;
  betik.src = adres;
  betik.dataset.domain = alan;
  document.head.appendChild(betik);
}

function kaldir() {
  document.getElementById(BETIK_ID)?.remove();
}

/** Uygulama açılırken bir kez çağrılır; onay değiştikçe betiği ekler/çıkarır. */
export function analitigiBaslat() {
  watch(analitikIzni, (izin) => (izin ? yukle() : kaldir()), { immediate: true });
}
