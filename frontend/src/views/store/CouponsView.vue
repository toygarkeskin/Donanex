<script setup>
import { onMounted, reactive, ref, watch } from "vue";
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
 * Mağaza kuponları. İndirimi mağaza karşılar ve yalnızca bu mağazanın
 * ürünlerine uygulanır. Kupon açmak/kapatmak mağaza sahibinin işi; çalışan
 * listeyi görür, sunucu açma isteğini reddeder. Kullanılmış kupon silinmez
 * (geçmiş siparişlerin kaydı), kapatılır.
 */
const { id: storeId } = useMagaza();
const toast = useToastStore();

const result = ref({ items: [], total: 0, page: 1, pages: 1 });
const loading = ref(true);
const sayfa = ref(1);
const formAcik = ref(false);
const kaydediliyor = ref(false);
const hata = ref("");

const bos = () => ({
  code: "",
  kind: "percent",
  percent: 10,
  amount: "",
  minSubtotal: "",
  maxDiscount: "",
  endsAt: "",
  usageLimit: "",
  perUserLimit: 1
});
const form = reactive(bos());

async function load() {
  loading.value = true;
  try {
    result.value = await api.get(`/stores/${storeId.value}/coupons${query({ page: sayfa.value })}`);
  } catch (e) {
    toast.error(e.message);
  } finally {
    loading.value = false;
  }
}

async function olustur() {
  hata.value = "";
  kaydediliyor.value = true;
  try {
    const govde = {
      code: form.code,
      kind: form.kind,
      percent: form.kind === "percent" ? Number(form.percent) : undefined,
      amount: form.kind === "fixed" ? form.amount : undefined,
      minSubtotal: form.minSubtotal || undefined,
      maxDiscount: form.kind === "percent" ? form.maxDiscount || undefined : undefined,
      // Bitiş günü dahil: gün sonuna kadar geçerli.
      endsAt: form.endsAt ? new Date(`${form.endsAt}T23:59:59`).toISOString() : undefined,
      usageLimit: form.usageLimit || undefined,
      perUserLimit: form.perUserLimit || 1
    };
    const sonuc = await api.post(`/stores/${storeId.value}/coupons`, govde);
    toast.success(`${sonuc.code} kuponu oluşturuldu.`);
    Object.assign(form, bos());
    formAcik.value = false;
    sayfa.value = 1;
    await load();
  } catch (e) {
    hata.value = e.message;
  } finally {
    kaydediliyor.value = false;
  }
}

/*
 * Kupon başına tek işlem: açıp kapama çift tıklamayla iki kez gönderilirse kupon
 * eski haline döner (aç → kapat). İşlem sürerken o kuponun düğmesi kapalıdır.
 */
const degisen = reactive({});
async function durumDegistir(kupon) {
  if (degisen[kupon.id]) return;
  degisen[kupon.id] = true;
  try {
    const sonuc = await api.patch(`/stores/${storeId.value}/coupons/${kupon.id}`, { active: !kupon.active });
    toast.success(sonuc.message);
    await load();
  } catch (e) {
    toast.error(e.message);
  } finally {
    delete degisen[kupon.id];
  }
}

function indirimYazisi(k) {
  if (k.kind === "percent") return `%${k.value}${k.maxDiscount ? ` (en fazla ${money(k.maxDiscount)})` : ""}`;
  return money({ cents: k.value, amount: (k.value / 100).toFixed(2), currency: "TRY" });
}

function durum(k) {
  const simdi = Date.now();
  if (!k.active) return { ad: "Kapalı", sinif: "bg-ink-100 text-ink-600" };
  if (k.endsAt && new Date(k.endsAt).getTime() <= simdi) return { ad: "Süresi doldu", sinif: "bg-ink-100 text-ink-600" };
  if (new Date(k.startsAt).getTime() > simdi) return { ad: "Başlamadı", sinif: "bg-amber-50 text-amber-800" };
  if (k.usageLimit && k.used >= k.usageLimit) return { ad: "Hakkı doldu", sinif: "bg-ink-100 text-ink-600" };
  return { ad: "Geçerli", sinif: "bg-emerald-50 text-emerald-700" };
}

watch(sayfa, load);
watch(() => storeId.value, load);
onMounted(load);
</script>

<template>
  <div>
    <PageHeader title="Kuponlar" description="Müşterilerinize ödeme adımında yazacakları indirim kodları verin. İndirimi mağazanız karşılar.">
      <template #actions>
        <button type="button" class="btn-primary" @click="formAcik = !formAcik">
          {{ formAcik ? "Vazgeç" : "Kupon oluştur" }}
        </button>
      </template>
    </PageHeader>

    <form v-if="formAcik" class="card mb-6 p-5" @submit.prevent="olustur">
      <h2 class="mb-4 text-base font-semibold text-ink-900">Yeni kupon</h2>
      <AlertBox v-if="hata" tone="error" class="mb-4">{{ hata }}</AlertBox>
      <div class="grid gap-4 sm:grid-cols-2">
        <FormField id="kod" label="Kupon kodu" required hint="4–30 karakter: harf, rakam ve tire. Örnek: KIS10">
          <input id="kod" v-model="form.code" type="text" class="field font-mono uppercase" required minlength="4" maxlength="30" autocomplete="off" />
        </FormField>
        <FormField id="tur" label="İndirim türü" required>
          <select id="tur" v-model="form.kind" class="field">
            <option value="percent">Yüzde</option>
            <option value="fixed">Sabit tutar (TL)</option>
          </select>
        </FormField>
        <FormField v-if="form.kind === 'percent'" id="yuzde" label="İndirim yüzdesi" required hint="1 ile 90 arası.">
          <input id="yuzde" v-model="form.percent" type="number" min="1" max="90" step="1" class="field" required />
        </FormField>
        <FormField v-else id="tutar" label="İndirim tutarı (TL)" required>
          <input id="tutar" v-model="form.amount" type="text" inputmode="decimal" class="field" required placeholder="50.00" />
        </FormField>
        <FormField
          id="enAz"
          label="En az sepet tutarı (TL)"
          :required="form.kind === 'fixed'"
          :hint="form.kind === 'fixed' ? 'Sabit indirimde indirimden büyük olmalı.' : 'Yalnızca mağazanızın ürünleri sayılır.'"
        >
          <input id="enAz" v-model="form.minSubtotal" type="text" inputmode="decimal" class="field" :required="form.kind === 'fixed'" />
        </FormField>
        <FormField v-if="form.kind === 'percent'" id="enFazla" label="En fazla indirim (TL)" hint="Boş bırakılırsa sınır yok.">
          <input id="enFazla" v-model="form.maxDiscount" type="text" inputmode="decimal" class="field" />
        </FormField>
        <FormField id="bitis" label="Son geçerlilik günü" hint="Boş bırakılırsa süresiz.">
          <input id="bitis" v-model="form.endsAt" type="date" class="field" />
        </FormField>
        <FormField id="toplamSinir" label="Toplam kullanım sınırı" hint="Boş bırakılırsa sınırsız.">
          <input id="toplamSinir" v-model="form.usageLimit" type="number" min="1" step="1" class="field" />
        </FormField>
        <FormField id="kisiSinir" label="Kişi başı kullanım" required>
          <input id="kisiSinir" v-model="form.perUserLimit" type="number" min="1" step="1" class="field" required />
        </FormField>
      </div>
      <button type="submit" class="btn-primary mt-5" :disabled="kaydediliyor">
        {{ kaydediliyor ? "Oluşturuluyor…" : "Kuponu oluştur" }}
      </button>
    </form>

    <LoadingBlock v-if="loading && !result.items.length" />
    <EmptyState
      v-else-if="!result.items.length"
      title="Henüz kupon yok"
      description="İlk kuponunuzu oluşturun; müşteriler kodu ödeme adımında yazar."
      icon="etiket"
    />
    <ul v-else class="space-y-3">
      <li v-for="k in result.items" :key="k.id" class="card flex flex-wrap items-center gap-3 p-4">
        <div class="min-w-0 flex-1">
          <p class="flex flex-wrap items-center gap-2">
            <span class="font-mono text-base font-semibold text-ink-900">{{ k.code }}</span>
            <span class="rounded-full px-2 py-0.5 text-xs font-medium" :class="durum(k).sinif">{{ durum(k).ad }}</span>
          </p>
          <p class="mt-1 text-sm text-ink-700">
            {{ indirimYazisi(k) }}
            <template v-if="k.minSubtotal?.cents"> · en az {{ money(k.minSubtotal) }}</template>
          </p>
          <p class="mt-0.5 text-xs text-ink-500">
            {{ k.used }}{{ k.usageLimit ? ` / ${k.usageLimit}` : "" }} kullanım · toplam indirim {{ money(k.totalDiscount) }}
            · kişi başı {{ k.perUserLimit }}
            <template v-if="k.endsAt"> · son gün {{ formatDate(k.endsAt) }}</template>
          </p>
        </div>
        <button type="button" class="btn-secondary text-sm" :disabled="degisen[k.id]" @click="durumDegistir(k)">
          {{ k.active ? "Kapat" : "Aç" }}
        </button>
      </li>
    </ul>
    <PaginationBar
      v-if="result.pages > 1"
      :page="result.page"
      :pages="result.pages"
      :total="result.total"
      unit="kupon"
      @change="(n) => (sayfa = n)"
    />
  </div>
</template>
