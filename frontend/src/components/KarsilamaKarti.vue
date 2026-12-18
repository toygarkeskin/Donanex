<script setup>
import { computed } from "vue";
import { useAuthStore } from "../stores/auth";

/* Panel ana sayfasının karşılama kartı: kim, hangi panelde ve en sık yapılacak işler. */
defineProps({
  /** "Sistem yöneticisi", mağaza adı gibi bağlam satırı. */
  baglam: { type: String, default: "" }
});

const auth = useAuthStore();
const selam = computed(() => {
  const saat = new Date().getHours();
  if (saat < 6) return "İyi geceler";
  if (saat < 12) return "Günaydın";
  if (saat < 18) return "İyi günler";
  return "İyi akşamlar";
});
const basHarfler = computed(() =>
  (auth.displayName || "?")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((parca) => parca[0].toLocaleUpperCase("tr-TR"))
    .join("")
);
</script>

<template>
  <section class="panel-dock gece relative mb-4 flex flex-wrap items-center gap-4 overflow-hidden rounded-3xl bg-surface p-5 sm:p-8">
    <!-- Sağ köşedeki marka mavisi ışıma; yalnızca süs. -->
    <div class="pointer-events-none absolute -right-16 -top-24 size-80 rounded-full bg-brand-500/30 blur-3xl" aria-hidden="true" />
    <span class="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-lg font-semibold text-white" aria-hidden="true">
      {{ basHarfler }}
    </span>
    <div class="min-w-0 flex-1">
      <p class="text-sm text-ink-500">{{ selam }},</p>
      <h1 class="truncate text-2xl font-semibold tracking-[-0.022em] text-ink-900 sm:text-4xl">{{ auth.displayName }}</h1>
      <p v-if="baglam" class="truncate text-sm text-ink-500">{{ baglam }}</p>
    </div>
    <div class="relative flex flex-wrap gap-2"><slot /></div>
  </section>
</template>
