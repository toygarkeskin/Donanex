<script setup>
import { RouterLink } from "vue-router";
import {
  analitikYapilandirildi,
  bantGorunur,
  kararVerildi,
  mevcutTercih,
  tercihiKaydet,
  tercihPaneliniAc,
  tercihPaneliniKapat
} from "../lib/cerezTercihi";

/*
 * Çerez onay bandı.
 *
 * Yalnızca ölçüm yapılandırıldıysa görünür (bkz. lib/cerezTercihi.js): sorulacak
 * isteğe bağlı bir şey yoksa kullanıcıyı boşuna bölmeyiz. "Reddet" ve "Kabul
 * et" aynı ağırlıkta; reddetmek gizli bir bağlantıya gömülmedi. Karardan
 * sonra köşedeki küçük düğme tercihi değiştirmenin yolu.
 */
</script>

<template>
  <section
    v-if="bantGorunur"
    role="dialog"
    aria-modal="false"
    aria-labelledby="cerez-baslik"
    class="card fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-2xl p-4 shadow-lg sm:bottom-4 sm:p-5"
  >
    <h2 id="cerez-baslik" class="text-sm font-semibold text-ink-900">Çerez ve ölçüm tercihleri</h2>
    <p class="mt-1 text-sm text-ink-600">
      Siteyi çalıştıran zorunlu öğeler her zaman açıktır. Kullanımı anlamamıza yardımcı olan isteğe bağlı ölçümü yalnızca
      siz izin verirseniz çalıştırırız. Ayrıntılar için
      <RouterLink :to="{ name: 'info-cookies' }" class="font-medium text-brand-700 underline" @click="tercihPaneliniKapat">
        Çerez Politikası
      </RouterLink>
      sayfasına bakın.
    </p>
    <div class="mt-3 flex flex-wrap gap-2">
      <button type="button" class="btn-secondary" @click="tercihiKaydet(false)">Reddet</button>
      <button type="button" class="btn-primary" @click="tercihiKaydet(true)">Kabul et</button>
    </div>
    <p v-if="kararVerildi" class="mt-2 text-xs text-ink-500">
      Şu anki tercihiniz: ölçüm {{ mevcutTercih ? "açık" : "kapalı" }}.
    </p>
  </section>

  <button
    v-else-if="analitikYapilandirildi && kararVerildi"
    type="button"
    class="btn-ghost fixed bottom-20 left-3 z-40 !px-2.5 !py-1 text-xs lg:bottom-4"
    @click="tercihPaneliniAc"
  >
    Çerez tercihleri
  </button>
</template>
