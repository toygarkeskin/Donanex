<script setup>
import { vReveal } from "../lib/reveal";
import { inject } from "vue";
defineProps({
  title: { type: String, required: true },
  description: { type: String, default: "" }
});

/* Yalnızca panel yerleşimi verir; vitrin ve hesap sayfalarında boş kalır. */
const bolum = inject("panelBolumu", null);
</script>

<template>
  <header v-reveal class="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div class="min-w-0">
      <p v-if="bolum" class="mb-1 text-[11px] font-bold uppercase tracking-widest text-brand-600">{{ bolum }}</p>
      <h1 class="pinli text-2xl font-semibold tracking-[-0.022em] text-ink-900 sm:text-3xl" :class="bolum ? 'lg:text-4xl' : ''">{{ title }}</h1>
      <span v-if="bolum" class="mt-2 flex gap-1.5" aria-hidden="true">
        <i class="h-1 w-12 rounded-full bg-brand-600" /><i class="h-1 w-2.5 rounded-full bg-emerald-500" /><i class="size-1 rounded-full bg-amber-400" />
      </span>
      <p v-if="description" class="mt-1.5 text-sm text-ink-500" :class="bolum ? '' : 'pl-4'">{{ description }}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2"><slot name="actions" /></div>
  </header>
</template>
