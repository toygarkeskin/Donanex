<script setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import { api, query } from "../../lib/api";
import { useMagaza } from "../../lib/magaza";
import { money, formatDate } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import EmptyState from "../../components/EmptyState.vue";
import PaginationBar from "../../components/PaginationBar.vue";

/*
 * Mal kabul: tedarikçiden gelen ürün stoğa girer, alış fiyatı kaydedilir.
 * Kayıt değiştirilemez; yanlış girilen kabul ürün formundaki stokla
 * düzeltilir (stok defterinde ikisi de görünür).
 */
const { id: storeId, params: magazaParams } = useMagaza();
const toast = useToastStore();

const sekme = ref("kabuller");
const result = ref({ items: [], total: 0, page: 1, pages: 1 });
const tedarikciler = ref([]);
const loading = ref(true);
const filters = reactive({ q: "", page: 1 });

async function kabulleriYukle() {
  loading.value = true;
  try {
    result.value = await api.get(`/stores/${storeId.value}/goods-receipts${query(filters)}`);
  } catch (e) {
    toast.error(e.message);
  } finally {
    loading.value = false;
  }
}

async function tedarikcileriYukle() {
  try {
    tedarikciler.value = (await api.get(`/stores/${storeId.value}/suppliers`)).items;
  } catch (e) {
    toast.error(e.message);
  }
}

/* ---------------- yeni kabul ---------------- */

const formAcik = ref(false);
const hata = ref("");
const kaydediliyor = ref(false);
const kabul = reactive({ supplierId: "", invoiceNumber: "", invoiceDate: "", note: "" });
const satirlar = ref([]);
const arama = ref("");
const adaylar = ref([]);
let aramaZamani = null;

const aktifTedarikciler = computed(() => tedarikciler.value.filter((t) => t.active));
const toplam = computed(() =>
  satirlar.value.reduce((t, s) => t + Math.round((Number(String(s.unitCost).replace(",", ".")) || 0) * 100) * (Number(s.quantity) || 0), 0)
);

watch(arama, (q) => {
  clearTimeout(aramaZamani);
  if (q.trim().length < 2) {
    adaylar.value = [];
    return;
  }
  aramaZamani = setTimeout(async () => {
    try {
      const r = await api.get(`/stores/${storeId.value}/products${query({ q: q.trim(), pageSize: 8 })}`);
      const secili = new Set(satirlar.value.map((s) => s.productId));
      adaylar.value = r.items.filter((p) => !secili.has(p.id) && p.status !== "archived");
    } catch {
      adaylar.value = [];
    }
  }, 250);
});

function satirEkle(p) {
  satirlar.value.push({ productId: p.id, name: p.name, sku: p.sku, stock: p.stock, quantity: 1, unitCost: "" });
  arama.value = "";
  adaylar.value = [];
}

function formuSifirla() {
  Object.assign(kabul, { supplierId: "", invoiceNumber: "", invoiceDate: "", note: "" });
  satirlar.value = [];
  hata.value = "";
}

async function kaydet() {
  hata.value = "";
  if (!satirlar.value.length) {
    hata.value = "En az bir ürün ekleyin.";
    return;
  }
  kaydediliyor.value = true;
  try {
    const sonuc = await api.post(`/stores/${storeId.value}/goods-receipts`, {
      supplierId: kabul.supplierId,
      invoiceNumber: kabul.invoiceNumber || undefined,
      invoiceDate: kabul.invoiceDate || undefined,
      note: kabul.note || undefined,
      items: satirlar.value.map((s) => ({
        productId: s.productId,
        quantity: Number(s.quantity),
        unitCost: String(s.unitCost).replace(",", ".")
      }))
    });
    toast.success(`${sonuc.reference}: ${sonuc.unitCount} adet stoğa girdi.`);
    formuSifirla();
    formAcik.value = false;
    filters.page = 1;
    await Promise.all([kabulleriYukle(), tedarikcileriYukle()]);
  } catch (e) {
    hata.value = e.message;
  } finally {
    kaydediliyor.value = false;
  }
}

/* ---------------- tedarikçiler ---------------- */

const yeniTedarikci = reactive({ name: "", taxNumber: "", note: "", email: "" });
const tedarikciHata = ref("");

const tedarikciEkleniyor = ref(false);
async function tedarikciEkle() {
  if (tedarikciEkleniyor.value) return;
  tedarikciEkleniyor.value = true;
  tedarikciHata.value = "";
  try {
    const t = await api.post(`/stores/${storeId.value}/suppliers`, {
      name: yeniTedarikci.name,
      taxNumber: yeniTedarikci.taxNumber || undefined,
      note: yeniTedarikci.note || undefined,
      email: yeniTedarikci.email || undefined
    });
    toast.success(`${t.name} eklendi.`);
    Object.assign(yeniTedarikci, { name: "", taxNumber: "", note: "", email: "" });
    await tedarikcileriYukle();
    if (!kabul.supplierId) kabul.supplierId = t.id;
  } catch (e) {
    tedarikciHata.value = e.message;
  } finally {
    tedarikciEkleniyor.value = false;
  }
}

/* Tedarikçi başına tek işlem: açıp kapama çift tıklamayla eski haline dönmesin. */
const tedarikciDegisen = reactive({});
async function tedarikciDurumu(t) {
  if (tedarikciDegisen[t.id]) return;
  tedarikciDegisen[t.id] = true;
  try {
    const r = await api.patch(`/stores/${storeId.value}/suppliers/${t.id}`, { active: !t.active });
    toast.success(r.message);
    await tedarikcileriYukle();
  } catch (e) {
    toast.error(e.message);
  } finally {
    delete tedarikciDegisen[t.id];
  }
}

let aramaGecikme = null;
watch(
  () => filters.q,
  () => {
    clearTimeout(aramaGecikme);
    aramaGecikme = setTimeout(() => {
      filters.page = 1;
      kabulleriYukle();
    }, 300);
  }
);
watch(() => filters.page, kabulleriYukle);
watch(
  () => storeId.value,
  () => Promise.all([kabulleriYukle(), tedarikcileriYukle()])
);
onMounted(() => Promise.all([kabulleriYukle(), tedarikcileriYukle()]));
</script>

<template>
  <div>
    <PageHeader title="Mal kabul" description="Tedarikçiden gelen ürünü stoğa alın; alış fiyatı ürünün geçmişine yazılır.">
      <template #actions>
        <button
          v-if="sekme === 'kabuller'"
          type="button"
          class="btn-primary"
          @click="formAcik = !formAcik"
        >
          {{ formAcik ? "Vazgeç" : "Yeni mal kabul" }}
        </button>
      </template>
    </PageHeader>

    <div class="mb-4 flex gap-2" role="tablist" aria-label="Bölüm">
      <button
        v-for="s in [{ d: 'kabuller', a: 'Kabuller' }, { d: 'tedarikciler', a: 'Tedarikçiler' }]"
        :key="s.d"
        type="button"
        role="tab"
        :aria-selected="sekme === s.d"
        class="rounded-full px-3 py-1.5 text-sm font-medium"
        :class="sekme === s.d ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-700'"
        @click="sekme = s.d"
      >
        {{ s.a }}
      </button>
    </div>

    <!-- Yeni kabul -->
    <form v-if="sekme === 'kabuller' && formAcik" class="card mb-6 space-y-5 p-5" @submit.prevent="kaydet">
      <AlertBox v-if="hata" tone="error">{{ hata }}</AlertBox>
      <AlertBox v-if="!aktifTedarikciler.length" tone="info">
        Önce bir tedarikçi ekleyin:
        <button type="button" class="font-semibold underline" @click="sekme = 'tedarikciler'">Tedarikçiler</button>
      </AlertBox>

      <div class="grid gap-4 sm:grid-cols-3">
        <FormField id="tedarikci" label="Tedarikçi" required>
          <select id="tedarikci" v-model="kabul.supplierId" class="field" required>
            <option value="" disabled>Seçin</option>
            <option v-for="t in aktifTedarikciler" :key="t.id" :value="t.id">{{ t.name }}</option>
          </select>
        </FormField>
        <FormField id="fatura" label="Fatura numarası">
          <input id="fatura" v-model="kabul.invoiceNumber" type="text" class="field" maxlength="50" />
        </FormField>
        <FormField id="faturaTarihi" label="Fatura tarihi">
          <input id="faturaTarihi" v-model="kabul.invoiceDate" type="date" class="field" />
        </FormField>
      </div>

      <div>
        <FormField id="urunAra" label="Ürün ekle" hint="Ad ya da stok koduyla arayın (en az 2 harf).">
          <input id="urunAra" v-model="arama" type="search" class="field" autocomplete="off" />
        </FormField>
        <ul v-if="adaylar.length" class="mt-1 divide-y divide-ink-100 rounded-lg border border-ink-200">
          <li v-for="p in adaylar" :key="p.id">
            <button type="button" class="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-ink-50" @click="satirEkle(p)">
              <span class="min-w-0 flex-1 truncate">{{ p.name }}</span>
              <span class="shrink-0 text-xs text-ink-500">stok {{ p.stock }}</span>
            </button>
          </li>
        </ul>
      </div>

      <ul v-if="satirlar.length" class="divide-y divide-ink-100 rounded-lg border border-ink-200">
        <li v-for="(s, i) in satirlar" :key="s.productId" class="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_96px_128px_auto]">
          <div class="col-span-2 min-w-0 sm:col-span-1">
            <p class="truncate text-sm font-medium text-ink-900">{{ s.name }}</p>
            <p class="text-xs text-ink-500">şu an stok {{ s.stock }}<template v-if="s.sku"> · {{ s.sku }}</template></p>
          </div>
          <div class="grid grid-cols-2 gap-3 sm:contents">
            <label class="text-xs text-ink-600">
              Adet
              <input v-model="s.quantity" type="number" min="1" max="100000" step="1" class="field mt-1" required />
            </label>
            <label class="text-xs text-ink-600">
              Birim alış (TL)
              <input v-model="s.unitCost" type="text" inputmode="decimal" class="field mt-1" required placeholder="0.00" />
            </label>
          </div>
          <button type="button" class="btn-secondary text-xs" :aria-label="`${s.name} satırını kaldır`" @click="satirlar.splice(i, 1)">Kaldır</button>
        </li>
      </ul>

      <FormField id="kabulNotu" label="Not">
        <textarea id="kabulNotu" v-model="kabul.note" rows="2" class="field" maxlength="500" />
      </FormField>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-sm text-ink-600">
          Toplam alış: <strong class="text-ink-900">{{ money(toplam) }}</strong>
          · {{ satirlar.reduce((t, s) => t + (Number(s.quantity) || 0), 0) }} adet
        </p>
        <button type="submit" class="btn-primary" :disabled="kaydediliyor || !satirlar.length || !kabul.supplierId">
          {{ kaydediliyor ? "Kaydediliyor…" : "Stoğa al" }}
        </button>
      </div>
      <p class="text-xs text-ink-500">Kaydedilen kabul değiştirilemez. Hatalı girişi ürün formundaki stokla düzeltin.</p>
    </form>

    <!-- Kabul listesi -->
    <template v-if="sekme === 'kabuller'">
      <input
        v-model="filters.q"
        type="search"
        class="field mb-4"
        placeholder="Kabul no, fatura no ya da tedarikçi"
        aria-label="Kabullerde ara"
      />
      <LoadingBlock v-if="loading && !result.items.length" />
      <EmptyState
        v-else-if="!result.items.length"
        :title="filters.q ? 'Sonuç yok' : 'Henüz mal kabul yok'"
        :description="filters.q ? 'Aramayı değiştirin.' : 'Tedarikçiden gelen ürünü stoğa almak için yeni mal kabul açın.'"
        icon="belge"
      />
      <ul v-else class="space-y-3">
        <li v-for="r in result.items" :key="r.id">
          <RouterLink
            :to="{ name: 'store-goods-receipt', params: { ...magazaParams, receiptRef: r.reference } }"
            class="card flex flex-wrap items-center gap-3 p-4 hover:border-brand-300"
          >
            <div class="min-w-0 flex-1">
              <p class="font-mono text-sm font-semibold text-ink-900">{{ r.reference }}</p>
              <p class="truncate text-sm text-ink-700">{{ r.supplierName }}<template v-if="r.invoiceNumber"> · fatura {{ r.invoiceNumber }}</template></p>
              <p class="text-xs text-ink-500">{{ formatDate(r.createdAt) }} · {{ r.lineCount }} ürün, {{ r.unitCount }} adet</p>
            </div>
            <span class="shrink-0 font-semibold text-ink-900">{{ money(r.totalCost) }}</span>
          </RouterLink>
        </li>
      </ul>
      <PaginationBar
        v-if="result.pages > 1"
        :page="result.page"
        :pages="result.pages"
        :total="result.total"
        unit="kabul"
        @change="(n) => (filters.page = n)"
      />
    </template>

    <!-- Tedarikçiler -->
    <template v-else>
      <form class="card mb-6 p-5" @submit.prevent="tedarikciEkle">
        <h2 class="mb-4 text-base font-semibold text-ink-900">Tedarikçi ekle</h2>
        <AlertBox v-if="tedarikciHata" tone="error" class="mb-4">{{ tedarikciHata }}</AlertBox>
        <div class="grid gap-4 sm:grid-cols-3">
          <FormField id="tAd" label="Ad" required>
            <input id="tAd" v-model="yeniTedarikci.name" type="text" class="field" required maxlength="150" />
          </FormField>
          <FormField id="tVkn" label="Vergi numarası" hint="10 ya da 11 hane, isteğe bağlı.">
            <input id="tVkn" v-model="yeniTedarikci.taxNumber" type="text" inputmode="numeric" class="field" maxlength="13" />
          </FormField>
          <FormField id="tEposta" label="E-posta" hint="Siparişleri göndermek için, isteğe bağlı.">
            <input id="tEposta" v-model="yeniTedarikci.email" type="email" class="field" maxlength="254" />
          </FormField>
          <FormField id="tNot" label="Not">
            <input id="tNot" v-model="yeniTedarikci.note" type="text" class="field" maxlength="500" />
          </FormField>
        </div>
        <button type="submit" class="btn-primary mt-4" :disabled="tedarikciEkleniyor">Tedarikçiyi ekle</button>
      </form>

      <EmptyState v-if="!tedarikciler.length" title="Henüz tedarikçi yok" description="Mal kabul için önce tedarikçi ekleyin." icon="kullanicilar" />
      <ul v-else class="space-y-3">
        <li v-for="t in tedarikciler" :key="t.id" class="card flex flex-wrap items-center gap-3 p-4">
          <div class="min-w-0 flex-1">
            <p class="flex flex-wrap items-center gap-2">
              <span class="font-semibold text-ink-900">{{ t.name }}</span>
              <span v-if="!t.active" class="rounded-full bg-ink-100 px-2 py-0.5 text-xs text-ink-600">Pasif</span>
            </p>
            <p class="text-xs text-ink-500">
              <template v-if="t.taxNumber">VKN {{ t.taxNumber }} · </template>{{ t.receipts }} kabul · toplam {{ money(t.totalCost) }}
              <template v-if="t.lastReceiptAt"> · son {{ formatDate(t.lastReceiptAt) }}</template>
            </p>
          </div>
          <button type="button" class="btn-secondary text-sm" :disabled="tedarikciDegisen[t.id]" @click="tedarikciDurumu(t)">
            {{ t.active ? "Pasife al" : "Etkinleştir" }}
          </button>
        </li>
      </ul>
    </template>
  </div>
</template>
