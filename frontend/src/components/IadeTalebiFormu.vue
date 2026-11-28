<script setup>
import { computed, reactive, ref, watch } from "vue";
import { api } from "../lib/api";
import { money, formatDate, RETURN_REASONS, iadeEdilebilirAdet } from "../lib/format";
import FormField from "./FormField.vue";
import AlertBox from "./AlertBox.vue";
import ProductImage from "./ProductImage.vue";

/**
 * İade talebi penceresi: hangi üründen kaç adet, sebep ve açıklama.
 * Adetler, reddedilmemiş önceki taleplerdekiler düşülerek sınırlanıyor;
 * sunucu aynı kuralı ayrıca uyguluyor.
 */
const props = defineProps({
  paket: { type: Object, default: null }
});
const emit = defineEmits(["kapat", "gonderildi"]);

const adetler = reactive({});
const sebep = ref("");
const aciklama = ref("");
const gonderiliyor = ref(false);
const hata = ref("");

const kalemler = computed(() =>
  (props.paket?.items || [])
    .map((i) => ({ ...i, enFazla: iadeEdilebilirAdet(props.paket, i.productId) }))
    .filter((i) => i.enFazla > 0)
);
const secilen = computed(() => kalemler.value.filter((i) => adetler[i.productId] > 0));
const tutar = computed(() =>
  secilen.value.reduce((t, i) => t + Number(i.unitPrice.cents) * adetler[i.productId], 0)
);

watch(
  () => props.paket,
  (paket) => {
    for (const k of Object.keys(adetler)) delete adetler[k];
    for (const i of kalemler.value) adetler[i.productId] = 0;
    // Tek ürün varsa seçili gelsin: en sık durum.
    if (kalemler.value.length === 1) adetler[kalemler.value[0].productId] = 1;
    sebep.value = "";
    aciklama.value = "";
    hata.value = "";
    void paket;
  },
  { immediate: true }
);

async function gonder() {
  hata.value = "";
  if (!secilen.value.length) {
    hata.value = "İade edilecek en az bir ürün seçin.";
    return;
  }
  if (!sebep.value) {
    hata.value = "İade sebebini seçin.";
    return;
  }
  if (sebep.value === "other" && !aciklama.value.trim()) {
    hata.value = "\"Diğer\" seçtiyseniz kısa bir açıklama yazın.";
    return;
  }
  gonderiliyor.value = true;
  try {
    const r = await api.post("/me/returns", {
      packageId: props.paket.id,
      reason: sebep.value,
      note: aciklama.value.trim() || null,
      items: secilen.value.map((i) => ({ productId: i.productId, quantity: adetler[i.productId] }))
    });
    emit("gonderildi", r);
  } catch (e) {
    hata.value = e.message;
  } finally {
    gonderiliyor.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="paket"
      class="fixed inset-0 z-40 flex items-end justify-center bg-night/40 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="iade-baslik"
      @click.self="emit('kapat')"
      @keydown.esc="emit('kapat')"
    >
      <form
        class="card flex max-h-[92vh] w-full max-w-lg flex-col rounded-b-none shadow-xl sm:rounded-b-xl"
        @submit.prevent="gonder"
      >
        <div class="border-b border-ink-100 px-5 py-4">
          <h2 id="iade-baslik" class="text-lg font-semibold text-ink-900">İade talebi</h2>
          <p class="mt-0.5 text-sm text-ink-500">
            {{ paket.storeName }} · Son iade tarihi {{ formatDate(paket.returnableUntil) }}
          </p>
        </div>

        <div class="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <fieldset>
            <legend class="field-label">Ürünler</legend>
            <ul class="mt-1 divide-y divide-ink-100 rounded-lg border border-ink-200">
              <li v-for="i in kalemler" :key="i.productId" class="flex items-center gap-3 p-3">
                <div v-if="i.imageUrl" class="size-11 shrink-0 overflow-hidden rounded-md">
                  <ProductImage :src="i.imageUrl" :alt="i.name" padding="p-1" />
                </div>
                <div class="min-w-0 flex-1">
                  <p class="text-sm font-medium text-ink-800">{{ i.name }}</p>
                  <p class="text-xs text-ink-500">{{ money(i.unitPrice) }} · en fazla {{ i.enFazla }}</p>
                </div>
                <label class="sr-only" :for="`adet-${i.productId}`">{{ i.name }} iade adedi</label>
                <select :id="`adet-${i.productId}`" v-model.number="adetler[i.productId]" class="field w-20">
                  <option v-for="n in i.enFazla + 1" :key="n" :value="n - 1">{{ n - 1 }}</option>
                </select>
              </li>
            </ul>
          </fieldset>

          <FormField id="iade-sebep" label="Sebep" required>
            <select id="iade-sebep" v-model="sebep" class="field" required>
              <option value="" disabled>Seçin</option>
              <option v-for="(ad, anahtar) in RETURN_REASONS" :key="anahtar" :value="anahtar">{{ ad }}</option>
            </select>
          </FormField>

          <FormField
            id="iade-aciklama"
            label="Açıklama"
            :required="sebep === 'other'"
            hint="Arızayı ya da sorunu kısaca anlatın; mağaza kararını buna göre verir."
          >
            <textarea id="iade-aciklama" v-model="aciklama" class="field min-h-20" maxlength="1000" />
          </FormField>

          <AlertBox tone="info">
            Mağaza talebi onaylayınca ürünü faturasıyla, orijinal kutusunda gönderirsiniz. Ürün ulaşıp
            kontrol edilince para iadesi ödeme yaptığınız yönteme yapılır. Onaydan önce kargoya vermeyin.
          </AlertBox>
          <AlertBox v-if="hata" tone="error">{{ hata }}</AlertBox>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 px-5 py-4">
          <p class="text-sm text-ink-600">
            İade tutarı: <strong class="text-ink-900">{{ money(tutar) }}</strong>
          </p>
          <div class="flex gap-2">
            <button type="button" class="btn-secondary" :disabled="gonderiliyor" @click="emit('kapat')">Vazgeç</button>
            <button type="submit" class="btn-primary" :disabled="gonderiliyor || !secilen.length">
              {{ gonderiliyor ? "Gönderiliyor…" : "Talebi gönder" }}
            </button>
          </div>
        </div>
      </form>
    </div>
  </Teleport>
</template>
