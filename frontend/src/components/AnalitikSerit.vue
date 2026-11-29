<script setup>
import { computed } from "vue";
import { money } from "../lib/format";

/* Yatay çubuklu sıralı liste: ad, alt bilgi, tutar; çubuk en yükseğe göre. */
const props = defineProps({
  satirlar: { type: Array, required: true },
  ad: { type: Function, required: true },
  alt: { type: Function, default: null },
  deger: { type: String, default: "revenue" },
  bos: { type: String, default: "Bu dönemde veri yok." }
});
const enBuyuk = computed(() => Math.max(1, ...props.satirlar.map((s) => Number(s[props.deger]) || 0)));
</script>

<template>
  <p v-if="!satirlar.length" class="text-sm text-ink-500">{{ bos }}</p>
  <ol v-else class="space-y-2.5">
    <li v-for="(s, i) in satirlar" :key="i" class="text-sm">
      <div class="flex items-baseline justify-between gap-3">
        <span class="min-w-0 flex-1 truncate text-ink-800">{{ ad(s) }}</span>
        <span class="shrink-0 font-semibold text-ink-900">{{ money(Number(s[deger])) }}</span>
      </div>
      <p v-if="alt" class="truncate text-xs text-ink-500">{{ alt(s) }}</p>
      <div class="mt-1 h-1.5 rounded-full bg-ink-100" aria-hidden="true">
        <div class="h-1.5 rounded-full bg-brand-500" :style="{ width: `${(Number(s[deger]) / enBuyuk) * 100}%` }" />
      </div>
    </li>
  </ol>
</template>
