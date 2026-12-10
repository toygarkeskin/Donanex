// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import AlertBox from "../src/components/AlertBox.vue";
import ConfirmDialog from "../src/components/ConfirmDialog.vue";
import FormField from "../src/components/FormField.vue";

const acilanlar = [];
afterEach(() => {
  while (acilanlar.length) acilanlar.pop().unmount();
  document.body.innerHTML = "";
});
const bagla = (bilesen, secenekler) => {
  const w = mount(bilesen, { attachTo: document.body, ...secenekler });
  acilanlar.push(w);
  return w;
};
const pencere = () => document.body.querySelector("[role=dialog]");
const dugme = (ad) => [...document.body.querySelectorAll("[role=dialog] button")].find((b) => b.textContent.includes(ad));
const tus = (hedef, key, ek = {}) => {
  const olay = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...ek });
  hedef.dispatchEvent(olay);
  return olay;
};

describe("AlertBox: ekran okuyucu rolü", () => {
  it("hata tonu 'alert' (hemen okunur), diğer tonlar 'status' (nazikçe duyurulur)", () => {
    expect(bagla(AlertBox, { props: { tone: "error" } }).attributes("role")).toBe("alert");
    for (const tone of ["info", "warn", "success"]) {
      expect(bagla(AlertBox, { props: { tone } }).attributes("role")).toBe("status");
    }
    expect(bagla(AlertBox).attributes("role")).toBe("status");
  });
});

describe("ConfirmDialog: erişilebilirlik", () => {
  it("pencere başlığa ve açıklamaya bağlanır; açıklama yoksa aria-describedby olmaz", () => {
    // İki pencere TEK uygulamada: kimlikler çakışmamalı (ayrı mount() ayrı uygulama sayılır, sayaç sıfırlanır).
    bagla({
      render: () =>
        h("div", [
          h(ConfirmDialog, { open: true, title: "Silinsin mi?", message: "Geri alınamaz" }),
          h(ConfirmDialog, { open: true, title: "Başka", message: "" })
        ])
    });
    const [kutu, ikinci] = document.body.querySelectorAll("[role=dialog]");
    const baslik = document.getElementById(kutu.getAttribute("aria-labelledby"));
    const aciklama = document.getElementById(kutu.getAttribute("aria-describedby"));
    expect(baslik.textContent).toBe("Silinsin mi?");
    expect(aciklama.textContent).toBe("Geri alınamaz");

    expect(ikinci.hasAttribute("aria-describedby")).toBe(false);
    expect(document.getElementById(ikinci.getAttribute("aria-labelledby")).textContent).toBe("Başka");
    expect(ikinci.getAttribute("aria-labelledby")).not.toBe(kutu.getAttribute("aria-labelledby"));
  });

  it("açılınca odak güvenli seçenek 'Vazgeç'e gider, kapanınca pencereyi açan öğeye döner", async () => {
    const acan = document.createElement("button");
    document.body.appendChild(acan);
    acan.focus();
    const w = bagla(ConfirmDialog, { props: { open: false, title: "Silinsin mi?" } });
    await w.setProps({ open: true });
    await flushPromises();
    expect(document.activeElement).toBe(dugme("Vazgeç"));
    await w.setProps({ open: false });
    await flushPromises();
    expect(document.activeElement).toBe(acan);
  });

  it("Escape iptal eder; işlem sürerken (busy) yok sayılır", async () => {
    const w = bagla(ConfirmDialog, { props: { open: true, title: "Silinsin mi?" } });
    await flushPromises();
    tus(dugme("Vazgeç"), "Escape");
    expect(w.emitted("cancel")).toHaveLength(1);

    await w.setProps({ busy: true });
    tus(pencere(), "Escape");
    expect(w.emitted("cancel")).toHaveLength(1);
  });

  it("Tab pencerenin içinde döner: sondan başa, Shift+Tab ile baştan sona", async () => {
    bagla(ConfirmDialog, { props: { open: true, title: "Silinsin mi?", confirmLabel: "Sil" } });
    await flushPromises();
    const vazgec = dugme("Vazgeç");
    const sil = dugme("Sil");

    sil.focus();
    expect(tus(sil, "Tab").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(vazgec);

    expect(tus(vazgec, "Tab", { shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(sil);

    // Ortadaki geçişe karışılmaz: Vazgeç'ten ileri Tab tarayıcının işi.
    vazgec.focus();
    expect(tus(vazgec, "Tab").defaultPrevented).toBe(false);
  });

  it("onay ve vazgeç düğmeleri eskisi gibi olay yayar", async () => {
    const w = bagla(ConfirmDialog, { props: { open: true, title: "Silinsin mi?", confirmLabel: "Sil" } });
    dugme("Sil").click();
    dugme("Vazgeç").click();
    expect(w.emitted("confirm")).toHaveLength(1);
    expect(w.emitted("cancel")).toHaveLength(1);
  });
});

describe("FormField: ipucu ve hata alana bağlanır", () => {
  const alanli = (props) =>
    bagla(FormField, { props: { label: "E-posta", id: "mail", ...props }, slots: { default: '<input id="mail" type="email" />' } });
  const girdi = (w) => w.find("#mail").element;

  it("ipucu aria-describedby ile bağlanır; hata gelince hata metnine geçer ve alan geçersiz olur", async () => {
    const w = alanli({ hint: "Size yazacağız" });
    expect(girdi(w).getAttribute("aria-describedby")).toBe("mail-ipucu");
    expect(document.getElementById("mail-ipucu").textContent).toBe("Size yazacağız");
    expect(girdi(w).hasAttribute("aria-invalid")).toBe(false);

    await w.setProps({ error: "Geçersiz e-posta" });
    expect(girdi(w).getAttribute("aria-describedby")).toBe("mail-hata");
    expect(girdi(w).getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById("mail-hata").textContent).toBe("Geçersiz e-posta");

    await w.setProps({ error: "" });
    expect(girdi(w).getAttribute("aria-describedby")).toBe("mail-ipucu");
    expect(girdi(w).hasAttribute("aria-invalid")).toBe(false);
  });

  it("ne ipucu ne hata varsa aria-describedby hiç yazılmaz", () => {
    expect(girdi(alanli({})).hasAttribute("aria-describedby")).toBe(false);
  });

  it("alanın kendi aria-describedby değeri ve kendi aria-invalid değeri korunur", async () => {
    const w = bagla(FormField, {
      props: { label: "Parola", id: "parola", hint: "En az 10 karakter" },
      slots: { default: '<input id="parola" aria-describedby="baska" aria-invalid="false" />' }
    });
    const alan = w.find("#parola").element;
    expect(alan.getAttribute("aria-describedby")).toBe("baska parola-ipucu");
    await w.setProps({ error: "Çok kısa" });
    expect(alan.getAttribute("aria-describedby")).toBe("baska parola-hata");
    expect(alan.getAttribute("aria-invalid")).toBe("false"); // yazarın değerine dokunulmaz
  });

  it("alan slotta yoksa (yalnızca etiket) hata vermez", () => {
    expect(() => bagla(FormField, { props: { label: "Boş", id: "yok", hint: "x" } })).not.toThrow();
  });
});
