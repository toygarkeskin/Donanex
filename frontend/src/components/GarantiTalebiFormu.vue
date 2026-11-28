<script setup>
import { computed, ref, watch } from "vue";
import { api } from "../lib/api";
import { formatDate, garantiAdet } from "../lib/format";
import FormField from "./FormField.vue";
import AlertBox from "./AlertBox.vue";
import ProductImage from "./ProductImage.vue";

/**
 * Garanti (arıza) bildirimi: hangi ürün, kaç adet, arıza açıklaması.
 * Tek talep tek ürün içindir; aynı üründe açık talep varken yenisi açılamaz.
 */
const props = defineProps({
  paket: { type: Object, default: null }
});
const emit = defineEmits(["kapat", "gonderildi"]);

const urun = ref("");
const adet = ref(1);
const aciklama = ref("");
const gonderiliyor = ref(false);
const hata = ref("");

const kalemler = computed(() =>
  (props.paket?.items || [])
    .map((i) => ({ ...i, enFazla: garantiAdet(props.paket, i.productId) }))
    .filter((i) => i.enFazla > 0)
);
const secili = computed(() => kalemler.value.find((i) => i.productId === urun.value) || null);

watch(
  () => props.paket,
  () => {
    urun.value = kalemler.value.length === 1 ? kalemler.value[0].productId : "";
    adet.value = 1;
    aciklama.value = "";
    hata.value = "";
  },
  { immediate: true }
);

async function gonder() {
  hata.value = "";
  if (!secili.value) return (hata.value = "Arızalı ürünü seçin.");
  if (aciklama.value.trim().length < 10) return (hata.value = "Arızayı en az 10 karakterle anlatın.");
  gonderiliyor.value = true;
  try {
    const r = await api.post("/me/warranty-claims", {
      packageId: props.paket.id,
      productId: secili.value.productId,
      quantity: adet.value,
      description: aciklama.value.trim()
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
      aria-labelledby="garanti-baslik"
      @click.self="emit('kapat')"
      @keydown.esc="emit('kapat')"
    >
      <form
        class="card flex max-h-[92vh] w-full max-w-lg flex-col rounded-b-none shadow-xl sm:rounded-b-xl"
        @submit.prevent="gonder"
      >
        <div class="border-b border-ink-100 px-5 py-4">
          <h2 id="garanti-baslik" class="text-lg font-semibold text-ink-900">Arıza bildir (garanti)</h2>
          <p class="mt-0.5 text-sm text-ink-500">
            {{ paket.storeName }} · Garanti bitişi {{ formatDate(paket.warrantyUntil, false) }}
          </p>
        </div>

        <div class="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <fieldset>
            <legend class="field-label">Arızalı ürün</legend>
            <div class="mt-1 space-y-2">
              <label
                v-for="i in kalemler"
                :key="i.productId"
                class="flex cursor-pointer items-center gap-3 rounded-lg border p-3"
                :class="urun === i.productId ? 'border-brand-600 bg-brand-50' : 'border-ink-200'"
              >
                <input v-model="urun" type="radio" name="garanti-urun" :value="i.productId" class="size-4 accent-brand-600" />
                <div v-if="i.imageUrl" class="size-10 shrink-0 overflow-hidden rounded-md">
                  <ProductImage :src="i.imageUrl" :alt="i.name" padding="p-1" />
                </div>
                <span class="min-w-0 flex-1 text-sm font-medium text-ink-800">{{ i.name }}</span>
              </label>
            </div>
          </fieldset>

          <FormField v-if="secili && secili.enFazla > 1" id="garanti-adet" label="Adet">
            <select id="garanti-adet" v-model.number="adet" class="field w-24">
              <option v-for="n in secili.enFazla" :key="n" :value="n">{{ n }}</option>
            </select>
          </FormField>

          <FormField id="garanti-aciklama" label="Arıza" required hint="Ne zaman ve nasıl ortaya çıktığını yazın (en az 10 karakter).">
            <textarea id="garanti-aciklama" v-model="aciklama" class="field min-h-28" maxlength="2000" required />
          </FormField>

          <AlertBox tone="info">
            Mağaza talebi kabul edince ürünü faturasıyla gönderirsiniz. İnceleme sonucunda ürün onarılır,
            yenisiyle değiştirilir ya da ücreti iade edilir. Kabulden önce kargoya vermeyin.
          </AlertBox>
          <AlertBox v-if="hata" tone="error">{{ hata }}</AlertBox>
        </div>

        <div class="flex justify-end gap-2 border-t border-ink-100 px-5 py-4">
          <button type="button" class="btn-secondary" :disabled="gonderiliyor" @click="emit('kapat')">Vazgeç</button>
          <button type="submit" class="btn-primary" :disabled="gonderiliyor || !secili">
            {{ gonderiliyor ? "Gönderiliyor…" : "Talebi gönder" }}
          </button>
        </div>
      </form>
    </div>
  </Teleport>
</template>
