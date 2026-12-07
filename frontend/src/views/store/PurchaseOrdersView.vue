<script setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { api, query } from "../../lib/api";
import { useMagaza } from "../../lib/magaza";
import { money, formatDate } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import EmptyState from "../../components/EmptyState.vue";

/*
 * Satın alma siparişi: taslak → verildi → alındı. Stok yalnız mal kabulle girer;
 * "Kalanı kabul et" sipariş kalemlerinin kalan adedini tek kabul olarak kaydeder
 * (kısmi teslimat için mal kabul sayfasından siparişsiz kabul de yapılabilir).
 */
const { id: storeId } = useMagaza();
const toast = useToastStore();

const DURUM = { draft: "Taslak", ordered: "Verildi", received: "Alındı", cancelled: "İptal" };
const liste = ref([]);
const tedarikciler = ref([]);
const loading = ref(true);
const durum = ref("");
const secili = ref(null);

async function yukle() {
  loading.value = true;
  try {
    const [l, t] = await Promise.all([
      api.get(`/stores/${storeId.value}/purchase-orders${query({ status: durum.value || undefined })}`),
      api.get(`/stores/${storeId.value}/suppliers`)
    ]);
    liste.value = l.items;
    tedarikciler.value = t.items.filter((x) => x.active);
  } catch (e) {
    toast.error(e.message);
  } finally {
    loading.value = false;
  }
}

async function ac(o) {
  try {
    secili.value = await api.get(`/stores/${storeId.value}/purchase-orders/${o.id}`);
  } catch (e) {
    toast.error(e.message);
  }
}

async function durumVer(hedef) {
  try {
    await api.post(`/stores/${storeId.value}/purchase-orders/${secili.value.id}/status`, { status: hedef });
    toast.success(hedef === "ordered" ? "Sipariş verildi olarak işaretlendi." : "Sipariş iptal edildi.");
    await Promise.all([yukle(), ac(secili.value)]);
  } catch (e) {
    toast.error(e.message);
  }
}

async function kalaniKabulEt() {
  const kalemler = secili.value.items.filter((k) => k.remaining > 0);
  try {
    const s = await api.post(`/stores/${storeId.value}/goods-receipts`, {
      supplierId: secili.value.supplierId,
      purchaseOrderId: secili.value.id,
      items: kalemler.map((k) => ({ productId: k.productId, quantity: k.remaining, unitCost: String((k.unitCost.cents ?? 0) / 100) }))
    });
    toast.success(`${s.reference}: ${s.unitCount} adet stoğa girdi.`);
    await Promise.all([yukle(), ac(secili.value)]);
  } catch (e) {
    toast.error(e.message);
  }
}

/* ---------------- yeni / taslak düzenleme ---------------- */

const formAcik = ref(false);
const duzenlenen = ref(null);
const hata = ref("");
const yeni = reactive({ supplierId: "", expectedDate: "", note: "", discountPercent: 0, vatPercent: 0 });
const KDV = [0, 1, 10, 20];
/** Ara toplam − iskonto + KDV (iskontolu tutar üzerinden); sunucudaki hesapla aynı. */
function dokum(araCents, iskonto, kdv) {
  const isk = Math.round((araCents * (Number(iskonto) || 0)) / 100);
  const net = araCents - isk;
  const vergi = Math.round((net * (Number(kdv) || 0)) / 100);
  return { ara: araCents, isk, net, vergi, toplam: net + vergi };
}
const satirlar = ref([]);
const arama = ref("");
const adaylar = ref([]);
let aramaZamani = null;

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
      const var_ = new Set(satirlar.value.map((s) => s.productId));
      adaylar.value = r.items.filter((p) => !var_.has(p.id) && p.status !== "archived");
    } catch {
      adaylar.value = [];
    }
  }, 250);
});

function satirEkle(p) {
  satirlar.value.push({ productId: p.id, name: p.name, quantity: 1, unitCost: "" });
  arama.value = "";
  adaylar.value = [];
}

function yeniAc() {
  duzenlenen.value = null;
  Object.assign(yeni, { supplierId: "", expectedDate: "", note: "", discountPercent: 0, vatPercent: 0 });
  satirlar.value = [];
  hata.value = "";
  formAcik.value = true;
}

function taslakDuzenle() {
  const o = secili.value;
  duzenlenen.value = o.id;
  Object.assign(yeni, { supplierId: o.supplierId, expectedDate: o.expectedDate ?? "", note: o.note ?? "", discountPercent: o.discountPercent ?? 0, vatPercent: o.vatPercent ?? 0 });
  satirlar.value = o.items.map((k) => ({ productId: k.productId, name: k.name, quantity: k.ordered, unitCost: String((k.unitCost.cents ?? 0) / 100) }));
  hata.value = "";
  formAcik.value = true;
}

async function kaydet() {
  hata.value = "";
  if (!satirlar.value.length) {
    hata.value = "En az bir ürün ekleyin.";
    return;
  }
  const govde = {
    supplierId: yeni.supplierId,
    expectedDate: yeni.expectedDate || undefined,
    note: yeni.note || undefined,
    discountPercent: Number(yeni.discountPercent) || 0,
    vatPercent: Number(yeni.vatPercent) || 0,
    items: satirlar.value.map((s) => ({ productId: s.productId, quantity: Number(s.quantity), unitCost: String(s.unitCost).replace(",", ".") }))
  };
  try {
    const yol = `/stores/${storeId.value}/purchase-orders`;
    const s = duzenlenen.value ? await api.put(`${yol}/${duzenlenen.value}`, govde) : await api.post(yol, govde);
    toast.success(`${s.reference} kaydedildi.`);
    formAcik.value = false;
    await yukle();
    await ac({ id: s.id });
  } catch (e) {
    hata.value = e.message;
  }
}

onMounted(yukle);
watch([storeId, durum], yukle);
</script>

<template>
  <div>
    <PageHeader title="Satın alma siparişleri" description="Tedarikçiye verilen siparişler; stok yalnız mal kabulle girer.">
      <template #actions><button type="button" class="btn-primary" @click="yeniAc">Yeni sipariş</button></template>
    </PageHeader>

    <form v-if="formAcik" class="card mb-6 space-y-4 p-5" @submit.prevent="kaydet">
      <h2 class="text-base font-semibold text-ink-900">{{ duzenlenen ? "Taslağı düzenle" : "Yeni sipariş (taslak)" }}</h2>
      <AlertBox v-if="hata" tone="error">{{ hata }}</AlertBox>
      <div class="grid gap-4 sm:grid-cols-3">
        <FormField id="so-ted" label="Tedarikçi" required>
          <select id="so-ted" v-model="yeni.supplierId" class="field" required>
            <option value="" disabled>Seçin</option>
            <option v-for="t in tedarikciler" :key="t.id" :value="t.id">{{ t.name }}</option>
          </select>
        </FormField>
        <FormField id="so-tarih" label="Beklenen teslim">
          <input id="so-tarih" v-model="yeni.expectedDate" type="date" class="field" />
        </FormField>
        <FormField id="so-not" label="Not">
          <input id="so-not" v-model="yeni.note" class="field" maxlength="500" />
        </FormField>
      </div>
      <FormField id="so-ara" label="Ürün ekle (ad ya da SKU)">
        <input id="so-ara" v-model="arama" class="field" autocomplete="off" />
      </FormField>
      <ul v-if="adaylar.length" class="divide-y divide-ink-200 rounded-lg border border-ink-200 text-sm">
        <li v-for="p in adaylar" :key="p.id"><button type="button" class="w-full px-3 py-2 text-left hover:bg-ink-50" @click="satirEkle(p)">{{ p.name }}</button></li>
      </ul>
      <table v-if="satirlar.length" class="w-full text-left text-sm">
        <thead class="text-xs uppercase text-ink-500"><tr><th class="py-2">Ürün</th><th class="py-2">Adet</th><th class="py-2">Alış fiyatı (₺)</th><th /></tr></thead>
        <tbody>
          <tr v-for="(s, i) in satirlar" :key="s.productId">
            <td class="py-1 pr-2">{{ s.name }}</td>
            <td class="py-1 pr-2"><input v-model.number="s.quantity" type="number" min="1" step="1" class="field w-24" :aria-label="`${s.name} adet`" /></td>
            <td class="py-1 pr-2"><input v-model="s.unitCost" inputmode="decimal" class="field w-28" :aria-label="`${s.name} alış fiyatı`" required /></td>
            <td class="py-1"><button type="button" class="btn-ghost" @click="satirlar.splice(i, 1)">Kaldır</button></td>
          </tr>
        </tbody>
      </table>
      <div class="grid gap-4 sm:grid-cols-3">
        <FormField id="so-isk" label="İskonto (%)" hint="0–50, tam sayı">
          <input id="so-isk" v-model.number="yeni.discountPercent" type="number" min="0" max="50" step="1" class="field" />
        </FormField>
        <FormField id="so-kdv" label="KDV oranı">
          <select id="so-kdv" v-model.number="yeni.vatPercent" class="field"><option v-for="k in KDV" :key="k" :value="k">%{{ k }}</option></select>
        </FormField>
      </div>
      <p v-if="satirlar.length" class="text-sm text-ink-700">
        Ara toplam {{ money(toplam) }} · İskonto −{{ money(dokum(toplam, yeni.discountPercent, yeni.vatPercent).isk) }} · KDV +{{ money(dokum(toplam, yeni.discountPercent, yeni.vatPercent).vergi) }} ·
        Toplam: <strong>{{ money(dokum(toplam, yeni.discountPercent, yeni.vatPercent).toplam) }}</strong>
      </p>
      <div class="flex gap-2">
        <button type="submit" class="btn-primary">Taslağı kaydet</button>
        <button type="button" class="btn-secondary" @click="formAcik = false">Vazgeç</button>
      </div>
    </form>

    <label class="text-sm text-ink-700" for="so-durum">Durum
      <select id="so-durum" v-model="durum" class="field ml-2 w-40">
        <option value="">Hepsi</option>
        <option v-for="(ad, kod) in DURUM" :key="kod" :value="kod">{{ ad }}</option>
      </select>
    </label>

    <LoadingBlock v-if="loading" :rows="3" />
    <EmptyState v-else-if="!liste.length" title="Sipariş yok" description="Yeni sipariş oluşturarak başlayın." />
    <div v-else class="card mt-4 overflow-x-auto">
      <table class="w-full text-left text-sm">
        <thead class="text-xs uppercase text-ink-500"><tr><th class="p-3">No</th><th class="p-3">Tedarikçi</th><th class="p-3">Durum</th><th class="p-3">Kalem</th><th class="p-3">Tutar</th><th class="p-3">Beklenen</th></tr></thead>
        <tbody class="divide-y divide-ink-200">
          <tr v-for="o in liste" :key="o.id" class="cursor-pointer hover:bg-ink-50" @click="ac(o)">
            <td class="p-3 font-medium text-brand-700">{{ o.reference }}</td>
            <td class="p-3">{{ o.supplier }}</td>
            <td class="p-3">{{ DURUM[o.status] }}</td>
            <td class="p-3">{{ o.lineCount }}</td>
            <td class="p-3">{{ money(o.total) }}</td>
            <td class="p-3">{{ o.expectedDate ? formatDate(o.expectedDate, false) : "—" }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <section v-if="secili" class="card mt-6 space-y-3 p-5" aria-labelledby="so-detay">
      <h2 id="so-detay" class="text-base font-semibold text-ink-900">{{ secili.reference }} · {{ secili.supplier }} · {{ DURUM[secili.status] }}</h2>
      <p v-if="secili.note" class="text-sm text-ink-600">{{ secili.note }}</p>
      <table class="w-full text-left text-sm">
        <thead class="text-xs uppercase text-ink-500"><tr><th class="py-2">Ürün</th><th class="py-2">Sipariş</th><th class="py-2">Alınan</th><th class="py-2">Kalan</th><th class="py-2">Alış</th></tr></thead>
        <tbody class="divide-y divide-ink-200">
          <tr v-for="k in secili.items" :key="k.productId"><td class="py-2">{{ k.name }}</td><td class="py-2">{{ k.ordered }}</td><td class="py-2">{{ k.received }}</td><td class="py-2">{{ k.remaining }}</td><td class="py-2">{{ money(k.unitCost) }}</td></tr>
        </tbody>
      </table>
      <p class="text-sm text-ink-700">
        İskonto %{{ secili.discountPercent }} · KDV %{{ secili.vatPercent }} ·
        Toplam <strong>{{ money(dokum(secili.items.reduce((t, k) => t + k.ordered * (k.unitCost.cents ?? 0), 0), secili.discountPercent, secili.vatPercent).toplam) }}</strong>
      </p>
      <p v-if="secili.receipts.length" class="text-sm text-ink-600">Bağlı kabuller: {{ secili.receipts.map((r) => r.reference).join(", ") }}</p>
      <div class="flex flex-wrap gap-2">
        <template v-if="secili.status === 'draft'">
          <button type="button" class="btn-secondary" @click="taslakDuzenle">Düzenle</button>
          <button type="button" class="btn-primary" @click="durumVer('ordered')">Siparişi ver</button>
        </template>
        <button v-if="secili.status === 'ordered'" type="button" class="btn-primary" @click="kalaniKabulEt">Kalanı mal kabul et</button>
        <button v-if="secili.status === 'draft' || (secili.status === 'ordered' && !secili.receipts.length)" type="button" class="btn-secondary" @click="durumVer('cancelled')">İptal et</button>
      </div>
    </section>
  </div>
</template>
