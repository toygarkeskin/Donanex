import { ref } from "vue";
import { api } from "./api";

/*
 * Yılbaşı görünümü: panelde açıksa { message, snow }, değilse null (Yönetim → Yılbaşı görünümü).
 * Bitiş gününü sunucu denetler; süresi dolunca kayıt vitrine hiç gelmez.
 */
export const yilbasiAyari = ref(null);

/** Ziyaretçi hareketli süsleri durdurdu mu. Yalnızca bellekte: cihaza bir şey yazılmaz. */
export const susDurdu = ref(false);

export async function yilbasiYukle() {
  try {
    const { data } = await api.get("/site-settings/newyear");
    yilbasiAyari.value = typeof data?.message === "string" ? { message: data.message, snow: data.snow === true } : null;
  } catch {
    // Geçici bağlantı hatasında görünüm yanıp sönmesin: son bilinen durum kalır.
  }
}
