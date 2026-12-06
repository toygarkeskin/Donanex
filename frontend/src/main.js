import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import router from "./router";
import { useAuthStore, connectUnauthorizedHandler } from "./stores/auth";
import { hataBildiriminiBaslat } from "./lib/hataBildirimi";
import { analitigiBaslat } from "./lib/analitik";
/*
 * Kurumsal yazı tipi Inter (Donanex Kurumsal Kimlik v1.0, s.11). Değişken
 * yazı tipi tek dosyada bütün kalınlıkları taşıyor; kendi sunucumuzdan
 * geliyor (Google Fonts değil): ziyaretçinin IP adresi üçüncü tarafa gitmiyor.
 * Lisans: SIL Open Font License 1.1.
 */
import "@fontsource-variable/inter";
import "./style.css";

const app = createApp(App);
app.use(createPinia());

// Tarayıcıdaki hatalar yönetimin "Sistem" sayfasına düşer (mesaj ve yol; kişisel veri yok).
hataBildiriminiBaslat(app);

// Jeton yenilenemediğinde oturumu temizle; router kullanıcıyı girişe yollar.
connectUnauthorizedHandler(useAuthStore());

// Ölçüm yalnızca yapılandırılmışsa VE kullanıcı kabul ederse yüklenir.
analitigiBaslat();

app.use(router);
app.mount("#app");

/*
 * Service worker.
 *
 * Yükleme BİTTİKTEN SONRA kaydediliyor: kayıt, ilk açılışta indirilecek
 * dosyalarla aynı anda yarışırsa sayfanın görünmesi gecikiyor.
 *
 * Yalnızca üretim derlemesinde. Geliştirmede service worker, Vite'ın
 * anlık güncellemesinin önüne geçip eski dosya sunabiliyor ve "neden
 * değişmedi?" diye saatler kaybettiriyor.
 */
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* kayıt başarısızsa site normal çalışmayı sürdürür */
    });
  });
}
