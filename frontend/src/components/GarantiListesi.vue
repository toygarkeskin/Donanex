<script setup>
import { RouterLink } from "vue-router";
import { money, formatDate, WARRANTY_STATUS, WARRANTY_RESOLUTION } from "../lib/format";
import StatusBadge from "./StatusBadge.vue";

/**
 * Bir paketin garanti talepleri: müşterinin sipariş sayfasında ve mağazanın
 * sipariş detayında (mağazada her talep kendi sayfasına bağlanır).
 */
defineProps({
  talepler: { type: Array, default: () => [] },
  baglanti: { type: Function, default: null }
});
</script>

<template>
  <ul v-if="talepler.length" class="space-y-3">
    <li v-for="w in talepler" :key="w.id" class="rounded-lg border border-ink-200 p-3 text-sm">
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-xs font-semibold uppercase tracking-wide text-ink-500">Garanti</span>
        <component
          :is="baglanti ? RouterLink : 'span'"
          :to="baglanti ? baglanti(w) : undefined"
          class="font-mono font-semibold"
          :class="baglanti ? 'text-brand-700 hover:underline' : 'text-ink-900'"
        >
          {{ w.reference }}
        </component>
        <StatusBadge :map="WARRANTY_STATUS" :value="w.status" />
        <span class="ml-auto text-xs text-ink-500">{{ formatDate(w.createdAt) }}</span>
      </div>
      <p class="mt-1 font-medium text-ink-800">{{ w.quantity }} × {{ w.productName }}</p>
      <p class="mt-0.5 whitespace-pre-line text-ink-600">{{ w.description }}</p>
      <p v-if="w.storeNote" class="mt-2 rounded-md bg-ink-50 px-3 py-2 text-ink-700">
        <span class="font-medium">Mağazanın notu:</span> {{ w.storeNote }}
      </p>
      <p v-if="w.status === 'approved'" class="mt-2 text-ink-600">Ürünü faturasıyla birlikte mağazaya gönderin.</p>
      <p v-if="w.resolution" class="mt-2 font-semibold text-emerald-700">
        {{ WARRANTY_RESOLUTION[w.resolution] }}<template v-if="w.refund"> · {{ money(w.refund) }}</template>
      </p>
    </li>
  </ul>
</template>
