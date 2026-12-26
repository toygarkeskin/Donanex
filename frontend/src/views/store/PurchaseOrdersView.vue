<script setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { api, query } from "../../lib/api";
import { useMagaza } from "../../lib/magaza";
import { money, formatDate } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import { useAuthStore } from "../../stores/auth";
import PageHeader from "../../components/PageHeader.vue";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import EmptyState from "../../components/EmptyState.vue";
import ConfirmDialog from "../../components/ConfirmDialog.vue";

/*
 * Satın alma siparişi: taslak → verildi → alındı. Stok yalnız mal kabulle girer;
 * "Kalanı kabul et" sipariş kalemlerinin kalan adedini tek kabul olarak kaydeder
 * (kısmi teslimat için mal kabul sayfasından siparişsiz kabul de yapılabilir).
 */
const { id: storeId, params } = useMagaza();
const toast = useToastStore();
const auth = useAuthStore();

const DURUM = { draft: "Taslak", ordered: "Verildi", received: "Alındı", cancelled: "İptal" };
const liste = ref([]);
const tedarikciler = ref([]);
const loading = ref(true);
const durum = ref("");
const secili = ref(null);

/*
 * Tek seferde tek işlem. Eskiden bu işlemlerin hiçbirinde meşgul bayrağı yoktu: çift tıklama
 * iki taslak sipariş, tedarikçiye iki e-posta ya da iki mal kabul (çift stok girişi) üretebilirdi.
 * Biri sürerken diğerleri de başlamaz; ilgili düğmeler `isleniyor` ile kapanır.
 */
const isleniyor = ref(false);
async function tek(is) {
  if (isleniyor.value) return;
  isleniyor.value = true;
  try {
    await is();
  } finally {
    isleniyor.value = false;
  }
}

async function yukle() {
  loading.value = true;
  try {
    const [l, t] = await Promise.all([
      api.get(`/stores/${storeId.value}/purchase-orders${query({ status: durum.value || undefined })}`),
      api.get(`/stores/${storeId.value}/suppliers`)
    ]);
    liste.value = l.items;
    esik.value = l.approvalThresholdCents ? String(l.approvalThresholdCents / 100) : "";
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

const DURUM_MESAJI = {
  ordered: "Sipariş verildi olarak işaretlendi.",
  received: "Sipariş kapatıldı; gelmeyen ürünler beklenmiyor.",
  cancelled: "Sipariş iptal edildi."
};
// Kısmen gelen sipariş: tedarikçi kalanı göndermeyecekse sipariş açık kalmasın.
const kapatmaSoruluyor = ref(false);
async function kalaniBekleme() {
  await durumVer("received");
  kapatmaSoruluyor.value = false;
}

const durumVer = (hedef) =>
  tek(async () => {
    try {
      await api.post(`/stores/${storeId.value}/purchase-orders/${secili.value.id}/status`, { status: hedef });
      toast.success(DURUM_MESAJI[hedef]);
      await Promise.all([yukle(), ac(secili.value)]);
    } catch (e) {
      toast.error(e.message);
    }
  });

const gerekliOnay = computed(
  () => secili.value?.status === "draft" && secili.value.approvalThresholdCents != null && secili.value.total.cents >= secili.value.approvalThresholdCents
);

// Oluşturan ya da son düzenleyen onaylayamaz (sunucu da reddeder): düğme yerine açıklama gösterilir.
const kendiSiparisim = computed(() =>
  Boolean(secili.value && auth.user?.id && [secili.value.createdBy, secili.value.editedBy].includes(auth.user.id))
);
const onayBekliyor = computed(() => gerekliOnay.value && !secili.value.approvedAt);

const onayla = () =>
  tek(async () => {
    try {
      await api.post(`/stores/${storeId.value}/purchase-orders/${secili.value.id}/approve`, {});
      toast.success("Sipariş onaylandı.");
      await ac(secili.value);
    } catch (e) {
      toast.error(e.message);
    }
  });

// Erişim jetonu bellekte: düz bağlantı 401 alır, dosya jetonla çekilir.
async function pdfIndir() {
  try {
    await api.download(`/stores/${storeId.value}/purchase-orders/${secili.value.id}/pdf`, `${secili.value.reference}.pdf`);
  } catch (e) {
    toast.error(e.message);
  }
}

/* Onay eşiği: bu tutar ve üstü, siparişi oluşturandan farklı bir yetkilinin onayını ister. Boş = kapalı. */
const esik = ref("");
async function esikKaydet() {
  try {
    const metin = String(esik.value ?? "").trim().replace(",", ".");
    const r = await api.put(`/stores/${storeId.value}/purchase-order-approval-threshold`, { threshold: metin || null });
    esik.value = r.approvalThresholdCents ? String(r.approvalThresholdCents / 100) : "";
    toast.success(r.approvalThresholdCents ? "Onay eşiği kaydedildi." : "Onay eşiği kapatıldı.");
    if (secili.value) await ac(secili.value);
  } catch (e) {
    toast.error(e.message);
  }
}

const tedarikciyeGonder = () =>
  tek(async () => {
    try {
      await api.post(`/stores/${storeId.value}/purchase-orders/${secili.value.id}/send`, {});
      toast.success("Sipariş tedarikçiye gönderildi.");
      await ac(secili.value);
    } catch (e) {
      toast.error(e.message);
    }
  });

const kalaniKabulEt = () =>
  tek(async () => {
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
  });

/* ---------------- yeni / taslak düzenleme ---------------- */

const formAcik = ref(false);
const duzenlenen = ref(null);
const hata = ref("");
const yeni = reactive({ supplierId: "", expectedDate: "", note: "", discountPercent: 0, vatPercent: 0 });
const KDV = [0, 1, 10, 20];
/** Ara toplam − iskonto + KDV (oran grubuna göre, iskontolu tutar üzerinden); sunucudaki formülle aynı. */
function dokum(satirlarListe, iskonto, siparisKdv) {
  const d = Number(iskonto) || 0;
  const gruplar = new Map();
  let ara = 0;
  for (const s of satirlarListe) {
    const tutar = s.cents;
    const oran = s.vatPercent === "" || s.vatPercent === null || s.vatPercent === undefined ? Number(siparisKdv) || 0 : Number(s.vatPercent);
    ara += tutar;
    gruplar.set(oran, (gruplar.get(oran) ?? 0) + tutar);
  }
  const isk = Math.round((ara * d) / 100);
  let vergi = 0;
  for (const [oran, tutar] of gruplar) vergi += Math.round((tutar * (100 - d) * oran) / 10000);
  return { ara, isk, vergi, toplam: ara - isk + vergi };
}
const formSatirlari = computed(() =>
  satirlar.value.map((s) => ({
    cents: Math.round((Number(String(s.unitCost).replace(",", ".")) || 0) * 100) * (Number(s.quantity) || 0),
    vatPercent: s.vatPercent
  }))
);
const formDokum = computed(() => dokum(formSatirlari.value, yeni.discountPercent, yeni.vatPercent));
const satirlar = ref([]);
const arama = ref("");
const adaylar = ref([]);
const aramaBos = ref(false);
let aramaZamani = null;

watch(arama, (q) => {
  clearTimeout(aramaZamani);
  aramaBos.value = false;
  if (q.trim().length < 2) {
    adaylar.value = [];
    return;
  }
  aramaZamani = setTimeout(async () => {
    try {
      const r = await api.get(`/stores/${storeId.value}/products${query({ q: q.trim(), pageSize: 8 })}`);
      const var_ = new Set(satirlar.value.map((s) => s.productId));
      adaylar.value = r.items.filter((p) => !var_.has(p.id) && p.status !== "archived");
      aramaBos.value = adaylar.value.length === 0;
    } catch {
      adaylar.value = [];
    }
  }, 250);
});

function satirEkle(p) {
  satirlar.value.push({ productId: p.id, name: p.name, quantity: 1, unitCost: "", vatPercent: "" });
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
  satirlar.value = o.items.map((k) => ({ productId: k.productId, name: k.name, quantity: k.ordered, unitCost: String((k.unitCost.cents ?? 0) / 100), vatPercent: k.vatPercent ?? "" }));
  hata.value = "";
  formAcik.value = true;
}

const kaydet = () => tek(kaydetGercek);

async function kaydetGercek() {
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
    items: satirlar.value.map((s) => ({ productId: s.productId, quantity: Number(s.quantity), unitCost: String(s.unitCost).replace(",", "."), vatPercent: s.vatPercent === "" ? undefined : Number(s.vatPercent) }))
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
          <p v-if="!tedarikciler.length" class="mt-1 text-xs text-ink-500">
            Henüz tedarikçi yok.
            <RouterLink :to="{ name: 'store-goods-receipts', params }" class="font-medium text-brand-700 underline">Mal kabul → Tedarikçiler</RouterLink>
            bölümünden ekleyin.
          </p>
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
      <p v-if="aramaBos" class="text-sm text-ink-500" role="status">Bu aramayla eşleşen ürün bulunamadı.</p>
      <ul v-if="adaylar.length" class="divide-y divide-ink-200 rounded-lg border border-ink-200 text-sm">
        <li v-for="p in adaylar" :key="p.id"><button type="button" class="w-full px-3 py-2 text-left hover:bg-ink-50" @click="satirEkle(p)">{{ p.name }}</button></li>
      </ul>
      <div v-if="satirlar.length" class="overflow-x-auto">
      <table class="w-full min-w-[36rem] text-left text-sm">
        <thead class="text-xs uppercase text-ink-500"><tr><th class="py-2">Ürün</th><th class="py-2">Adet</th><th class="py-2">Alış fiyatı (₺)</th><th class="py-2">KDV</th><th /></tr></thead>
        <tbody>
          <tr v-for="(s, i) in satirlar" :key="s.productId">
            <td class="py-1 pr-2">{{ s.name }}</td>
            <td class="py-1 pr-2"><input v-model.number="s.quantity" type="number" min="1" step="1" class="field w-24" :aria-label="`${s.name} adet`" /></td>
            <td class="py-1 pr-2"><input v-model="s.unitCost" inputmode="decimal" class="field w-28" :aria-label="`${s.name} alış fiyatı`" required /></td>
            <td class="py-1 pr-2"><select v-model="s.vatPercent" class="field w-40" :aria-label="`${s.name} KDV`"><option value="">Sipariş oranı</option><option v-for="k in KDV" :key="k" :value="k">%{{ k }}</option></select></td>
            <td class="py-1"><button type="button" class="btn-ghost" @click="satirlar.splice(i, 1)">Kaldır</button></td>
          </tr>
        </tbody>
      </table>
      </div>
      <div class="grid gap-4 sm:grid-cols-3">
        <FormField id="so-isk" label="İskonto (%)" hint="0–50, tam sayı">
          <input id="so-isk" v-model.number="yeni.discountPercent" type="number" min="0" max="50" step="1" class="field" />
        </FormField>
        <FormField id="so-kdv" label="KDV oranı">
          <select id="so-kdv" v-model.number="yeni.vatPercent" class="field"><option v-for="k in KDV" :key="k" :value="k">%{{ k }}</option></select>
        </FormField>
      </div>
      <p v-if="satirlar.length" class="text-sm text-ink-700">
        Ara toplam {{ money(formDokum.ara) }} · İskonto −{{ money(formDokum.isk) }} · KDV +{{ money(formDokum.vergi) }} ·
        Toplam: <strong>{{ money(formDokum.toplam) }}</strong>
      </p>
      <div class="flex gap-2">
        <button type="submit" class="btn-primary" :disabled="isleniyor">{{ isleniyor ? "Kaydediliyor…" : "Taslağı kaydet" }}</button>
        <button type="button" class="btn-secondary" @click="formAcik = false">Vazgeç</button>
      </div>
    </form>

    <form class="card mb-4 flex flex-wrap items-end gap-3 p-4" @submit.prevent="esikKaydet">
      <FormField id="so-esik" label="Onay eşiği (₺)" hint="Bu tutar ve üstü sipariş, oluşturandan farklı bir yetkilinin (mağaza sahibi) onayını ister; tek sahipli mağazada önce Çalışanlar'dan ikinci bir sahip ekleyin. Boş bırakılırsa onay istenmez.">
        <input id="so-esik" v-model="esik" inputmode="decimal" class="field w-40" />
      </FormField>
      <button type="submit" class="btn-secondary">Eşiği kaydet</button>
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
            <td class="p-3 font-medium text-brand-700">
              <!-- Gerçek düğme: klavye ve ekran okuyucu için; satırın fare tıklaması duruyor (.stop çift işlemi önler). -->
              <button type="button" class="hover:underline focus-visible:underline" @click.stop="ac(o)">{{ o.reference }}</button>
            </td>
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
      <!-- Dar ekranda sütunlar birbirine yapışmasın: yatay kaydırma ve sütun arası boşluk. -->
      <div class="overflow-x-auto">
        <table class="w-full min-w-[28rem] text-left text-sm">
          <thead class="text-xs uppercase text-ink-500"><tr><th class="py-2 pr-3">Ürün</th><th class="py-2 pr-3">Sipariş</th><th class="py-2 pr-3">Alınan</th><th class="py-2 pr-3">Kalan</th><th class="py-2">Alış</th></tr></thead>
          <tbody class="divide-y divide-ink-200">
            <tr v-for="k in secili.items" :key="k.productId"><td class="py-2 pr-3">{{ k.name }}</td><td class="py-2 pr-3">{{ k.ordered }}</td><td class="py-2 pr-3">{{ k.received }}</td><td class="py-2 pr-3">{{ k.remaining }}</td><td class="whitespace-nowrap py-2">{{ money(k.unitCost) }}</td></tr>
          </tbody>
        </table>
      </div>
      <p class="text-sm text-ink-700">
        İskonto %{{ secili.discountPercent }} · Varsayılan KDV %{{ secili.vatPercent }} · Toplam <strong>{{ money(secili.total) }}</strong>
        <template v-if="secili.approvedAt"> · Onaylandı {{ formatDate(secili.approvedAt) }}</template>
        <template v-if="secili.emailedAt"> · Tedarikçiye gönderildi {{ formatDate(secili.emailedAt) }}</template>
      </p>
      <p v-if="onayBekliyor" class="text-sm text-amber-700">
        Bu tutar onay eşiğini ({{ money(secili.approvalThresholdCents) }}) aşıyor: siparişi oluşturandan başka bir yetkili onaylamadan verilemez.
        <template v-if="kendiSiparisim"> Bu siparişi siz oluşturdunuz ya da son siz düzenlediniz; onay için mağazanın başka bir yetkilisinin bu sayfadan onaylaması gerekir.</template>
      </p>
      <p v-if="secili.receipts.length" class="text-sm text-ink-600">Bağlı kabuller: {{ secili.receipts.map((r) => r.reference).join(", ") }}</p>
      <div class="flex flex-wrap gap-2">
        <template v-if="secili.status === 'draft'">
          <button type="button" class="btn-secondary" @click="taslakDuzenle">Düzenle</button>
          <button v-if="onayBekliyor && !kendiSiparisim" type="button" class="btn-secondary" :disabled="isleniyor" @click="onayla">Onayla</button>
          <button type="button" class="btn-primary" :disabled="onayBekliyor || isleniyor" :title="onayBekliyor ? 'Önce başka bir yetkili onaylamalı' : undefined" @click="durumVer('ordered')">Siparişi ver</button>
        </template>
        <button v-if="secili.status !== 'draft'" type="button" class="btn-secondary" @click="pdfIndir">PDF indir</button>
        <button v-if="secili.status === 'ordered' || secili.status === 'received'" type="button" class="btn-secondary" :disabled="isleniyor" @click="tedarikciyeGonder">Tedarikçiye e-postayla gönder</button>
        <button v-if="secili.status === 'ordered'" type="button" class="btn-primary" :disabled="isleniyor" @click="kalaniKabulEt">Kalanı mal kabul et</button>
        <button v-if="secili.status === 'ordered' && secili.receipts.length" type="button" class="btn-secondary" :disabled="isleniyor" @click="kapatmaSoruluyor = true">Kalanı beklemeden kapat</button>
        <button v-if="secili.status === 'draft' || (secili.status === 'ordered' && !secili.receipts.length)" type="button" class="btn-secondary" :disabled="isleniyor" @click="durumVer('cancelled')">İptal et</button>
      </div>
    </section>

    <ConfirmDialog
      :open="kapatmaSoruluyor"
      :busy="isleniyor"
      title="Sipariş eksik kapatılsın mı?"
      message="Gelmeyen ürünler artık beklenmez ve bu siparişe yeni mal kabul yapılamaz. Stok değişmez."
      confirm-label="Kapat"
      @confirm="kalaniBekleme"
      @cancel="kapatmaSoruluyor = false"
    />
  </div>
</template>
