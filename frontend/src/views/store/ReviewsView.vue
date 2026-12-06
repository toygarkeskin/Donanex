<script setup>
import { onMounted, reactive, ref } from "vue";
import { api, query } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import { useMagaza } from "../../lib/magaza";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import EmptyState from "../../components/EmptyState.vue";
import PaginationBar from "../../components/PaginationBar.vue";
import YildizPuan from "../../components/YildizPuan.vue";

/*
 * Mağazanın kendi ürünlerinin yorumları. Yalnızca yanıt yazılabilir:
 * yorumu silme, puanı ya da rozeti değiştirme yok. Yanıt ürün sayfasında
 * "Mağaza yanıtı" etiketiyle, müşteri yorumundan ayrı görünür.
 */
const { id: storeId } = useMagaza();
const toast = useToastStore();

const result = ref({ items: [], total: 0, page: 1, pages: 1 });
const loading = ref(true);
const error = ref("");
const filters = reactive({ replied: "", page: 1 });
const taslak = reactive({});
const gonderiliyor = ref("");

async function load() {
  loading.value = true;
  error.value = "";
  try {
    result.value = await api.get(`/stores/${storeId.value}/reviews${query(filters)}`);
    for (const y of result.value.items) taslak[y.id] = y.storeReply?.body ?? "";
  } catch (e) {
    error.value = e.message || "Yorumlar yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

async function yanitla(yorum) {
  gonderiliyor.value = yorum.id;
  try {
    await api.post(`/stores/${storeId.value}/reviews/${yorum.id}/reply`, { body: taslak[yorum.id] });
    toast.success("Mağaza yanıtı kaydedildi.");
    await load();
  } catch (e) {
    toast.error(e.message);
  } finally {
    gonderiliyor.value = "";
  }
}

onMounted(load);
</script>

<template>
  <div>
    <PageHeader title="Ürün yorumları" description="Ürünlerinizin yorumlarına yanıt verin. Yorumu silemez ya da puanını değiştiremezsiniz." />

    <div class="mb-4">
      <select v-model="filters.replied" class="field w-auto" aria-label="Yanıt durumu" @change="filters.page = 1; load()">
        <option value="">Tüm yorumlar</option>
        <option value="false">Yanıt bekleyen</option>
        <option value="true">Yanıtlanan</option>
      </select>
    </div>

    <LoadingBlock v-if="loading" :rows="3" />
    <div v-else-if="error" class="card p-6 text-center text-sm text-red-700" role="alert">
      {{ error }}
      <button type="button" class="btn-secondary ml-3" @click="load">Yeniden dene</button>
    </div>
    <EmptyState v-else-if="!result.items.length" title="Gösterilecek yorum yok" icon="destek" />

    <div v-else>
      <ul class="space-y-3">
        <li v-for="yorum in result.items" :key="yorum.id" class="card p-4">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
            <YildizPuan :puan="yorum.rating" :boyut="14" />
            <span class="text-sm font-semibold text-ink-800">{{ yorum.authorName }}</span>
            <span v-if="yorum.verifiedPurchase" class="text-[11px] font-semibold text-emerald-700">Satın aldı</span>
            <span class="ml-auto text-xs text-ink-400">{{ formatDate(yorum.createdAt, false) }}</span>
          </div>
          <p class="mt-1 text-xs text-ink-500">{{ yorum.productName }}</p>
          <p class="mt-2 whitespace-pre-line text-sm text-ink-700">{{ yorum.body }}</p>

          <form class="mt-3 space-y-2 border-t border-ink-100 pt-3" @submit.prevent="yanitla(yorum)">
            <label :for="`yanit-${yorum.id}`" class="text-xs font-semibold text-ink-600">Mağaza yanıtı</label>
            <textarea :id="`yanit-${yorum.id}`" v-model="taslak[yorum.id]" rows="3" maxlength="1000" class="field" />
            <button type="submit" class="btn-primary" :disabled="gonderiliyor === yorum.id || !(taslak[yorum.id] || '').trim()">
              {{ gonderiliyor === yorum.id ? "Kaydediliyor…" : yorum.storeReply ? "Yanıtı güncelle" : "Yanıtla" }}
            </button>
          </form>
        </li>
      </ul>
      <PaginationBar
        :page="result.page"
        :pages="result.pages"
        :total="result.total"
        unit="yorum"
        @change="(next) => { filters.page = next; load(); }"
      />
    </div>
  </div>
</template>
