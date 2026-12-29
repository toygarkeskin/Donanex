// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { reactive } from "vue";
import { routerKey, routeLocationKey } from "vue-router";

/*
 * Ekran açılış testi.
 *
 * src/views ve src/layouts altındaki HER .vue dosyası iki durumda açılır:
 *   1. Veri gelmeden (API yanıtı bekleniyor): ilk çizim ve setup() çökmemeli.
 *   2. Boş veriyle (liste boş, ayrıntı yok): ekran "veri yok" durumunu çizebilmeli.
 * Gerçek ağ yok; API, router ve auth sahte. Amaç her ekranın şablonunun
 * derlendiğini ve en yaygın iki durumda hata fırlatmadığını sınamak. Ekranların
 * iş kuralları ayrı hedefli testlerde (ekranEtkilesim.test.js).
 */

const durum = { mod: "bekle" };
const BOS_YANIT = { items: [], total: 0, page: 1, pages: 1, data: [] };

/*
 * "Şekilli" yanıt: hangi alana bakılırsa bakılsın bir değer döner. Dizi
 * yöntemleri ve length boş bir diziden gelir (v-for hiçbir şey çizmez), metne
 * çevrilince "", sayıya çevrilince 0 olur, başka her alan yine böyle bir nesnedir.
 * Sunucunun sözleşmedeki NESNE şeklini bekleyen pano ve ayrıntı ekranlarının
 * şablonu ancak böyle bir yanıtla sonuna kadar çizilebilir.
 */
function sekilliYanit() {
  const bosDizi = [];
  const hedef = function () {};
  const vekil = new Proxy(hedef, {
    get(_, anahtar) {
      if (typeof anahtar === "string" && anahtar.startsWith("__v_")) return undefined; // Vue iç alanları (toRaw sonsuz döngüye girmesin)
      if (anahtar === Symbol.toPrimitive) return (ipucu) => (ipucu === "number" ? 0 : "");
      if (anahtar === "toString" || anahtar === "toJSON") return () => "";
      if (anahtar === "valueOf") return () => 0;
      if (anahtar === "then") return undefined; // await edilince nesne gibi davransın
      if (anahtar === "length") return 0;
      if (anahtar === Symbol.iterator || (typeof anahtar === "string" && anahtar in Array.prototype)) {
        const alan = bosDizi[anahtar];
        return typeof alan === "function" ? alan.bind(bosDizi) : alan;
      }
      return sekilliYanit();
    },
    has: () => true,
    apply: () => sekilliYanit()
  });
  return vekil;
}

vi.mock("../src/lib/api", async (orijinal) => {
  const gercek = await orijinal();
  const cagri = vi.fn(() => (durum.mod === "bekle" ? new Promise(() => {}) : Promise.resolve(durum.mod === "sekilli" ? sekilliYanit() : BOS_YANIT)));
  const api = Object.assign(cagri, {
    get: cagri, post: cagri, put: cagri, patch: cagri, delete: cagri,
    download: vi.fn(() => Promise.resolve())
  });
  return { ...gercek, api, refreshAccessToken: vi.fn(() => Promise.resolve(null)), oturumIziVar: () => false };
});

const ekranlar = import.meta.glob(["../src/views/**/*.vue", "../src/layouts/*.vue"]);
const adlar = Object.keys(ekranlar).sort();

/*
 * Sunucunun sözleşmedeki NESNE şeklini bekleyen pano ve ayrıntı ekranları
 * (ör. analitik özeti { revenue, ... }, sipariş { fullName, ... }). Genel "boş"
 * yanıt bu şekle uymaz; böyle bir yanıt gerçekte gelmez, bu yüzden bu ekranlar
 * yalnızca "veri beklenirken" durumunda sınanır.
 */
const SEKIL_BEKLEYEN = new Set([
  "../src/views/account/OrderDetailView.vue",
  "../src/views/account/SecurityView.vue",
  "../src/views/account/SettingsView.vue",
  "../src/views/admin/AnalyticsView.vue",
  "../src/views/admin/HeaderMenuView.vue",
  "../src/views/admin/MaintenanceView.vue",
  "../src/views/admin/NewYearView.vue",
  "../src/views/admin/OrderDetailView.vue",
  "../src/views/admin/ReconciliationView.vue",
  "../src/views/admin/RiskView.vue",
  "../src/views/admin/SecurityView.vue",
  "../src/views/admin/SiteSettingsView.vue",
  "../src/views/admin/SystemView.vue",
  "../src/views/store/AnalyticsView.vue",
  "../src/views/store/OrderDetailView.vue",
  "../src/views/store/ReconciliationView.vue"
]);

function sahteYonlendirici() {
  const rota = reactive({
    path: "/", fullPath: "/", name: "test", hash: "", query: {}, matched: [], meta: {},
    // Her yol parametresi (storeSlug, orderNo, ...) geçerli bir değer döner.
    params: new Proxy({}, { get: (_, anahtar) => (typeof anahtar === "string" ? "ornek" : undefined) })
  });
  const yonlendirici = {
    currentRoute: { value: rota },
    push: vi.fn(() => Promise.resolve()), replace: vi.fn(() => Promise.resolve()),
    back: vi.fn(), go: vi.fn(),
    resolve: vi.fn((to) => ({ href: typeof to === "string" ? to : "/ornek", fullPath: "/ornek", path: "/ornek", name: "test" })),
    hasRoute: () => true, beforeEach: vi.fn(), afterEach: vi.fn(),
    options: { history: { state: {} } }
  };
  return { rota, yonlendirici };
}

let hatalar;
async function ac(yukle) {
  const modul = (await yukle()).default;
  const pinia = createPinia();
  setActivePinia(pinia);
  const { rota, yonlendirici } = sahteYonlendirici();
  const w = mount(modul, {
    global: {
      plugins: [pinia],
      provide: { [routerKey]: yonlendirici, [routeLocationKey]: rota },
      stubs: { RouterLink: { props: ["to"], template: "<a><slot /></a>" }, RouterView: true, Teleport: true, Transition: false, TransitionGroup: false },
      config: { errorHandler: (e) => hatalar.push(e) }
    }
  });
  await flushPromises();
  return w;
}

beforeEach(() => {
  hatalar = [];
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  window.scrollTo = () => {};
  setActivePinia(createPinia());
});
afterEach(() => vi.restoreAllMocks());

describe("ekran sayısı", () => {
  it("ekranlar bulundu (glob bozulmamış)", () => {
    expect(adlar.length).toBeGreaterThan(60);
  });
});

for (const mod of ["bekle", "bos", "sekilli"]) {
  describe(`ekran açılışı: ${{ bekle: "veri beklenirken", bos: "boş veriyle", sekilli: "dolu (şekilli) veriyle" }[mod]}`, () => {
    it.each(adlar)("%s", async (ad) => {
      if (mod === "bos" && SEKIL_BEKLEYEN.has(ad)) return;
      durum.mod = mod;
      const w = await ac(ekranlar[ad]);
      expect(hatalar, hatalar.map((e) => e?.message).join(" | ")).toEqual([]);
      expect(w.html().length).toBeGreaterThan(0);
      w.unmount();
    });
  });
}
