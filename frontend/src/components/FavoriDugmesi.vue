<script setup>
import { computed } from "vue";
import { useRoute } from "vue-router";
import { useFavoriStore } from "../stores/favori";
import AppIcon from "./AppIcon.vue";

/*
 * Kalp düğmesi: kart köşesinde ya da ürün sayfasında. Bağlantının (kart) içinde
 * durabilir, bu yüzden tıklama bağlantıya gitmesin diye durdurulur.
 */
const props = defineProps({
  productId: { type: String, required: true },
  boyut: { type: Number, default: 20 }
});

const favori = useFavoriStore();
const route = useRoute();
const dolu = computed(() => favori.has(props.productId));

function bas(olay) {
  olay.preventDefault();
  olay.stopPropagation();
  favori.toggle(props.productId, route.fullPath);
}
</script>

<template>
  <button
    type="button"
    class="inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface/90 shadow-sm ring-1 ring-ink-200 transition hover:bg-surface"
    :class="dolu ? 'text-red-600' : 'text-ink-500 hover:text-red-600'"
    :aria-pressed="dolu"
    :aria-label="dolu ? 'Favorilerden çıkar' : 'Favorilere ekle'"
    :title="dolu ? 'Favorilerden çıkar' : 'Favorilere ekle'"
    @click="bas"
  >
    <AppIcon name="kalp" :size="boyut" :class="dolu ? 'fill-current' : ''" />
  </button>
</template>
