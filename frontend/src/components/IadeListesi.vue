<script setup>
import { RouterLink } from "vue-router";
import { money, formatDate, RETURN_STATUS, RETURN_REASONS, ITEM_CONDITION } from "../lib/format";
import StatusBadge from "./StatusBadge.vue";

/**
 * Bir paketin iade talepleri: müşterinin sipariş sayfasında ve mağazanın
 * sipariş detayında. Mağaza tarafında her talep kendi sayfasına bağlanıyor
 * (`baglanti` verilirse).
 */
defineProps({
  iadeler: { type: Array, default: () => [] },
  baglanti: { type: Function, default: null }
});
</script>

<template>
  <ul v-if="iadeler.length" class="space-y-3">
    <li v-for="r in iadeler" :key="r.id" class="rounded-lg border border-ink-200 p-3 text-sm">
      <div class="flex flex-wrap items-center gap-2">
        <component
          :is="baglanti ? RouterLink : 'span'"
          :to="baglanti ? baglanti(r) : undefined"
          class="font-mono font-semibold text-ink-900"
          :class="baglanti ? 'text-brand-700 hover:underline' : ''"
        >
          {{ r.reference }}
        </component>
        <StatusBadge :map="RETURN_STATUS" :value="r.status" />
        <span class="ml-auto text-xs text-ink-500">{{ formatDate(r.createdAt) }}</span>
      </div>
      <p class="mt-1 text-ink-600">{{ RETURN_REASONS[r.reason] || r.reason }}<template v-if="r.note">: {{ r.note }}</template></p>
      <ul class="mt-2 space-y-0.5 text-ink-700">
        <li v-for="i in r.items" :key="i.productId" class="flex flex-wrap items-center gap-2">
          <span>{{ i.quantity }} × {{ i.name }}</span>
          <StatusBadge v-if="i.condition" :map="ITEM_CONDITION" :value="i.condition" />
        </li>
      </ul>
      <p v-if="r.storeNote" class="mt-2 rounded-md bg-ink-50 px-3 py-2 text-ink-700">
        <span class="font-medium">Mağazanın notu:</span> {{ r.storeNote }}
      </p>
      <p v-if="r.status === 'approved'" class="mt-2 text-ink-600">
        Ürünü faturasıyla, orijinal kutusunda mağazaya gönderin; ulaşınca para iadesi yapılır.
      </p>
      <p v-if="r.refund" class="mt-2 font-semibold text-emerald-700">{{ money(r.refund) }} iade edildi</p>
    </li>
  </ul>
</template>
