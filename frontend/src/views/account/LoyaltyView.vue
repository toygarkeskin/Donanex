<script setup>
import { onMounted, ref } from "vue";
import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
import PageHeader from "../../components/PageHeader.vue";
import EmptyState from "../../components/EmptyState.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";

/*
 * Puanlarım: teslim edilen siparişin ödenen net tutarının her 10 TL'si 1 puan.
 * İade ya da iptalde ilgili puan geri alınır. Puan ödemede kullanılabilir
 * (1 puan = 0,50 TL, siparişin en çok %50'si); iptal/iadede harcanan puan geri verilir.
 */
const ETIKET = { earned: "Kazanıldı", reversed: "Geri alındı", spent: "Harcandı", restored: "Geri verildi" };
const veri = ref({ balance: 0, items: [] });
const loading = ref(true);
const yuklemeHatasi = ref("");

async function load() {
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    veri.value = await api.get("/me/loyalty");
  } catch (e) {
    yuklemeHatasi.value = e.message || "Puanlarınız yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div>
    <PageHeader title="Puanlarım" description="Teslim edilen siparişlerinizde her 10 TL için 1 puan kazanırsınız; iade edilen tutarın puanı geri alınır." />
    <LoadingBlock v-if="loading" :rows="2" />
    <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />
    <template v-else>
      <div class="card p-5">
        <p class="text-sm text-ink-500">Puan bakiyeniz</p>
        <p class="mt-1 text-3xl font-bold text-ink-900">{{ veri.balance }}</p>
        <p class="mt-1 text-xs text-ink-500">Ödemede 1 puan 0,50 TL değerindedir; siparişin en çok yarısı puanla ödenebilir. Sipariş iptalinde ya da iadede kullanılan puan geri verilir.</p>
      </div>
      <EmptyState v-if="!veri.items.length" icon="kupon" title="Henüz puan hareketi yok" description="Siparişiniz teslim edilince puanınız burada görünür." />
      <ul v-else class="card mt-4 divide-y divide-ink-200 text-sm">
        <li v-for="(h, i) in veri.items" :key="i" class="flex items-center justify-between gap-3 p-3">
          <span class="text-ink-700">{{ ETIKET[h.reason] ?? h.reason }} · Sipariş {{ h.orderNumber }}<span class="ml-2 text-xs text-ink-500">{{ formatDate(h.createdAt) }}</span></span>
          <span :class="h.points > 0 ? 'font-semibold text-green-700' : 'font-semibold text-red-700'">{{ h.points > 0 ? "+" : "" }}{{ h.points }}</span>
        </li>
      </ul>
    </template>
  </div>
</template>
