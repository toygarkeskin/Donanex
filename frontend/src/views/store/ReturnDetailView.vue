<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { RouterLink, useRoute } from "vue-router";
import { api } from "../../lib/api";
import { useMagaza } from "../../lib/magaza";
import { money, formatDate, RETURN_STATUS, RETURN_REASONS, ITEM_CONDITION } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import StatusBadge from "../../components/StatusBadge.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";

/*
 * İade talebi: karar (onay / gerekçeli ret) ve ürün geri gelince her kalemin
 * durumunu işaretleyip tamamlama. Yalnızca "yeniden satılabilir" kalemler
 * stoğa döner; para iadesi kalemlerin satın alındığı fiyattan kaydedilir.
 */
const route = useRoute();
const toast = useToastStore();
const { id: storeId, params: magazaParams } = useMagaza();

const talep = ref(null);
const loading = ref(true);
const hata = ref("");
const not = ref("");
const isleniyor = ref(false);
const durumlar = reactive({});

const yol = () => `/stores/${storeId.value}/returns/${route.params.returnRef}`;
const iadeTutari = computed(() => talep.value?.total);
const hepsiIsaretli = computed(() => (talep.value?.items || []).every((i) => durumlar[i.productId]));

async function load() {
  loading.value = true;
  try {
    talep.value = await api.get(yol());
    for (const i of talep.value.items) durumlar[i.productId] = i.condition || "";
    hata.value = "";
  } catch (e) {
    hata.value = e.message;
  } finally {
    loading.value = false;
  }
}

async function karar(decision) {
  if (decision === "reject" && !not.value.trim()) {
    toast.error("Reddetme gerekçesini yazın; müşteriye iletilecek.");
    return;
  }
  isleniyor.value = true;
  try {
    const r = await api.post(`${yol()}/decision`, { decision, note: not.value.trim() || null });
    toast.success(r.message);
    not.value = "";
    await load();
  } catch (e) {
    toast.error(e.message);
  } finally {
    isleniyor.value = false;
  }
}

async function tamamla() {
  isleniyor.value = true;
  try {
    const r = await api.post(`${yol()}/complete`, {
      items: talep.value.items.map((i) => ({ productId: i.productId, condition: durumlar[i.productId] }))
    });
    toast.success(r.restocked ? `${r.message} ${r.restocked} ürün stoğa döndü.` : r.message);
    await load();
  } catch (e) {
    toast.error(e.message);
  } finally {
    isleniyor.value = false;
  }
}

onMounted(load);
</script>

<template>
  <LoadingBlock v-if="loading" :rows="4" />
  <AlertBox v-else-if="hata" tone="error">{{ hata }}</AlertBox>

  <div v-else-if="talep" class="space-y-6">
    <PageHeader :title="talep.reference" :description="`${talep.orderNumber} · ${talep.customerName} · ${formatDate(talep.createdAt)}`">
      <template #actions>
        <RouterLink :to="{ name: 'store-returns', params: magazaParams }" class="btn-secondary">← İadeler</RouterLink>
        <RouterLink :to="{ name: 'store-order', params: { ...magazaParams, orderNo: talep.orderNumber } }" class="btn-secondary">
          Siparişi aç
        </RouterLink>
      </template>
    </PageHeader>

    <div class="flex flex-wrap items-center gap-3">
      <StatusBadge :map="RETURN_STATUS" :value="talep.status" />
      <span class="text-sm text-ink-500">Teslim: {{ talep.deliveredAt ? formatDate(talep.deliveredAt) : "—" }}</span>
      <span class="ml-auto text-xl font-bold text-ink-900">{{ money(talep.refund || iadeTutari) }}</span>
    </div>

    <section class="card p-5">
      <h2 class="text-base font-semibold text-ink-900">Müşterinin talebi</h2>
      <p class="mt-2 text-sm text-ink-700">
        <strong>{{ RETURN_REASONS[talep.reason] || talep.reason }}</strong>
      </p>
      <p v-if="talep.note" class="mt-1 whitespace-pre-line text-sm text-ink-600">{{ talep.note }}</p>

      <ul class="mt-4 divide-y divide-ink-100 rounded-lg border border-ink-200">
        <li v-for="i in talep.items" :key="i.productId" class="flex flex-wrap items-center gap-3 p-3">
          <!-- min-w-48: telefonda durum düğmeleri alt satıra insin, ürün adı sıkışmasın. -->
          <div class="min-w-48 flex-1">
            <p class="text-sm font-medium text-ink-800">{{ i.name }}</p>
            <p class="text-xs text-ink-500">{{ i.quantity }} × {{ money(i.unitPrice) }} = {{ money(i.lineTotal) }}</p>
          </div>

          <!-- Tamamlarken: her kalemin durumu. -->
          <fieldset v-if="talep.status === 'approved'" class="flex gap-2">
            <legend class="sr-only">{{ i.name }} durumu</legend>
            <label
              v-for="(meta, anahtar) in ITEM_CONDITION"
              :key="anahtar"
              class="flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm"
              :class="durumlar[i.productId] === anahtar ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-600'"
            >
              <input v-model="durumlar[i.productId]" type="radio" :name="`durum-${i.productId}`" :value="anahtar" class="sr-only" />
              {{ meta.label }}
            </label>
          </fieldset>
          <StatusBadge v-else-if="i.condition" :map="ITEM_CONDITION" :value="i.condition" />
        </li>
      </ul>
    </section>

    <!-- Karar -->
    <section v-if="talep.status === 'requested'" class="card p-5">
      <h2 class="text-base font-semibold text-ink-900">Karar</h2>
      <p class="mt-1 text-sm text-ink-500">
        Onaylarsanız müşteri ürünü size gönderir. Reddederseniz gerekçeniz müşteriye e-postayla iletilir.
      </p>
      <FormField id="iade-not" label="Not" hint="Ret için zorunlu. Onayda isterseniz kargo talimatı yazın." class="mt-4">
        <textarea id="iade-not" v-model="not" class="field min-h-20" maxlength="500" />
      </FormField>
      <div class="mt-4 flex flex-wrap gap-2">
        <button type="button" class="btn-primary" :disabled="isleniyor" @click="karar('approve')">Onayla</button>
        <button type="button" class="btn-danger" :disabled="isleniyor" @click="karar('reject')">Reddet</button>
      </div>
    </section>

    <!-- Tamamlama -->
    <section v-if="talep.status === 'approved'" class="card p-5">
      <h2 class="text-base font-semibold text-ink-900">Ürün geldi mi?</h2>
      <p class="mt-1 text-sm text-ink-500">
        Her ürünü yukarıda işaretleyin. Yalnızca "yeniden satılabilir" olanlar stoğa döner; hasarlı ürün stoğa
        girmez. Müşteriye {{ money(iadeTutari) }} para iadesi kaydedilir ve bu işlem geri alınamaz.
      </p>
      <button type="button" class="btn-primary mt-4" :disabled="isleniyor || !hepsiIsaretli" @click="tamamla">
        {{ isleniyor ? "İşleniyor…" : "İadeyi tamamla" }}
      </button>
    </section>

    <AlertBox v-if="talep.storeNote" tone="info" title="Mağazanın notu">{{ talep.storeNote }}</AlertBox>
    <AlertBox v-if="talep.status === 'completed'" tone="success">
      İade {{ formatDate(talep.completedAt) }} tarihinde tamamlandı; {{ money(talep.refund) }} para iadesi kaydedildi.
    </AlertBox>
  </div>
</template>
