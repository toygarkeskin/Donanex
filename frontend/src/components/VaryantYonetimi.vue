<script setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import { api } from "../lib/api";
import { money } from "../lib/format";
import { useToastStore } from "../stores/toast";
import AlertBox from "./AlertBox.vue";

/*
 * Ürün düzenleme: varyantlar. Her varyant ayrı bir ürün (kendi stok kodu,
 * stoğu, fiyatı); grup onları vitrinde tek kartta toplar. Stok kodu zorunlu
 * ve mağaza içinde tekil.
 */
const props = defineProps({
  storeId: { type: String, required: true },
  productId: { type: String, required: true },
  productName: { type: String, default: "" },
  storeSlug: { type: String, required: true }
});
const emit = defineEmits(["degisti"]);
const toast = useToastStore();

const veri = ref(null);
const hata = ref("");
const mesgul = ref(false);
const yol = computed(() => `/stores/${props.storeId}/products/${props.productId}`);

// Varyantlı yap
const yeniGrup = reactive({ name: "", axes: "", options: {} });
const yeniEksenler = computed(() =>
  yeniGrup.axes
    .split(",")
    .map((a) => a.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .slice(0, 3)
);
// Var olan gruba al
const mevcutaAl = reactive({ groupId: "", options: {} });
const secilenGrup = computed(() => veri.value?.storeGroups.find((g) => g.id === mevcutaAl.groupId));
// Seçenek düzenle ve yeni varyant
const benimSecenegim = reactive({});
const yeniVaryant = reactive({ options: {}, sku: "", price: "", stock: 0 });

async function yukle() {
  try {
    veri.value = await api.get(`${yol.value}/variants`);
    hata.value = "";
    Object.keys(benimSecenegim).forEach((k) => delete benimSecenegim[k]);
    Object.assign(benimSecenegim, veri.value.options || {});
    if (!yeniGrup.name) yeniGrup.name = props.productName;
  } catch (e) {
    hata.value = e.message;
  }
}

async function calistir(is, mesaj) {
  mesgul.value = true;
  hata.value = "";
  try {
    const r = await is();
    toast.success(mesaj || r.message);
    await yukle();
    emit("degisti");
    return r;
  } catch (e) {
    hata.value = e.message;
    return null;
  } finally {
    mesgul.value = false;
  }
}

const varyantliYap = () =>
  calistir(() =>
    api.post(`${yol.value}/variant-group`, {
      name: yeniGrup.name,
      axes: yeniEksenler.value,
      options: Object.fromEntries(yeniEksenler.value.map((a) => [a, yeniGrup.options[a] || ""]))
    })
  );

const grubaAl = () =>
  calistir(() =>
    api.put(`${yol.value}/variant`, {
      groupId: mevcutaAl.groupId,
      options: Object.fromEntries((secilenGrup.value?.axes || []).map((a) => [a, mevcutaAl.options[a] || ""]))
    })
  );

const secenekKaydet = () =>
  calistir(() => api.put(`${yol.value}/variant`, { groupId: veri.value.group.id, options: { ...benimSecenegim } }));

const gruptanCikar = () => calistir(() => api.put(`${yol.value}/variant`, { groupId: null }));

async function varyantEkle() {
  const r = await calistir(() =>
    api.post(`${yol.value}/variants`, {
      options: Object.fromEntries(veri.value.group.axes.map((a) => [a, yeniVaryant.options[a] || ""])),
      sku: yeniVaryant.sku,
      price: yeniVaryant.price || undefined,
      stock: Number(yeniVaryant.stock) || 0
    })
  );
  if (r) Object.assign(yeniVaryant, { options: {}, sku: "", price: "", stock: 0 });
}

const etiket = (axes, options) => (axes || []).map((a) => `${a}: ${options?.[a] ?? "—"}`).join(" · ");

watch(() => props.productId, yukle);
onMounted(yukle);
</script>

<template>
  <section class="card p-5" aria-labelledby="varyant-baslik">
    <h2 id="varyant-baslik" class="text-base font-semibold text-ink-900">Varyantlar</h2>
    <p class="mt-1 text-sm text-ink-600">
      Aynı ürünün kapasite, renk gibi seçenekleri. Her varyantın kendi stok kodu, stoğu ve fiyatı olur; vitrinde tek kartta
      seçiciyle görünür.
    </p>
    <AlertBox v-if="hata" tone="error" class="mt-3">{{ hata }}</AlertBox>

    <template v-if="veri && !veri.group">
      <AlertBox v-if="!veri.sku" tone="info" class="mt-3">Varyant için önce bu ürüne bir stok kodu girip kaydedin.</AlertBox>
      <form v-else class="mt-4 space-y-3" @submit.prevent="varyantliYap">
        <h3 class="text-sm font-semibold text-ink-800">Bu ürünü varyantlı yap</h3>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="text-xs text-ink-600">
            Grup adı
            <input v-model="yeniGrup.name" type="text" class="field mt-1" maxlength="150" required />
          </label>
          <label class="text-xs text-ink-600">
            Seçenek türleri (virgülle, en fazla 3)
            <input v-model="yeniGrup.axes" type="text" class="field mt-1" placeholder="Kapasite, Renk" required />
          </label>
          <label v-for="a in yeniEksenler" :key="a" class="text-xs text-ink-600">
            Bu ürünün {{ a }} değeri
            <input v-model="yeniGrup.options[a]" type="text" class="field mt-1" maxlength="50" required />
          </label>
        </div>
        <button type="submit" class="btn-primary" :disabled="mesgul || !yeniEksenler.length">Varyant grubu oluştur</button>
      </form>

      <form v-if="veri.sku && veri.storeGroups.length" class="mt-6 space-y-3 border-t border-ink-100 pt-4" @submit.prevent="grubaAl">
        <h3 class="text-sm font-semibold text-ink-800">Ya da var olan bir gruba ekle</h3>
        <label class="block text-xs text-ink-600">
          Grup
          <select v-model="mevcutaAl.groupId" class="field mt-1" required>
            <option value="" disabled>Seçin</option>
            <option v-for="g in veri.storeGroups" :key="g.id" :value="g.id">{{ g.name }} ({{ g.size }} varyant)</option>
          </select>
        </label>
        <div v-if="secilenGrup" class="grid gap-3 sm:grid-cols-2">
          <label v-for="a in secilenGrup.axes" :key="a" class="text-xs text-ink-600">
            {{ a }}
            <input v-model="mevcutaAl.options[a]" type="text" class="field mt-1" maxlength="50" required />
          </label>
        </div>
        <button type="submit" class="btn-secondary" :disabled="mesgul || !mevcutaAl.groupId">Gruba ekle</button>
      </form>
    </template>

    <template v-else-if="veri">
      <p class="mt-3 text-sm text-ink-700">
        Grup: <strong>{{ veri.group.name }}</strong> · {{ veri.group.axes.join(", ") }}
      </p>
      <ul class="mt-3 divide-y divide-ink-100 rounded-lg border border-ink-200">
        <li v-for="s in veri.siblings" :key="s.id" class="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
          <div class="min-w-0 flex-1">
            <RouterLink
              v-if="s.id !== productId"
              :to="{ name: 'store-product-edit', params: { storeSlug, productId: s.id } }"
              class="font-medium text-ink-900 hover:underline"
            >
              {{ etiket(veri.group.axes, s.options) }}
            </RouterLink>
            <span v-else class="font-semibold text-brand-700">{{ etiket(veri.group.axes, s.options) }} (bu ürün)</span>
            <p class="text-xs text-ink-500">{{ s.sku }} · stok {{ s.stock }}<template v-if="s.status !== 'active'"> · {{ s.status }}</template></p>
          </div>
          <span class="shrink-0 font-semibold text-ink-900">{{ money(s.price) }}</span>
        </li>
      </ul>

      <form class="mt-4 space-y-3" @submit.prevent="secenekKaydet">
        <h3 class="text-sm font-semibold text-ink-800">Bu ürünün seçenekleri</h3>
        <div class="grid gap-3 sm:grid-cols-3">
          <label v-for="a in veri.group.axes" :key="a" class="text-xs text-ink-600">
            {{ a }}
            <input v-model="benimSecenegim[a]" type="text" class="field mt-1" maxlength="50" required />
          </label>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="submit" class="btn-secondary" :disabled="mesgul">Seçenekleri kaydet</button>
          <button type="button" class="btn-ghost text-sm" :disabled="mesgul" @click="gruptanCikar">Gruptan çıkar</button>
        </div>
      </form>

      <form class="mt-6 space-y-3 border-t border-ink-100 pt-4" @submit.prevent="varyantEkle">
        <h3 class="text-sm font-semibold text-ink-800">Yeni varyant ekle</h3>
        <p class="text-xs text-ink-500">Açıklama, görseller, kategori ve marka bu üründen kopyalanır; sonradan düzenleyebilirsiniz.</p>
        <div class="grid gap-3 sm:grid-cols-3">
          <label v-for="a in veri.group.axes" :key="a" class="text-xs text-ink-600">
            {{ a }}
            <input v-model="yeniVaryant.options[a]" type="text" class="field mt-1" maxlength="50" required />
          </label>
          <label class="text-xs text-ink-600">
            Stok kodu
            <input v-model="yeniVaryant.sku" type="text" class="field mt-1" maxlength="60" required />
          </label>
          <label class="text-xs text-ink-600">
            Fiyat (TL, boşsa bu ürünün fiyatı)
            <input v-model="yeniVaryant.price" type="text" inputmode="decimal" class="field mt-1" />
          </label>
          <label class="text-xs text-ink-600">
            Başlangıç stoğu
            <input v-model="yeniVaryant.stock" type="number" min="0" step="1" class="field mt-1" />
          </label>
        </div>
        <button type="submit" class="btn-primary" :disabled="mesgul">Varyant ekle</button>
      </form>
    </template>
  </section>
</template>
