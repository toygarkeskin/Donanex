<script setup>
import AppIcon from "./AppIcon.vue";
import { money, formatDate, safeUrl, PACKAGE_STATUS, iadeAcilabilir, garantiAcilabilir } from "../lib/format";
import StatusBadge from "./StatusBadge.vue";
import ProductImage from "./ProductImage.vue";
import IadeListesi from "./IadeListesi.vue";
import GarantiListesi from "./GarantiListesi.vue";

/**
 * Siparişin mağaza bazlı paketleri. Çok satıcılı yapıda bir sipariş birden
 * çok mağazaya bölünebildiği için kargo bilgisi paket seviyesindedir.
 */
defineProps({
  packages: { type: Array, default: () => [] },
  showStore: { type: Boolean, default: true },
  // Müşterinin kendi sipariş sayfası: iade talebi açılabilir.
  iadeIstenebilir: { type: Boolean, default: false }
});
const emit = defineEmits(["iade", "garanti"]);
</script>

<template>
  <div class="space-y-4">
    <section v-for="pkg in packages" :key="pkg.id" class="card overflow-hidden">
      <header class="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 bg-ink-50 px-4 py-3">
        <div class="flex items-center gap-2">
          <span v-if="showStore" class="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-800"><AppIcon name="magaza" :size="16" class="text-ink-400" />{{ pkg.storeName }}</span>
          <StatusBadge :map="PACKAGE_STATUS" :value="pkg.status" />
        </div>
        <span class="text-right text-sm font-bold text-ink-900">
          <template v-if="pkg.discount?.cents">
            <s class="mr-1 font-normal text-ink-400">{{ money(pkg.subtotal) }}</s>
          </template>
          {{ money(pkg.total || pkg.subtotal) }}
        </span>
      </header>
      <p v-if="pkg.discount?.cents" class="border-b border-ink-100 px-4 py-2 text-xs text-emerald-700">
        Kupon <span class="font-mono font-semibold">{{ pkg.couponCode }}</span> · −{{ money(pkg.discount) }}
      </p>

      <ul class="divide-y divide-ink-100">
        <li v-for="item in pkg.items" :key="item.productId" class="flex items-center gap-3 px-4 py-3">
          <div v-if="item.imageUrl" class="h-12 w-12 shrink-0 overflow-hidden rounded-lg">
            <ProductImage :src="item.imageUrl" :alt="item.name" padding="p-1" />
          </div>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-ink-800">{{ item.name }}</p>
            <p v-if="item.variantLabel" class="truncate text-xs text-ink-600">{{ item.variantLabel }}</p>
            <p class="text-xs text-ink-500">{{ item.quantity }} × {{ money(item.unitPrice) }}</p>
          </div>
          <span class="text-sm font-medium text-ink-800">{{ money(item.lineTotal) }}</span>
        </li>
      </ul>

      <footer v-if="pkg.carrier || pkg.trackingNumber" class="border-t border-ink-100 px-4 py-3 text-sm">
        <p class="text-ink-600">
          <AppIcon name="kargo" :size="16" class="text-ink-400" />
          {{ pkg.carrier || "Kargo" }}
          <span v-if="pkg.trackingNumber" class="font-mono text-ink-800">{{ pkg.trackingNumber }}</span>
        </p>
        <a
          v-if="safeUrl(pkg.trackingUrl)"
          :href="safeUrl(pkg.trackingUrl)"
          target="_blank"
          rel="noopener noreferrer"
          class="mt-1 inline-block text-xs font-medium text-brand-600 hover:text-brand-700"
        >
          Kargo takip sayfasını aç →
        </a>
      </footer>

      <!-- İade: talepler ve yeni talep düğmesi (yalnızca müşterinin kendi sayfasında). -->
      <div
        v-if="pkg.returns?.length || pkg.warrantyClaims?.length || (iadeIstenebilir && pkg.status === 'delivered' && pkg.returnableUntil)"
        class="space-y-3 border-t border-ink-100 px-4 py-3"
      >
        <div v-if="iadeIstenebilir && pkg.returnableUntil" class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-sm text-ink-600">
            <AppIcon name="iade" :size="16" class="text-ink-400" />
            <template v-if="new Date(pkg.returnableUntil).getTime() < Date.now()">
              İade süresi {{ formatDate(pkg.returnableUntil, false) }} tarihinde doldu
            </template>
            <template v-else>
              Son iade tarihi: <strong class="text-ink-800">{{ formatDate(pkg.returnableUntil) }}</strong>
            </template>
          </p>
          <button v-if="iadeAcilabilir(pkg)" type="button" class="btn-secondary text-sm" @click="emit('iade', pkg)">
            İade talebi oluştur
          </button>
        </div>
        <IadeListesi :iadeler="pkg.returns || []" />
        <GarantiListesi :talepler="pkg.warrantyClaims || []" />
        <div v-if="iadeIstenebilir && pkg.warrantyUntil" class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-sm text-ink-600">
            <AppIcon name="garanti" :size="16" class="text-ink-400" />
            Garanti bitişi: <strong class="text-ink-800">{{ formatDate(pkg.warrantyUntil, false) }}</strong>
          </p>
          <button v-if="garantiAcilabilir(pkg)" type="button" class="btn-ghost text-sm" @click="emit('garanti', pkg)">
            Arıza bildir (garanti)
          </button>
        </div>
        <p v-if="Number(pkg.refunded?.cents) > 0" class="text-sm text-ink-600">
          Bu paket için toplam iade: <strong class="text-ink-900">{{ money(pkg.refunded) }}</strong>
        </p>
      </div>
    </section>
  </div>
</template>
