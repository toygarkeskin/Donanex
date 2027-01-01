// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock("../src/lib/api", () => ({ api }));

import { ac, durum, kapat, tazele } from "../src/lib/tarayiciBildirimi";

const ANAHTAR = "B" + "A".repeat(86);
let sub;
let pushManager;

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  sub = null;
  const yeni = () => ({
    endpoint: "https://fcm.googleapis.com/x",
    toJSON: () => ({ endpoint: "https://fcm.googleapis.com/x", keys: {} }),
    unsubscribe: vi.fn(async () => { sub = null; })
  });
  pushManager = { getSubscription: vi.fn(async () => sub), subscribe: vi.fn(async () => (sub = yeni())) };
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { getRegistration: async () => ({ pushManager }) } });
  window.PushManager = class {};
  window.Notification = { permission: "granted", requestPermission: vi.fn(async () => "granted") };
  api.get.mockResolvedValue({ publicKey: ANAHTAR });
  api.put.mockResolvedValue({ message: "açıldı" });
  api.delete.mockResolvedValue({ message: "kapatıldı" });
});

describe("tarayıcı bildirimi", () => {
  it("sunucuda anahtar yoksa ya da tarayıcı desteklemiyorsa seçenek yok", async () => {
    api.get.mockResolvedValue({ publicKey: null });
    expect(await durum("k1")).toBe("yok");
    delete window.PushManager;
    expect(await durum("k1")).toBe("yok");
  });

  it("açılır, kapanır; kapanınca sunucudan ve tarayıcıdan silinir", async () => {
    expect(await durum("k1")).toBe("kapali");
    await ac("k1");
    expect(api.put).toHaveBeenCalledWith("/me/push", { subscription: { endpoint: "https://fcm.googleapis.com/x", keys: {} } });
    expect(await durum("k1")).toBe("acik");
    await kapat();
    expect(api.delete).toHaveBeenCalledWith("/me/push", { body: { endpoint: "https://fcm.googleapis.com/x" } });
    expect(sub).toBeNull();
    expect(await durum("k1")).toBe("kapali");
  });

  it("izin verilmezse abone olunmaz, engelliyse öyle gösterilir", async () => {
    window.Notification.requestPermission.mockResolvedValue("denied");
    await expect(ac("k1")).rejects.toThrow(/izin vermedi/);
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    window.Notification.permission = "denied";
    expect(await durum("k1")).toBe("engelli");
  });

  it("girişte yalnızca açan kişinin aboneliği yenilenir; izin sormaz", async () => {
    await ac("k1");
    api.put.mockClear();
    window.Notification.requestPermission.mockClear();
    await tazele("k2");
    expect(api.put).not.toHaveBeenCalled();
    expect(await durum("k2")).toBe("kapali");
    await tazele("k1");
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(window.Notification.requestPermission).not.toHaveBeenCalled();
  });

  it("sunucu anahtarı değiştiyse eski abonelik bırakılıp yenisi alınır", async () => {
    await ac("k1");
    const eski = sub;
    pushManager.subscribe.mockRejectedValueOnce(Object.assign(new Error("x"), { name: "InvalidStateError" }));
    await tazele("k1");
    expect(eski.unsubscribe).toHaveBeenCalled();
    expect(api.put).toHaveBeenCalledTimes(2);
  });
});

describe("service worker", () => {
  const dinleyiciler = {};
  const registration = { showNotification: vi.fn(async () => {}) };
  const clients = { matchAll: vi.fn(async () => []), openWindow: vi.fn(async () => {}) };
  const self = {
    addEventListener: (ad, f) => { (dinleyiciler[ad] ??= []).push(f); },
    registration, clients, location: { origin: "https://donanex.test" }, skipWaiting() {}
  };
  new Function("self", "caches", "fetch", readFileSync("public/sw.js", "utf8"))(self, {}, () => {});
  const calistir = async (ad, olay) => {
    const bekle = [];
    dinleyiciler[ad].forEach((f) => f({ waitUntil: (p) => bekle.push(p), ...olay }));
    await Promise.all(bekle);
  };

  it("gelen içeriği gösterir, okunamayanda genel başlık kullanır", async () => {
    await calistir("push", { data: { json: () => ({ id: "1", title: "Kargoda", body: "Yolda", url: "/x" }) } });
    expect(registration.showNotification).toHaveBeenLastCalledWith("Kargoda", { body: "Yolda", tag: "1", data: { url: "/x" } });
    await calistir("push", { data: { json: () => { throw new Error("bozuk"); } } });
    expect(registration.showNotification.mock.lastCall[0]).toBe("Donanex");
  });

  it("tıklayınca yalnızca sitenin kendi sayfası açılır", async () => {
    const tikla = (url) => calistir("notificationclick", { notification: { close() {}, data: { url } } });
    await tikla("/hesabim");
    expect(clients.openWindow).toHaveBeenLastCalledWith("https://donanex.test/hesabim");
    await tikla("https://baska.test/x");
    expect(clients.openWindow).toHaveBeenLastCalledWith("https://donanex.test");
  });
});
