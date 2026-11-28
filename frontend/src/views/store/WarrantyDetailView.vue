<script setup>
import { computed, onMounted, ref } from "vue";
import { RouterLink, useRoute } from "vue-router";
import { api } from "../../lib/api";
import { useMagaza } from "../../lib/magaza";
import { money, formatDate, WARRANTY_STATUS, WARRANTY_RESOLUTION } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import StatusBadge from "../../components/StatusBadge.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";

/*
 * Garanti talebi: kabul / gerekçeli ret, sonra sonuç. Değişimde yeni ürün
 * stoktan düşer (stok yetmezse sunucu reddeder); para iadesinde satın alma
 * fiyatından değiştirilemez kayıt yazılır. Arızalı ürün stoğa girmez.
 */
const route = useRoute();
const toast = useToastStore();
const { id: storeId, params: magazaParams } = useMagaza();

const talep = ref(null);
const loading = ref(true);
const hata = ref("");
const not = ref("");
const sonuc = ref("");
const isleniyor = ref(false);

const yol = () => `/stores/${storeId.value}/warranty-claims/${route.params.claimRef}`;
const tutar = computed(() => (talep.value ? Number(talep.value.unitPrice.cents) * talep.value.quantity : 0));
const stokYetmez = computed(() => talep.value && Number(talep.value.stock) < talep.value.quantity);

async function load() {
  loading.value = true;
  try {
    talep.value = await api.get(yol());
    hata.value = "";
  } catch (e) {
    hata.value = e.message;
  } finally {
    loading.value = false;
  }
}

async function gonder(path, body) {
  isleniyor.value = true;
  try {
    const r = await api.post(`${yol()}/${path}`, body);
    toast.success(r.message);
    not.value = "";
    await load();
  } catch (e) {
    toast.error(e.message);
  } finally {
    isleniyor.value = false;
  }
}

function karar(decision) {
  if (decision === "reject" && !not.value.trim()) return toast.error("Reddetme gerekçesini yazın; müşteriye iletilecek.");
  gonder("decision", { decision, note: not.value.trim() || null });
}

function sonuclandir() {
  if (!sonuc.value) return toast.error("Sonucu seçin.");
  if (sonuc.value === "repaired" && !not.value.trim()) return toast.error("Onarımda ne yapıldığını yazın.");
  gonder("resolve", { resolution: sonuc.value, note: not.value.trim() || null });
}

onMounted(load);
</script>

<template>
  <LoadingBlock v-if="loading" :rows="4" />
  <AlertBox v-else-if="hata" tone="error">{{ hata }}</AlertBox>

  <div v-else-if="talep" class="space-y-6">
    <PageHeader :title="talep.reference" :description="`${talep.orderNumber} · ${talep.customerName} · ${formatDate(talep.createdAt)}`">
      <template #actions>
        <RouterLink :to="{ name: 'store-warranty', params: magazaParams }" class="btn-secondary">← Garanti</RouterLink>
        <RouterLink :to="{ name: 'store-order', params: { ...magazaParams, orderNo: talep.orderNumber } }" class="btn-secondary">
          Siparişi aç
        </RouterLink>
      </template>
    </PageHeader>

    <div class="flex flex-wrap items-center gap-3">
      <StatusBadge :map="WARRANTY_STATUS" :value="talep.status" />
      <span class="text-sm text-ink-500">Teslim: {{ talep.deliveredAt ? formatDate(talep.deliveredAt, false) : "—" }}</span>
    </div>

    <section class="card p-5">
      <h2 class="text-base font-semibold text-ink-900">{{ talep.quantity }} × {{ talep.productName }}</h2>
      <p class="mt-1 text-sm text-ink-500">Satın alma fiyatı {{ money(talep.unitPrice) }} · Şu anki stok {{ talep.stock ?? "—" }}</p>
      <h3 class="mt-4 text-sm font-semibold text-ink-800">Müşterinin bildirdiği arıza</h3>
      <p class="mt-1 whitespace-pre-line text-sm text-ink-700">{{ talep.description }}</p>
    </section>

    <section v-if="talep.status === 'requested'" class="card p-5">
      <h2 class="text-base font-semibold text-ink-900">Karar</h2>
      <p class="mt-1 text-sm text-ink-500">
        Kabul ederseniz müşteri ürünü size gönderir. Reddederseniz (ör. kullanıcı hatası, garanti dışı hasar)
        gerekçeniz müşteriye e-postayla iletilir.
      </p>
      <FormField id="garanti-not" label="Not" hint="Ret için zorunlu. Kabulde isterseniz gönderim talimatı yazın." class="mt-4">
        <textarea id="garanti-not" v-model="not" class="field min-h-20" maxlength="1000" />
      </FormField>
      <div class="mt-4 flex flex-wrap gap-2">
        <button type="button" class="btn-primary" :disabled="isleniyor" @click="karar('approve')">Kabul et</button>
        <button type="button" class="btn-danger" :disabled="isleniyor" @click="karar('reject')">Reddet</button>
      </div>
    </section>

    <section v-if="talep.status === 'approved'" class="card p-5">
      <h2 class="text-base font-semibold text-ink-900">Sonuç</h2>
      <p class="mt-1 text-sm text-ink-500">Ürün size ulaşıp incelendikten sonra seçin. Bu işlem geri alınamaz.</p>
      <fieldset class="mt-4 space-y-2">
        <legend class="sr-only">Sonuç</legend>
        <label
          v-for="(ad, anahtar) in WARRANTY_RESOLUTION"
          :key="anahtar"
          class="flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm"
          :class="sonuc === anahtar ? 'border-brand-600 bg-brand-50' : 'border-ink-200'"
        >
          <input v-model="sonuc" type="radio" name="garanti-sonuc" :value="anahtar" class="mt-0.5 size-4 accent-brand-600" />
          <span>
            <span class="font-medium text-ink-900">{{ ad }}</span>
            <span v-if="anahtar === 'repaired'" class="block text-ink-500">Stok ve para değişmez; ne yapıldığını yazın.</span>
            <span v-else-if="anahtar === 'replaced'" class="block" :class="stokYetmez ? 'text-red-600' : 'text-ink-500'">
              {{ talep.quantity }} yeni ürün stoktan düşer{{ stokYetmez ? " — stok yetmiyor" : "" }}.
            </span>
            <span v-else class="block text-ink-500">Müşteriye {{ money(tutar) }} para iadesi kaydedilir.</span>
          </span>
        </label>
      </fieldset>
      <FormField id="garanti-sonuc-not" label="Müşteriye not" :required="sonuc === 'repaired'" class="mt-4">
        <textarea id="garanti-sonuc-not" v-model="not" class="field min-h-20" maxlength="1000" />
      </FormField>
      <button
        type="button"
        class="btn-primary mt-4"
        :disabled="isleniyor || !sonuc || (sonuc === 'replaced' && stokYetmez)"
        @click="sonuclandir"
      >
        {{ isleniyor ? "İşleniyor…" : "Sonuçlandır" }}
      </button>
    </section>

    <AlertBox v-if="talep.storeNote" tone="info" title="Mağazanın notu">{{ talep.storeNote }}</AlertBox>
    <AlertBox v-if="talep.status === 'resolved'" tone="success">
      {{ formatDate(talep.resolvedAt) }}: {{ WARRANTY_RESOLUTION[talep.resolution] }}<template v-if="talep.refund">
        ({{ money(talep.refund) }})</template
      >.
    </AlertBox>
  </div>
</template>
