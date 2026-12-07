import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";

/**
 * Geliştirme sunucusu API'yi doğrudan backend'e yönlendirir (docker-compose.dev.yml
 * ile açılan 8095 portu). Üretimde aynı yönlendirmeyi nginx yapar, bu yüzden
 * uygulama her iki ortamda da "/api" ile konuşur ve adres bilmesi gerekmez.
 */
const BACKEND = process.env.DEV_API_ORIGIN || "http://127.0.0.1:8095";

/**
 * Paylaşım önizlemesindeki görsel adresi MUTLAK olmalı (WhatsApp, LinkedIn,
 * Facebook göreli adresi çözmüyor) ve bu robotlar JS çalıştırmıyor; adres
 * index.html'e derlemede yazılıyor. VITE_SITE_URL (= PUBLIC_URL) yoksa
 * göreli adres kalır (yerel geliştirme).
 */
function siteKokuEkle() {
  const kok = String(process.env.VITE_SITE_URL || "").replace(/\/+$/, "");
  return {
    name: "donanex-site-koku",
    transformIndexHtml: (html) => html.replaceAll("__SITE_KOKU__", kok)
  };
}

export default defineConfig({
  plugins: [vue(), tailwindcss(), siteKokuEkle()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: BACKEND, changeOrigin: false },
      "/oauth": { target: BACKEND, changeOrigin: false },
      "/.well-known": { target: BACKEND, changeOrigin: false },
      // Yüklenen ürün görselleri. Bu yol "/api" ağacının dışında; listede
      // olmadığı için geliştirme sunucusu isteği SPA'ya yutturuyor ve
      // index.html döndürüyordu — yani yerelde hiçbir yüklenmiş ürün
      // görseli görünmüyordu. Üretimde aynı yönlendirmeyi nginx yapıyor.
      "/yuklenen": { target: BACKEND, changeOrigin: false }
    }
  },
  build: {
    // Kaynak haritaları üretim paketine girmez.
    sourcemap: false,
    chunkSizeWarningLimit: 700
  }
});
