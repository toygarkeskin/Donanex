<script setup>
import { vReveal } from "../lib/reveal";
defineProps({
  title: { type: String, required: true },
  description: { type: String, default: "" }
});
</script>

<template>
  <header v-reveal class="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div class="min-w-0">
      <h1 class="pinli text-2xl font-semibold tracking-[-0.022em] text-ink-900 sm:text-3xl">{{ title }}</h1>
      <p v-if="description" class="mt-1.5 pl-4 text-sm text-ink-500">{{ description }}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2"><slot name="actions" /></div>
  </header>
</template>
