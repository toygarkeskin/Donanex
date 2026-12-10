// Ekran kural testlerinin ortak yardımcıları (test dosyası değil: *.test.js değil).
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { reactive } from "vue";
import { routerKey, routeLocationKey } from "vue-router";
import { vi } from "vitest";

export function sahteYonlendirici(params = {}, query = {}) {
  const rota = reactive({ path: "/", fullPath: "/", name: "t", hash: "", query, matched: [], meta: {}, params });
  const yonlendirici = {
    currentRoute: { value: rota },
    push: vi.fn(() => Promise.resolve()), replace: vi.fn(() => Promise.resolve()), back: vi.fn(), go: vi.fn(),
    resolve: vi.fn(() => ({ href: "/x", fullPath: "/x", path: "/x" })),
    hasRoute: () => true, beforeEach: vi.fn(), afterEach: vi.fn(), options: { history: { state: {} } }
  };
  return { rota, yonlendirici };
}

const acilanlar = [];

/** Açılan ekranları kapatır (document.body içine ekli pencereler testler arası sızmasın). */
export function temizle() {
  while (acilanlar.length) acilanlar.pop().unmount();
}

/** Ekranı sahte router, pinia ve auth ile açar; { w, yonlendirici, pinia } döner. */
export async function ac(bilesen, { params = {}, query = {}, kullanici = null, once = null, props = {}, stubs = {} } = {}) {
  const pinia = createPinia();
  setActivePinia(pinia);
  if (kullanici) {
    const { useAuthStore } = await import("../src/stores/auth.js");
    const auth = useAuthStore();
    auth.user = kullanici;
    auth.ready = true;
  }
  if (once) await once(pinia);
  const { rota, yonlendirici } = sahteYonlendirici(params, query);
  const w = mount(bilesen, {
    props,
    attachTo: document.body,
    global: {
      plugins: [pinia],
      provide: { [routerKey]: yonlendirici, [routeLocationKey]: rota },
      stubs: { RouterLink: { props: ["to"], template: "<a><slot /></a>" }, OneriSeridi: true, Teleport: true, ...stubs }
    }
  });
  acilanlar.push(w);
  await flushPromises();
  return { w, yonlendirici, pinia };
}

/** İstek adresine göre yanıt veren api.get: { "/cart": {...}, "/me/loyalty": {...} } */
export function yanitla(apiMock, tablo) {
  apiMock.get.mockImplementation((yol) => {
    const anahtar = Object.keys(tablo).find((k) => yol === k || yol.startsWith(k));
    if (!anahtar) return Promise.reject(new Error(`yanıtsız istek: ${yol}`));
    const deger = tablo[anahtar];
    return deger instanceof Error ? Promise.reject(deger) : Promise.resolve(typeof deger === "function" ? deger(yol) : deger);
  });
}

export const para = (cents) => ({ cents, amount: (cents / 100).toFixed(2), currency: "TRY" });
export const hata = (mesaj, details) => Object.assign(new Error(mesaj), { details });
