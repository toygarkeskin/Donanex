// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import AlertBox from "../src/components/AlertBox.vue";
import StatusBadge from "../src/components/StatusBadge.vue";
import PaginationBar from "../src/components/PaginationBar.vue";
import EmptyState from "../src/components/EmptyState.vue";
import ConfirmDialog from "../src/components/ConfirmDialog.vue";
import FormField from "../src/components/FormField.vue";
import YildizPuan from "../src/components/YildizPuan.vue";
import { ORDER_STATUS } from "../src/lib/format.js";

describe("AlertBox", () => {
  it("başlık ve içeriği çizer, bilinmeyen tonda info'ya düşer", () => {
    const w = mount(AlertBox, { props: { tone: "yok", title: "Dikkat" }, slots: { default: "Gövde" } });
    expect(w.text()).toContain("Dikkat");
    expect(w.text()).toContain("Gövde");
    expect(w.classes().join(" ")).toContain("bg-brand-50");
  });

  it("başlık yoksa başlık satırı çizilmez", () => {
    expect(mount(AlertBox).find("p").exists()).toBe(false);
  });
});

describe("StatusBadge", () => {
  it("duruma göre etiket ve renk verir", () => {
    const w = mount(StatusBadge, { props: { map: ORDER_STATUS, value: "paid" } });
    expect(w.text()).toBe("Ödendi");
    expect(w.classes().join(" ")).toContain("bg-brand-50");
  });

  it("bilinmeyen durumu ham haliyle, nötr renkte gösterir", () => {
    const w = mount(StatusBadge, { props: { map: ORDER_STATUS, value: "yeni_durum" } });
    expect(w.text()).toBe("yeni_durum");
    expect(w.classes().join(" ")).toContain("bg-ink-100");
  });
});

describe("PaginationBar", () => {
  it("kayıt yoksa hiçbir şey çizmez", () => {
    expect(mount(PaginationBar, { props: { total: 0 } }).find("nav").exists()).toBe(false);
  });

  it("ilk sayfada Önceki, son sayfada Sonraki kapalıdır", () => {
    const ilk = mount(PaginationBar, { props: { page: 1, pages: 3, total: 30 } });
    const [onceki, sonraki] = ilk.findAll("button");
    expect(onceki.attributes("disabled")).toBeDefined();
    expect(sonraki.attributes("disabled")).toBeUndefined();
    const son = mount(PaginationBar, { props: { page: 3, pages: 3, total: 30 } });
    expect(son.findAll("button")[1].attributes("disabled")).toBeDefined();
  });

  it("sayfa değiştirme olayını yalnızca geçerli aralıkta yayar", async () => {
    const w = mount(PaginationBar, { props: { page: 2, pages: 3, total: 30 } });
    await w.findAll("button")[1].trigger("click");
    await w.findAll("button")[0].trigger("click");
    expect(w.emitted("change")).toEqual([[3], [1]]);
    expect(w.text()).toContain("30 kayıt · sayfa 2 / 3");
  });
});

describe("EmptyState", () => {
  it("başlık etiketi seçilebilir, açıklama yalnız verilince çizilir", () => {
    const w = mount(EmptyState, { props: { title: "Ürün bulunamadı", baslikEtiketi: "h1" } });
    expect(w.find("h1").text()).toBe("Ürün bulunamadı");
    expect(w.find("p").exists()).toBe(false);
    const d = mount(EmptyState, { props: { title: "T", description: "Açıklama" } });
    expect(d.find("h3").exists()).toBe(true);
    expect(d.find("p").text()).toBe("Açıklama");
  });
});

describe("ConfirmDialog", () => {
  const bagla = (props) => mount(ConfirmDialog, { props: { title: "Silinsin mi?", ...props }, attachTo: document.body });

  it("kapalıyken çizilmez, açıkken body'ye taşınır", () => {
    const kapali = bagla({ open: false });
    expect(document.body.querySelector("[role=dialog]")).toBeNull();
    kapali.unmount();
    const acik = bagla({ open: true, message: "Geri alınamaz" });
    expect(document.body.querySelector("[role=dialog]").textContent).toContain("Geri alınamaz");
    acik.unmount();
  });

  it("onay ve vazgeç olaylarını yayar; meşgulken düğmeler kapanır", async () => {
    const w = bagla({ open: true, confirmLabel: "Sil" });
    const dugmeler = document.body.querySelectorAll("button");
    dugmeler[1].click();
    dugmeler[0].click();
    expect(w.emitted("confirm")).toHaveLength(1);
    expect(w.emitted("cancel")).toHaveLength(1);
    await w.setProps({ busy: true });
    const meshgul = [...document.body.querySelectorAll("button")];
    expect(meshgul.every((b) => b.disabled)).toBe(true);
    expect(meshgul[1].textContent).toContain("İşleniyor");
    w.unmount();
  });
});

describe("FormField", () => {
  it("etiketi alana bağlar; hata varken ipucunu gizler", () => {
    const w = mount(FormField, { props: { label: "E-posta", id: "mail", hint: "ipucu", required: true } });
    expect(w.find("label").attributes("for")).toBe("mail");
    expect(w.text()).toContain("ipucu");
    expect(w.find("[aria-hidden=true]").text()).toBe("*");
    return w.setProps({ error: "Geçersiz" }).then(() => {
      expect(w.text()).not.toContain("ipucu");
      expect(w.find("[role=alert]").text()).toBe("Geçersiz");
    });
  });
});

describe("YildizPuan", () => {
  it("kesirli puanı kısmi doluluk olarak çizer ve erişilebilir etiket verir", () => {
    const w = mount(YildizPuan, { props: { puan: 4.3 } });
    const genislikler = w.findAll("span.overflow-hidden").map((s) => s.attributes("style"));
    expect(genislikler).toEqual(["width: 100%;", "width: 100%;", "width: 100%;", "width: 100%;", "width: 30%;"]);
    expect(w.attributes("aria-label")).toContain("4,3");
  });

  it("aralık dışı puanı kırpar", () => {
    const w = mount(YildizPuan, { props: { puan: 9 } });
    expect(w.findAll("span.overflow-hidden").every((s) => s.attributes("style") === "width: 100%;")).toBe(true);
    const sifir = mount(YildizPuan, { props: { puan: -2 } });
    expect(sifir.findAll("span.overflow-hidden").every((s) => s.attributes("style") === "width: 0%;")).toBe(true);
  });
});
