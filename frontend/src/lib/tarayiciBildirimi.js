import { api } from "./api";

/*
 * Tarayıcı bildirimi (Web Push): site kapalıyken de gelir.
 *
 * Abonelik oturuma bağlıdır; aynı kişi yeniden girdiğinde sessizce
 * yenilenir. İz (localStorage) kişinin numarasını tutar: ortak bilgisayarda
 * ikinci kişi, birincinin açtığı bildirimi kendiliğinden almaz.
 */
const IZ = "dnx_tarayici_bildirimi";

const iz = {
  oku: () => { try { return localStorage.getItem(IZ); } catch { return null; } },
  yaz: (id) => { try { localStorage.setItem(IZ, id); } catch { /* gizli pencere: yalnızca otomatik yenileme olmaz */ } },
  sil: () => { try { localStorage.removeItem(IZ); } catch { /* yok */ } }
};

export const desteklenir = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const kayitliWorker = async () => (await navigator.serviceWorker.getRegistration()) ?? null;

const sunucuAnahtari = async () => (await api.get("/me/push")).publicKey;

function anahtarBaytlari(base64url) {
  const metin = atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(metin, (h) => h.charCodeAt(0));
}

async function abonelik() {
  return (await (await kayitliWorker())?.pushManager.getSubscription()) ?? null;
}

/** "yok": tarayıcı ya da site desteklemiyor · "engelli" · "acik" · "kapali" */
export async function durum(kullaniciId) {
  if (!desteklenir() || !(await kayitliWorker()) || !(await sunucuAnahtari())) return "yok";
  if (Notification.permission === "denied") return "engelli";
  return iz.oku() === kullaniciId && (await abonelik()) ? "acik" : "kapali";
}

async function kaydet(publicKey, kullaniciId) {
  const worker = await kayitliWorker();
  if (!worker) throw new Error("Bildirim şu an açılamıyor. Sayfayı yenileyip yeniden deneyin.");
  const secenek = { userVisibleOnly: true, applicationServerKey: anahtarBaytlari(publicKey) };
  let sub;
  try {
    sub = await worker.pushManager.subscribe(secenek);
  } catch (e) {
    // Sunucu anahtarı değişmiş: eski abonelik bırakılmadan yenisi alınamaz.
    if (e?.name !== "InvalidStateError") throw e;
    await (await worker.pushManager.getSubscription())?.unsubscribe();
    sub = await worker.pushManager.subscribe(secenek);
  }
  const sonuc = await api.put("/me/push", { subscription: sub.toJSON() });
  iz.yaz(kullaniciId);
  return sonuc;
}

export async function ac(kullaniciId) {
  // İzin ilk iş istenir: Safari ve Firefox bunu yalnızca tıklamanın hemen ardından kabul eder.
  if ((await Notification.requestPermission()) !== "granted") {
    throw new Error("Tarayıcı bildirimlere izin vermedi. İzni tarayıcının site ayarlarından açabilirsiniz.");
  }
  return kaydet(await sunucuAnahtari(), kullaniciId);
}

export async function kapat() {
  const sub = await abonelik();
  const sonuc = await api.delete("/me/push", { body: { endpoint: sub?.endpoint } });
  await sub?.unsubscribe();
  iz.sil();
  return sonuc;
}

/** Girişten sonra: bu kişi bu tarayıcıda açtıysa aboneliği yeni oturuma bağlar. Hata sessizdir. */
export async function tazele(kullaniciId) {
  try {
    if (!desteklenir() || iz.oku() !== kullaniciId || Notification.permission !== "granted") return;
    const publicKey = await sunucuAnahtari();
    if (publicKey) await kaydet(publicKey, kullaniciId);
  } catch { /* bir sonraki açılışta yeniden denenir */ }
}
