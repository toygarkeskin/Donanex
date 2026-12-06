import { ref, computed } from "vue";

/**
 * Çerez ve ölçüm tercihi.
 *
 * İLKE: Zorunlu olmayan hiçbir şey (analitik) kullanıcı AÇIKÇA kabul etmeden
 * yüklenmez. Varsayılan "kabul edilmedi"dir; karar verilmemiş olmak da
 * "hayır" demektir. Reddetmek kabul etmek kadar tek tıktır.
 *
 * Ölçüm kimliği koda yazılı DEĞİL, derleme ortamından gelir
 * (VITE_ANALITIK_ALAN). Verilmemişse analitik hiç var olmaz: bant da
 * çıkmaz, çünkü kullanıcıya sorulacak bir şey yoktur.
 *
 * Tercih tarayıcının yerel belleğinde durur (çerez DEĞİL) ve yalnızca
 * "analitik evet/hayır" bilgisini taşır. Sürüm numarası: kapsam değişirse
 * (yeni bir ölçüm aracı eklenirse) eski onay geçersiz sayılır ve yeniden sorulur.
 */

const ANAHTAR = "donanex-cerez-tercihi";
const SURUM = 1;

/** Ölçüm yapılandırılmış mı? Hayırsa bant ve ölçüm kodu hiç devreye girmez. */
export const analitikYapilandirildi = Boolean(String(import.meta.env.VITE_ANALITIK_ALAN || "").trim());

function oku() {
  try {
    const ham = JSON.parse(localStorage.getItem(ANAHTAR) || "null");
    if (ham && ham.surum === SURUM && typeof ham.analitik === "boolean") return ham;
  } catch {
    /* bozuk ya da erişilemeyen kayıt: karar verilmemiş say */
  }
  return null;
}

const kayit = ref(oku());
/** Kullanıcı "tercihleri değiştir"e bastığında bant yeniden açılır. */
const panelAcik = ref(false);

/** Analitik yalnızca açık onayla çalışır. */
export const analitikIzni = computed(() => analitikYapilandirildi && kayit.value?.analitik === true);

/** Karar verilmemişse ya da kullanıcı tercihleri açtıysa bant görünür. */
export const bantGorunur = computed(() => analitikYapilandirildi && (kayit.value === null || panelAcik.value));
export const kararVerildi = computed(() => kayit.value !== null);
export const mevcutTercih = computed(() => kayit.value?.analitik === true);

export function tercihiKaydet(analitik) {
  const yeni = { surum: SURUM, analitik: Boolean(analitik), tarih: new Date().toISOString() };
  try {
    localStorage.setItem(ANAHTAR, JSON.stringify(yeni));
  } catch {
    /* yazılamazsa bu oturumda geçerli kalır; sonraki ziyarette yeniden sorulur */
  }
  kayit.value = yeni;
  panelAcik.value = false;
}

export const tercihPaneliniAc = () => {
  panelAcik.value = true;
};
export const tercihPaneliniKapat = () => {
  panelAcik.value = false;
};
