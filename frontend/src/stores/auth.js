import { tazele } from "../lib/tarayiciBildirimi";
import { defineStore } from "pinia";
import { api, setAccessToken, refreshAccessToken, setUnauthorizedHandler, oturumIziVar } from "../lib/api";
import { startLogin } from "../lib/oauth";
import { useBildirimStore } from "./bildirim";

/**
 * Oturum durumu.
 *
 * Erişim jetonu yalnızca bellekte tutulur. Sayfa yenilendiğinde jeton kaybolur
 * ama HttpOnly yenileme çerezi durduğu için "sessiz giriş" ile hemen geri alınır;
 * kullanıcı tekrar parola girmez.
 */
export const useAuthStore = defineStore("auth", {
  state: () => ({
    user: null,
    ready: false,
    restoring: false
  }),

  getters: {
    isSignedIn: (state) => Boolean(state.user),
    /** Parolasız tanıtım hesabı: salt okunur, kural sunucuda. */
    isDemo: (state) => state.user?.isDemo === true,
    isSystemAdmin: (state) => state.user?.isSystemAdmin === true,
    roles: (state) => state.user?.roles ?? [],
    /** Vitrin içeriğini hazırlayan rol: yönetim panelinin yalnız içerik sayfalarını açar. */
    isContentEditor: (state) => state.user?.isSystemAdmin !== true && (state.user?.roles ?? []).includes("CONTENT_EDITOR"),
    /** İçeriği yayına alma (content:publish) yalnız sistem yöneticisindedir; sunucu ayrıca denetler. */
    canPublish: (state) => state.user?.isSystemAdmin === true,
    /** Kişinin yönetim panelinde açılacak ilk sayfası; paneli yoksa null. */
    adminHome() {
      if (this.isSystemAdmin) return "admin-dashboard";
      return this.isContentEditor ? "admin-banners" : null;
    },
    /** Kişinin yetkili olduğu mağazalar; panel menüsü buna göre kurulur. */
    stores: (state) => state.user?.stores ?? [],
    hasStorePanel: (state) => (state.user?.stores ?? []).length > 0,
    displayName: (state) => state.user?.fullName ?? ""
  },

  actions: {
    /** Uygulama açılışında bir kez: jetonu tazele, kullanıcıyı yükle. */
    async restore() {
      if (this.ready || this.restoring) return;
      this.restoring = true;
      try {
        // Bu tarayıcıda hiç giriş yapılmadıysa sunucuya sormaya gerek yok.
        const token = oturumIziVar() ? await refreshAccessToken() : null;
        if (token) await this.loadUser();
      } finally {
        this.restoring = false;
        this.ready = true;
      }
    },

    /*
     * Kullanıcı yüklenince bildirim akışı da kurulur.
     *
     * Burada, girişin iki ayrı yolunda değil: oturum ya formla kuruluyor
     * (completeSignIn) ya da sayfa yenilendikten sonra sessizce geri
     * alınıyor (restore). İkisi de buraya uğruyor, bu yüzden akışı kurmanın
     * tek doğru yeri bu.
     */
    async loadUser() {
      try {
        this.user = await api.get("/me");
        useBildirimStore().baslat();
        void tazele(this.user.id);
      } catch {
        this.user = null;
      }
    },

    /** Giriş formundan dönen jeton. */
    async completeSignIn(accessToken) {
      setAccessToken(accessToken);
      await this.loadUser();
    },

    async signOut() {
      await api.post("/auth/sign-out", {}).catch(() => {});
      setAccessToken(null);
      this.user = null;
      // Açık bildirim bağlantısı kapanmalı: aksi halde çıkış yapmış bir
      // tarayıcı sekmesi jetonu olmadan yeniden bağlanmayı denemeyi sürdürür.
      useBildirimStore().durdur();
    },

    /** Oturum düşerse durumu temizle; yönlendirmeyi router halleder. */
    clear() {
      setAccessToken(null);
      this.user = null;
      useBildirimStore().durdur();
    },

    login(returnTo) {
      return startLogin({ returnTo });
    }
  }
});

/** 401 alındığında mağaza temizlenir; main.js bir kez bağlar. */
export function connectUnauthorizedHandler(store) {
  setUnauthorizedHandler(() => store.clear());
}
