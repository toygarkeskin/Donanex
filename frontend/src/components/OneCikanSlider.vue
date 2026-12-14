<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import { money } from "../lib/format";
import ProductImage from "./ProductImage.vue";
import AppIcon from "./AppIcon.vue";

/*
 * Ürün sayfasındaki "öne çıkanlar" kaydırıcısı.
 *
 * Ürünleri dışarıdan alır (canlı liste yanıtı); sabit ya da uydurma içerik yok.
 * Kuralları ana sayfa kaydırıcısıyla aynı: 6 sn'de bir ilerler, fare ya da
 * klavye odağı üstündeyken ve sekme arkadayken durur, "hareketi azalt" açıksa
 * hiç ilerlemez, telefonda parmakla kaydırılır.
 */
const props = defineProps({
  urunler: { type: Array, required: true }
});

const aktif = ref(0);
const durdu = ref(false);
const adet = computed(() => props.urunler.length);
const git = (i) => {
  aktif.value = adet.value ? (i + adet.value) % adet.value : 0;
};

watch(
  () => props.urunler.map((u) => u.id).join(","),
  () => {
    aktif.value = 0;
  }
);

let zamanlayici = null;
onMounted(() => {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  zamanlayici = setInterval(() => {
    if (!durdu.value && !document.hidden) git(aktif.value + 1);
  }, 6000);
});
onBeforeUnmount(() => clearInterval(zamanlayici));

let baslangicX = null;
const dokunBasla = (olay) => {
  if (olay.pointerType !== "mouse") baslangicX = olay.clientX;
};
const dokunBitir = (olay) => {
  if (baslangicX === null) return;
  const fark = olay.clientX - baslangicX;
  baslangicX = null;
  if (Math.abs(fark) > 40) git(aktif.value + (fark < 0 ? 1 : -1));
};

const hedef = (urun) => ({ name: "product", params: { storeSlug: urun.storeSlug, productSlug: urun.slug } });
</script>

<template>
  <section
    class="relative overflow-hidden rounded-[28px] bg-night text-white"
    aria-roledescription="kaydırıcı"
    aria-label="Öne çıkan ürünler"
    @mouseenter="durdu = true"
    @mouseleave="durdu = false"
    @focusin="durdu = true"
    @focusout="durdu = false"
    @pointerdown="dokunBasla"
    @pointerup="dokunBitir"
  >
    <!-- Slaytlar üst üste durur, yalnızca opaklık değişir: yükseklik zıplamaz. -->
    <div class="grid">
      <div
        v-for="(urun, i) in urunler"
        :key="urun.id"
        class="col-start-1 row-start-1 grid grid-cols-[minmax(0,1fr)_8.5rem] items-center gap-4 px-5 pb-12 pt-6 transition-opacity duration-500 sm:grid-cols-[minmax(0,1fr)_15rem] sm:gap-8 sm:px-10 sm:pt-8 lg:grid-cols-[minmax(0,1fr)_18rem]"
        :class="i === aktif ? 'opacity-100' : 'slayt-pasif pointer-events-none opacity-0'"
        :aria-hidden="i !== aktif"
        role="group"
        :aria-label="`${i + 1} / ${urunler.length}`"
      >
        <div class="min-w-0">
          <p class="hg text-xs font-semibold uppercase tracking-wider text-night-accent">Öne çıkanlar · Rafta yeni</p>
          <p class="hg hg-2 mt-2 line-clamp-3 max-w-2xl text-balance text-xl font-semibold leading-tight tracking-[-0.025em] sm:text-3xl lg:text-4xl">{{ urun.name }}</p>
          <p class="hg hg-3 mt-2 truncate text-sm text-night-muted">{{ [urun.categoryName, urun.storeName].filter(Boolean).join(" · ") }}</p>
          <p class="hg hg-3 mt-3 text-2xl font-bold tabular-nums sm:text-3xl">{{ money(urun.price) }}</p>
          <RouterLink :to="hedef(urun)" class="hg hg-4 btn-primary mt-4" :tabindex="i === aktif ? 0 : -1">Ürünü incele</RouterLink>
        </div>

        <RouterLink :to="hedef(urun)" class="hg hg-3 block aspect-square overflow-hidden rounded-2xl" tabindex="-1" aria-hidden="true">
          <ProductImage :src="urun.imageUrl" alt="" padding="p-3 sm:p-5" />
        </RouterLink>
      </div>
    </div>

    <template v-if="urunler.length > 1">
      <div class="absolute bottom-4 left-5 flex gap-1.5 sm:left-10">
        <button
          v-for="(urun, i) in urunler"
          :key="urun.id"
          type="button"
          class="h-1.5 rounded-full transition-all"
          :class="i === aktif ? 'w-8 bg-white' : 'w-1.5 bg-white/30 hover:bg-white/60'"
          :aria-label="`${i + 1}. öne çıkan ürün`"
          :aria-current="i === aktif"
          @click="git(i)"
        />
      </div>
      <div class="absolute bottom-2 right-4 hidden gap-1 sm:flex">
        <button type="button" class="rounded-lg p-1.5 text-night-muted hover:bg-white/10 hover:text-white" aria-label="Önceki ürün" @click="git(aktif - 1)">
          <AppIcon name="sol" :size="18" />
        </button>
        <button type="button" class="rounded-lg p-1.5 text-night-muted hover:bg-white/10 hover:text-white" aria-label="Sonraki ürün" @click="git(aktif + 1)">
          <AppIcon name="sag" :size="18" />
        </button>
      </div>
    </template>
  </section>
</template>
