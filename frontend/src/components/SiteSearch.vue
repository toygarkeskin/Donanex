<script setup>
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppIcon from "./AppIcon.vue";
import { api, query } from "../lib/api";
import { money } from "../lib/format";

/*
 * Arama kutusu.
 *
 * Kendi bileşeni olmasının sebebi YERLEŞİM: telefonda kutu başlığın
 * YAPIŞKAN olmayan kısmında, geniş ekranda ise logoyla aynı satırda
 * durmak zorunda. CSS bir elemanı başka bir ebeveynin içine taşıyamaz,
 * bu yüzden kutu iki yere de yazılıyor — ama mantık tek yerde kalıyor.
 *
 * Değer dışarıda (ShopLayout) tutuluyor; iki kopya aynı değeri gösterir.
 *
 * Öneriler var olan vitrin uçlarından gelir (ürün araması ve marka listesi).
 * Yalnız odaktaki kutu istek atar; yanıtlar sırasız dönerse eskisi atılır.
 */
const props = defineProps({
  // Aynı sayfada iki kopya olduğu için id'ler çakışmasın diye dışarıdan gelir.
  id: { type: String, required: true },
  modelValue: { type: String, default: "" }
});

const emit = defineEmits(["update:modelValue", "gonder"]);

const route = useRoute();
const router = useRouter();
const acik = ref(false);
const urunler = ref([]);
const markalar = ref([]);
const secili = ref(-1);
let tumMarkalar = null;
let zamanlayici = null;
let sira = 0;

const oneriler = computed(() => [
  ...markalar.value.map((m) => ({
    anahtar: `m-${m.slug}`,
    ad: m.name,
    not: "Marka",
    hedef: { name: "brand", params: { slug: m.slug } }
  })),
  ...urunler.value.map((u) => ({
    anahtar: `u-${u.storeSlug}-${u.slug}`,
    ad: u.name,
    not: money(u.price),
    hedef: { name: "product", params: { storeSlug: u.storeSlug, productSlug: u.slug } }
  }))
]);
const goster = computed(() => acik.value && oneriler.value.length > 0);

const temizle = () => {
  clearTimeout(zamanlayici);
  sira += 1;
  urunler.value = [];
  markalar.value = [];
  secili.value = -1;
};

const ara = async (metin) => {
  const benim = ++sira;
  try {
    tumMarkalar ??= (await api.get("/brands")).items;
    const sonuc = await api.get(`/products${query({ q: metin, pageSize: 5 })}`);
    if (benim !== sira) return;
    const aranan = metin.toLocaleLowerCase("tr");
    markalar.value = tumMarkalar.filter((m) => m.name.toLocaleLowerCase("tr").includes(aranan)).slice(0, 3);
    urunler.value = sonuc.items;
    secili.value = -1;
  } catch {
    // Öneri yardımcı özelliktir: alınamazsa arama yine Enter ile çalışır.
    if (benim === sira) temizle();
  }
};

const yazildi = (deger) => {
  emit("update:modelValue", deger);
  acik.value = true;
  const metin = deger.trim();
  if (metin.length < 2) return temizle();
  clearTimeout(zamanlayici);
  zamanlayici = setTimeout(() => ara(metin), 250);
};

const kapat = () => {
  acik.value = false;
  secili.value = -1;
};

const git = (oneri) => {
  kapat();
  document.getElementById(props.id)?.blur();
  router.push(oneri.hedef);
};

const tus = (olay) => {
  if (olay.key === "Escape") return kapat();
  if (!goster.value) return;
  const adet = oneriler.value.length;
  if (olay.key === "ArrowDown") {
    olay.preventDefault();
    secili.value = (secili.value + 1) % adet;
  } else if (olay.key === "ArrowUp") {
    olay.preventDefault();
    secili.value = secili.value <= 0 ? adet - 1 : secili.value - 1;
  }
};

const gonder = () => {
  const oneri = goster.value ? oneriler.value[secili.value] : null;
  if (oneri) return git(oneri);
  temizle();
  kapat();
  emit("gonder");
};

watch(() => route.fullPath, kapat);
onBeforeUnmount(() => clearTimeout(zamanlayici));
</script>

<template>
  <form class="flex w-full min-w-0 items-center" role="search" @submit.prevent="gonder">
    <label :for="id" class="sr-only">Ürün ara</label>
    <div class="relative w-full">
      <input
        :id="id"
        :value="modelValue"
        type="search"
        name="ara"
        autocomplete="off"
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="goster"
        :aria-controls="`${id}-oneriler`"
        :aria-activedescendant="goster && secili >= 0 ? `${id}-oneri-${secili}` : undefined"
        placeholder="Ürün, marka veya mağaza ara"
        class="w-full rounded-2xl border border-transparent bg-ink-100 py-3 pl-11 pr-3 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-brand-500/30"
        @input="yazildi($event.target.value)"
        @focus="acik = true"
        @blur="kapat"
        @keydown="tus"
      />
      <span class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-600">
        <AppIcon name="arama" :size="18" />
      </span>

      <ul
        v-show="goster"
        :id="`${id}-oneriler`"
        role="listbox"
        aria-label="Arama önerileri"
        class="absolute left-0 right-0 top-full z-50 mt-2 max-h-96 overflow-y-auto rounded-2xl border border-ink-200 bg-surface py-1 shadow-xl"
      >
        <!-- mousedown engellenir: yoksa kutu odağı kaybedip liste tıklamadan önce kapanır. -->
        <li
          v-for="(oneri, i) in oneriler"
          :id="`${id}-oneri-${i}`"
          :key="oneri.anahtar"
          role="option"
          :aria-selected="i === secili"
          class="flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-sm"
          :class="i === secili ? 'bg-ink-100' : ''"
          @mousedown.prevent
          @mousemove="secili = i"
          @click="git(oneri)"
        >
          <span class="min-w-0 truncate text-ink-900">{{ oneri.ad }}</span>
          <span class="shrink-0 text-xs tabular-nums text-ink-500">{{ oneri.not }}</span>
        </li>
      </ul>
    </div>
  </form>
</template>
