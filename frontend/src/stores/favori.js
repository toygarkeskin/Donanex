import { defineStore } from "pinia";
import { api } from "../lib/api";
import { useAuthStore } from "./auth";
import { useToastStore } from "./toast";

/**
 * Favoriler.
 *
 * Liste SUNUCUDA durur (hesaba bağlı); burada yalnızca kalplerin dolu mu boş mu
 * çizileceği için ürün kimlikleri tutulur. Giriş yoksa liste boştur ve kalbe
 * basınca kullanıcı girişe yönlendirilir, giriş sonrası aynı sayfaya döner.
 */
export const useFavoriStore = defineStore("favori", {
  state: () => ({ ids: [], loaded: false, busy: [] }),

  getters: {
    has: (state) => (id) => state.ids.includes(id)
  },

  actions: {
    async load() {
      const auth = useAuthStore();
      if (!auth.isSignedIn) return this.clear();
      try {
        const { items } = await api.get("/me/favorites");
        this.ids = items.map((u) => u.id);
        this.loaded = true;
      } catch {
        // Liste okunamazsa kalpler boş görünür; kalbe basınca sunucu yine doğru davranır.
      }
    },

    clear() {
      this.ids = [];
      this.loaded = false;
    },

    /** Kalbe basma: dolu ise çıkarır, boş ise ekler. Girişsizse girişe gönderir. */
    async toggle(id, donus) {
      const auth = useAuthStore();
      const toast = useToastStore();
      if (!auth.isSignedIn) return auth.login(donus);
      if (this.busy.includes(id)) return;
      this.busy.push(id);
      const vardi = this.has(id);
      try {
        if (vardi) {
          await api.delete(`/me/favorites/${id}`);
          this.ids = this.ids.filter((x) => x !== id);
        } else {
          await api.put(`/me/favorites/${id}`, {});
          this.ids = [...this.ids, id];
          toast.success("Favorilere eklendi.");
        }
      } catch (error) {
        toast.error(error.message);
      } finally {
        this.busy = this.busy.filter((x) => x !== id);
      }
    }
  }
});
