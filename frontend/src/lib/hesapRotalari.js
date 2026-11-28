import { computed } from "vue";
import { useRoute } from "vue-router";

/**
 * Kişisel "Ayarlar" ve "Güvenlik" sayfalarının adresi, bulunulan panele göre.
 *
 * Aynı sayfalar üç yerde açılıyor: müşterinin Hesabım bölümünde, mağaza
 * panelinde ve yönetim panelinde. Panelde açılınca panelin kenar menüsü
 * yerinde kalıyor; kullanıcı ayarını değiştirmek için panelden çıkmıyor.
 */
export function useHesapRotalari() {
  const route = useRoute();
  return computed(() => {
    const panel = route.meta?.panel;
    if (panel === "admin") {
      return { ayarlar: { name: "admin-account-settings" }, guvenlik: { name: "admin-account-security" } };
    }
    if (panel === "store" && route.params.storeSlug) {
      const params = { storeSlug: route.params.storeSlug };
      return {
        ayarlar: { name: "store-account-settings", params },
        guvenlik: { name: "store-account-security", params }
      };
    }
    return { ayarlar: { name: "account-settings" }, guvenlik: { name: "account-security" } };
  });
}
