<script setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import { api, query } from "../../lib/api";
import { useMagaza } from "../../lib/magaza";
import { money, PRODUCT_STATUS } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import ProductImage from "../../components/ProductImage.vue";
import StatusBadge from "../../components/StatusBadge.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import EmptyState from "../../components/EmptyState.vue";
import PaginationBar from "../../components/PaginationBar.vue";
import ConfirmDialog from "../../components/ConfirmDialog.vue";

const { id: storeId, params: magazaParams } = useMagaza();
const toast = useToastStore();

const result = ref({ items: [], total: 0, page: 1, pages: 1 });
const loading = ref(true);
const yuklemeHatasi = ref("");
const filters = reactive({ q: "", status: "", page: 1 });
const removing = ref(null);
const busy = ref(false);


async function load() {
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    result.value = await api.get(`/stores/${storeId.value}/products${query(filters)}`);
  } catch (e) {
    yuklemeHatasi.value = e.message || "Ürünler yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

/* Ürün başına tek işlem: çift tıklamayla yayına al/kaldır iki kez gitmesin. */
const durumDegisen = reactive({});
async function setStatus(product, status) {
  if (durumDegisen[product.id]) return;
  durumDegisen[product.id] = true;
  try {
    await api.patch(`/stores/${storeId.value}/products/${product.id}/status`, { status });
    toast.success(status === "active" ? "Ürün yayına alındı." : "Ürün durumu güncellendi.");
    await load();
  } catch (error) {
    toast.error(error.message);
  } finally {
    delete durumDegisen[product.id];
  }
}

async function remove() {
  if (busy.value || !removing.value) return;
  busy.value = true;
  try {
    const result = await api.delete(`/stores/${storeId.value}/products/${removing.value.id}`);
    toast.success(result.message);
    removing.value = null;
    await load();
  } catch (error) {
    toast.error(error.message);
  } finally {
    busy.value = false;
  }
}

/*
 * Toplu fiyat: seçim sayfalar arasında korunur; süzgeç ya da mağaza değişince sıfırlanır ki
 * ekranda görünmeyen ürünün fiyatı yanlışlıkla değişmesin. Arşivdeki ürün seçilemez.
 */
const EN_FAZLA_SECIM = 200;
const secilen = ref(new Map());
const oran = ref("");
const topluAcik = ref(false);
const topluSuruyor = ref(false);
const secilebilir = computed(() => result.value.items.filter((p) => p.status !== "archived"));
const sayfaSecili = computed(() => secilebilir.value.length > 0 && secilebilir.value.every((p) => secilen.value.has(p.id)));

function sec(products, secili) {
  const yeni = new Map(secilen.value);
  for (const p of products) {
    if (secili) yeni.set(p.id, p);
    else yeni.delete(p.id);
  }
  if (yeni.size > EN_FAZLA_SECIM) toast.error(`Tek seferde en fazla ${EN_FAZLA_SECIM} ürün seçebilirsiniz.`);
  else secilen.value = yeni;
}
function secimiTemizle() {
  secilen.value = new Map();
  oran.value = "";
  topluAcik.value = false;
}

// Sunucudaki kuralla aynı: iki ondalık, -90 ile 200 arası, sıfır değil.
const oranBps = computed(() => {
  const metin = oran.value.trim().replace(",", ".");
  if (!/^[+-]?\d{1,3}(\.\d{1,2})?$/.test(metin)) return null;
  const bps = Math.round(Number(metin) * 100);
  return bps !== 0 && bps >= -9000 && bps <= 20000 ? bps : null;
});
const onizleme = computed(() => {
  const ilk = secilen.value.values().next().value;
  if (!ilk || oranBps.value === null) return "";
  const eski = ilk.price.cents;
  const yeni = eski > 0 ? Math.max(1, Math.round((eski * (10000 + oranBps.value)) / 10000)) : 0;
  return `Örnek: ${ilk.name} ${money(eski)} → ${money(yeni)}`;
});

async function topluUygula() {
  if (topluSuruyor.value) return;
  topluSuruyor.value = true;
  try {
    const r = await api.post(`/stores/${storeId.value}/products/bulk-price`, {
      productIds: [...secilen.value.keys()],
      percent: oran.value.trim()
    });
    toast.success(r.message);
    secimiTemizle();
    await load();
  } catch (error) {
    toast.error(error.message);
  } finally {
    topluSuruyor.value = false;
  }
}

let debounce;
watch(
  () => filters.q,
  () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      filters.page = 1;
      secimiTemizle();
      load();
    }, 350);
  }
);
watch(() => filters.status, secimiTemizle);
watch(() => [filters.status, filters.page], load);
watch(
  () => storeId.value,
  () => {
    secimiTemizle();
    load();
  }
);
onMounted(load);
</script>

<template>
  <div>
    <PageHeader title="Ürünler" description="Mağazanızın kataloğu.">
      <template #actions>
        <RouterLink
          :to="{ name: 'store-product-import', params: magazaParams }"
          class="btn-secondary"
        >
          CSV ile aktar
        </RouterLink>
        <RouterLink :to="{ name: 'store-product-new', params: magazaParams }" class="btn-primary">
          + Yeni ürün
        </RouterLink>
      </template>
    </PageHeader>

    <div class="mb-4 flex flex-wrap gap-3">
      <input v-model="filters.q" type="search" class="field max-w-xs" placeholder="Ürün ara…" maxlength="100" />
      <select v-model="filters.status" class="field w-auto" aria-label="Durum">
        <option value="">Tüm durumlar</option>
        <option value="active">Yayında</option>
        <option value="draft">Taslak</option>
        <option value="archived">Arşivde</option>
      </select>
    </div>

    <LoadingBlock v-if="loading" :rows="4" />

    <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />

    <EmptyState
      v-else-if="!result.items.length"
      title="Ürün bulunamadı"
      description="İlk ürününüzü ekleyerek satışa başlayın."
      icon="etiket"
    >
      <RouterLink :to="{ name: 'store-product-new', params: magazaParams }" class="btn-primary">
        Ürün ekle
      </RouterLink>
    </EmptyState>

    <template v-else>
      <form v-if="secilen.size" class="card mb-3 flex flex-wrap items-center gap-3 p-3" aria-label="Toplu fiyat" @submit.prevent="topluAcik = true">
        <p class="text-sm font-medium text-ink-800" role="status">{{ secilen.size }} ürün seçili</p>
        <label class="flex items-center gap-2 text-sm text-ink-700">
          Fiyatı değiştir (%)
          <input v-model="oran" class="field w-28" placeholder="-10 / 12,5" maxlength="7" aria-describedby="toplu-ornek" />
        </label>
        <button type="submit" class="btn-primary" :disabled="oranBps === null">Uygula</button>
        <button type="button" class="btn-ghost" @click="secimiTemizle">Seçimi kaldır</button>
        <p id="toplu-ornek" class="w-full text-xs text-ink-500">{{ onizleme || "İndirim için eksi, zam için artı oran yazın (-90 ile 200 arası)." }}</p>
      </form>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th class="w-10">
                <input
                  type="checkbox"
                  class="h-4 w-4"
                  aria-label="Bu sayfadaki ürünlerin hepsini seç"
                  :checked="sayfaSecili"
                  :disabled="!secilebilir.length"
                  @change="sec(secilebilir, $event.target.checked)"
                />
              </th>
              <th>Ürün</th>
              <th>Kategori</th>
              <th class="text-right">Fiyat</th>
              <th class="text-right">Stok</th>
              <th>Durum</th>
              <th class="text-right">İşlem</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="product in result.items" :key="product.id">
              <td>
                <input
                  type="checkbox"
                  class="h-4 w-4"
                  :aria-label="`${product.name} ürününü seç`"
                  :checked="secilen.has(product.id)"
                  :disabled="product.status === 'archived'"
                  @change="sec([product], $event.target.checked)"
                />
              </td>
              <td>
                <div class="flex items-center gap-3">
                  <div class="h-10 w-10 shrink-0 overflow-hidden rounded-lg">
                    <ProductImage :src="product.imageUrl" :alt="product.name" padding="p-0.5" />
                  </div>
                  <div class="min-w-0">
                    <p class="truncate font-medium text-ink-800">{{ product.name }}</p>
                    <p v-if="product.sku" class="text-xs text-ink-500">{{ product.sku }}</p>
                  </div>
                </div>
              </td>
              <td class="text-ink-600">{{ product.categoryName || "—" }}</td>
              <td class="text-right font-medium">{{ money(product.price) }}</td>
              <td class="text-right">
                <span :class="product.stock <= 3 ? 'font-semibold text-amber-700' : ''">{{ product.stock }}</span>
              </td>
              <td><StatusBadge :map="PRODUCT_STATUS" :value="product.status" /></td>
              <td>
                <div class="flex justify-end gap-1">
                  <RouterLink
                    :to="{ name: 'store-product-edit', params: { ...magazaParams, productId: product.id } }"
                    class="btn-ghost text-xs"
                  >
                    Düzenle
                  </RouterLink>
                  <button
                    v-if="product.status !== 'active'"
                    type="button"
                    class="btn-ghost text-xs text-emerald-700"
                    :disabled="durumDegisen[product.id]"
                    @click="setStatus(product, 'active')"
                  >
                    Yayınla
                  </button>
                  <button
                    v-else
                    type="button"
                    class="btn-ghost text-xs"
                    :disabled="durumDegisen[product.id]"
                    @click="setStatus(product, 'draft')"
                  >
                    Yayından kaldır
                  </button>
                  <button type="button" class="btn-ghost text-xs text-red-600" @click="removing = product">
                    Sil
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <PaginationBar
        :page="result.page"
        :pages="result.pages"
        :total="result.total"
        unit="ürün"
        @change="(next) => (filters.page = next)"
      />
    </template>

    <ConfirmDialog
      :open="topluAcik"
      :busy="topluSuruyor"
      title="Fiyatlar değiştirilsin mi?"
      :message="`${secilen.size} ürünün fiyatı %${oran.trim()} değişecek ve hemen vitrine yansıyacak. ${onizleme}`"
      confirm-label="Fiyatları değiştir"
      @confirm="topluUygula"
      @cancel="topluAcik = false"
    />
    <ConfirmDialog
      :open="Boolean(removing)"
      :busy="busy"
      title="Ürün silinsin mi?"
      :message="removing?.hasOrders
        ? 'Bu ürün geçmiş siparişlerde geçiyor. Silinmez, arşive alınır.'
        : 'Ürün kalıcı olarak silinecek.'"
      confirm-label="Devam et"
      @confirm="remove"
      @cancel="removing = null"
    />
  </div>
</template>
