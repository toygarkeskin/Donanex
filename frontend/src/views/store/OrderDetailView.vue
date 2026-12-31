<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { RouterLink, useRoute } from "vue-router";
import { api } from "../../lib/api";
import { useMagaza } from "../../lib/magaza";
import { money, formatDate, safeUrl, PACKAGE_STATUS, ORDER_STATUS, CARRIERS } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import ProductImage from "../../components/ProductImage.vue";
import StatusBadge from "../../components/StatusBadge.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";
import ConfirmDialog from "../../components/ConfirmDialog.vue";
import IadeListesi from "../../components/IadeListesi.vue";
import GarantiListesi from "../../components/GarantiListesi.vue";

// Pazaryeri hakedişi: mağaza payı iade süresi dolunca ödeme sağlayıcısında onaylanır.
const PAYOUT_STATUS = {
  held: { label: "Hakediş beklemede (teslimden 14 gün sonra aktarılır)", cls: "text-ink-500" },
  approved: { label: "Hakediş ödeme hesabınıza aktarıldı", cls: "text-emerald-700" },
  failed: { label: "Hakediş aktarımı yeniden denenecek", cls: "text-amber-700" }
};

const route = useRoute();
const { id: storeId, params: magazaParams } = useMagaza();
const toast = useToastStore();

const pkg = ref(null);
const loading = ref(true);
const yuklemeHatasi = ref("");
const savingStatus = ref(false);
const savingShipping = ref(false);
const shipping = reactive({ carrier: "", trackingNumber: "", trackingUrl: "" });
/** Sunucu da aynı kuralı uygular: ödenmemiş ya da yolculuğu bitmiş pakette kargo bilgisi değişmez. */
const kargoDegisir = computed(
  () => pkg.value?.orderStatus !== "pending_payment" && ["pending", "preparing", "shipped"].includes(pkg.value?.status)
);

/** Paket yaşam döngüsü: her durumdan yalnızca belirli durumlara geçilebilir. */
const NEXT = {
  pending: ["preparing", "cancelled"],
  preparing: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: ["refunded"],
  cancelled: [],
  refunded: []
};

const nextStatuses = computed(() => NEXT[pkg.value?.status] || []);

/*
 * Elle "iade edildi" geri alınamaz ve para iadesi kaydı yazar; stok geri
 * alınmaz. Bu yüzden onay soruluyor ve ne olacağı açıkça yazılıyor.
 */
const elleIadeSor = ref(false);
// Ödenen tutar (kupon ve puan indirimi düşülmüş) eksi yapılmış iadeler.
const kalanTutar = computed(
  () =>
    Number((pkg.value?.total || pkg.value?.subtotal)?.cents || 0) -
    Number(pkg.value?.loyaltyDiscount?.cents || 0) -
    Number(pkg.value?.refunded?.cents || 0)
);
const acikIade = computed(() => (pkg.value?.returns || []).some((r) => ["requested", "approved"].includes(r.status)));
const iadeBaglantisi = (r) => ({ name: "store-return", params: { ...magazaParams.value, returnRef: r.reference } });
const garantiBaglantisi = (w) => ({ name: "store-warranty-claim", params: { ...magazaParams.value, claimRef: w.reference } });

function durumSec(status) {
  if (status === "refunded") elleIadeSor.value = true;
  else setStatus(status);
}

async function load() {
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    pkg.value = await api.get(`/stores/${storeId.value}/orders/${route.params.orderNo}`);
    Object.assign(shipping, {
      carrier: pkg.value.carrier || "",
      trackingNumber: pkg.value.trackingNumber || "",
      trackingUrl: pkg.value.trackingUrl || ""
    });
  } catch (e) {
    yuklemeHatasi.value = e.message || "Sipariş yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

/*
 * Değişiklik istekleri PAKET KİMLİĞİYLE gidiyor. Adres okunur sipariş
 * numarasını taşıyor ("…/siparisler/PZ-2026-001007"); önceden düğmeler de bu
 * numarayı gönderiyordu ve sunucu "Paket numarası geçersiz" diyordu
 * (Hazırlanıyor, İptal, kargo kaydı). Sunucu artık ikisini de kabul ediyor;
 * burada yine asıl anahtar kullanılıyor.
 */
const paketAnahtari = () => pkg.value?.packageId ?? route.params.orderNo;

async function setStatus(status) {
  savingStatus.value = true;
  try {
    await api.patch(`/stores/${storeId.value}/orders/${paketAnahtari()}/status`, { status });
    toast.success("Paket durumu güncellendi.");
    await load();
  } catch (error) {
    toast.error(error.message);
  } finally {
    savingStatus.value = false;
  }
}

async function saveShipping() {
  savingShipping.value = true;
  try {
    await api.patch(`/stores/${storeId.value}/orders/${paketAnahtari()}/shipping`, {
      carrier: shipping.carrier || null,
      trackingNumber: shipping.trackingNumber || null,
      trackingUrl: shipping.trackingUrl || null
    });
    toast.success("Kargo bilgileri kaydedildi.");
    await load();
  } catch (error) {
    toast.error(error.message);
  } finally {
    savingShipping.value = false;
  }
}

onMounted(load);
</script>

<template>
  <LoadingBlock v-if="loading" :rows="4" />
  <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />

  <div v-else-if="pkg">
    <PageHeader :title="pkg.orderNumber" :description="formatDate(pkg.placedAt)">
      <template #actions>
        <RouterLink :to="{ name: 'store-orders', params: magazaParams }" class="btn-secondary">
          ← Siparişler
        </RouterLink>
      </template>
    </PageHeader>

    <div class="mb-6 flex flex-wrap items-center gap-3">
      <StatusBadge :map="PACKAGE_STATUS" :value="pkg.status" />
      <span class="text-sm text-ink-500">Sipariş durumu:</span>
      <StatusBadge :map="ORDER_STATUS" :value="pkg.orderStatus" />
      <span class="ml-auto text-right">
        <span class="text-xl font-bold text-ink-900">{{ money(pkg.total || pkg.subtotal) }}</span>
        <span v-if="pkg.discount?.cents" class="block text-xs text-emerald-700">
          {{ money(pkg.subtotal) }} − kupon {{ pkg.couponCode }} {{ money(pkg.discount) }} (indirimi mağaza karşılar)
        </span>
        <span v-if="pkg.commissionBps" class="block text-xs text-ink-500">
          Komisyon %{{ pkg.commissionBps / 100 }}: {{ money(pkg.commission) }} · Hakediş {{ money(pkg.payout) }}
        </span>
        <span v-if="pkg.payoutStatus" class="block text-xs" :class="PAYOUT_STATUS[pkg.payoutStatus]?.cls">
          {{ PAYOUT_STATUS[pkg.payoutStatus]?.label }}
        </span>
      </span>
    </div>

    <!-- Risk: mağaza yalnızca seviyeyi ve platform kararını görür (gerekçeler müşterinin güvenlik bilgisi). -->
    <AlertBox
      v-if="pkg.risk && pkg.risk.level !== 'low' && pkg.risk.review?.decision !== 'legit'"
      :tone="pkg.risk.level === 'high' ? 'error' : 'warn'"
      class="mb-6"
      :title="pkg.risk.level === 'high' ? 'Yüksek riskli sipariş' : 'Orta riskli sipariş'"
    >
      <template v-if="pkg.risk.review?.decision === 'suspicious'">Platform bu siparişi şüpheli olarak işaretledi. Kargolamadan önce destek ekibiyle görüşün.</template>
      <template v-else>Platform incelemesi bekleniyor. Yüksek tutarlı ürünleri kargolamadan önce sipariş bilgilerini kontrol edin.</template>
    </AlertBox>
    <p v-else-if="pkg.risk?.review?.decision === 'legit'" class="mb-6 text-sm text-emerald-700">Platform bu siparişi inceledi: meşru.</p>

    <AlertBox v-if="pkg.orderStatus === 'pending_payment'" tone="warn" class="mb-6">
      Bu siparişin ödemesi henüz tamamlanmadı. Ödeme alınmadan paketi hazırlamaya başlayamazsınız.
    </AlertBox>

    <div class="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div class="space-y-6">
        <section class="card overflow-hidden">
          <h2 class="border-b border-ink-100 bg-ink-50 px-4 py-3 text-sm font-semibold text-ink-800">Ürünler</h2>
          <ul class="divide-y divide-ink-100">
            <li v-for="item in pkg.items" :key="item.productId" class="flex items-center gap-3 px-4 py-3">
              <div class="h-12 w-12 shrink-0 overflow-hidden rounded-lg">
                <ProductImage :src="item.imageUrl" :alt="item.name" padding="p-1" />
              </div>
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium text-ink-800">{{ item.name }}</p>
                <p v-if="item.variantLabel || item.sku" class="truncate text-xs text-ink-600">
                  {{ [item.variantLabel, item.sku].filter(Boolean).join(" · ") }}
                </p>
                <p class="text-xs text-ink-500">{{ item.quantity }} × {{ money(item.unitPrice) }}</p>
              </div>
              <span class="text-sm font-medium">{{ money(item.lineTotal) }}</span>
            </li>
          </ul>
        </section>

        <section v-if="pkg.returns?.length" class="card p-5">
          <h2 class="text-base font-semibold text-ink-900">İade talepleri</h2>
          <div class="mt-3"><IadeListesi :iadeler="pkg.returns" :baglanti="iadeBaglantisi" /></div>
          <p v-if="Number(pkg.refunded?.cents) > 0" class="mt-3 text-sm text-ink-600">
            Bu paket için toplam para iadesi: <strong class="text-ink-900">{{ money(pkg.refunded) }}</strong>
          </p>
        </section>

        <section v-if="pkg.warrantyClaims?.length" class="card p-5">
          <h2 class="text-base font-semibold text-ink-900">Garanti talepleri</h2>
          <div class="mt-3"><GarantiListesi :talepler="pkg.warrantyClaims" :baglanti="garantiBaglantisi" /></div>
        </section>

        <section class="card p-5">
          <h2 class="text-base font-semibold text-ink-900">Kargo bilgileri</h2>
          <div v-if="!kargoDegisir" class="mt-3 space-y-1 text-sm text-ink-600">
            <p v-if="pkg.carrier || pkg.trackingNumber">{{ [pkg.carrier, pkg.trackingNumber].filter(Boolean).join(" · ") }}</p>
            <p>{{ pkg.orderStatus === "pending_payment" ? "Ödeme tamamlanınca girilebilir." : "Bu paketin kargo bilgisi artık değiştirilemez." }}</p>
          </div>
          <form v-else class="mt-4 space-y-4" @submit.prevent="saveShipping">
            <div class="grid gap-4 sm:grid-cols-2">
              <FormField id="carrier" label="Kargo firması">
                <select id="carrier" v-model="shipping.carrier" class="field">
                  <option value="">Seçilmedi</option>
                  <option v-for="name in CARRIERS" :key="name" :value="name">{{ name }}</option>
                </select>
              </FormField>
              <FormField id="trackingNumber" label="Takip numarası">
                <input id="trackingNumber" v-model="shipping.trackingNumber" type="text" class="field" maxlength="100" />
              </FormField>
            </div>
            <FormField id="trackingUrl" label="Takip bağlantısı" hint="https:// ile başlamalı. Boş bırakırsanız firma ve takip numarasından otomatik oluşturulur.">
              <input id="trackingUrl" v-model="shipping.trackingUrl" type="url" class="field" maxlength="500" />
            </FormField>

            <a
              v-if="safeUrl(pkg.trackingUrl)"
              :href="safeUrl(pkg.trackingUrl)"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-block text-sm font-medium text-brand-600 hover:text-brand-700"
            >
              Kayıtlı takip sayfasını aç →
            </a>

            <button type="submit" class="btn-primary" :disabled="savingShipping">
              {{ savingShipping ? "Kaydediliyor…" : "Kargo bilgilerini kaydet" }}
            </button>
          </form>
        </section>
      </div>

      <aside class="space-y-6">
        <section class="card p-5">
          <h2 class="text-base font-semibold text-ink-900">Durumu ilerlet</h2>
          <div v-if="nextStatuses.length" class="mt-3 flex flex-col gap-2">
            <button
              v-for="status in nextStatuses"
              :key="status"
              type="button"
              class="btn-secondary justify-start"
              :disabled="savingStatus || (pkg.orderStatus === 'pending_payment' && status !== 'cancelled')"
              @click="durumSec(status)"
            >
              {{ PACKAGE_STATUS[status].label }}
            </button>
          </div>
          <p v-else class="mt-3 text-sm text-ink-500">Bu paket son durumunda.</p>
          <p v-if="pkg.status === 'delivered'" class="mt-3 text-xs text-ink-500">
            Müşteri teslimden sonra 14 gün içinde iade talebi açabilir; talepler İadeler sayfasında.
          </p>
        </section>

        <section class="card p-5 text-sm">
          <h2 class="text-base font-semibold text-ink-900">Teslimat</h2>
          <address class="mt-3 not-italic leading-relaxed text-ink-600">
            <p class="font-medium text-ink-800">{{ pkg.shippingAddress.fullName }}</p>
            <p>{{ pkg.shippingAddress.line }}</p>
            <p>{{ pkg.shippingAddress.district }} / {{ pkg.shippingAddress.city }}</p>
            <p v-if="pkg.shippingAddress.postalCode">{{ pkg.shippingAddress.postalCode }}</p>
            <p class="mt-2">{{ pkg.customerPhone }}</p>
          </address>

          <template v-if="pkg.note">
            <hr class="my-4 border-ink-200" />
            <h3 class="font-semibold text-ink-800">Sipariş notu</h3>
            <p class="mt-1 text-ink-600">{{ pkg.note }}</p>
          </template>
        </section>
      </aside>
    </div>

    <ConfirmDialog
      :open="elleIadeSor"
      :busy="savingStatus"
      title="Paket iade edildi olarak işaretlensin mi?"
      :message="
        acikIade
          ? 'Bu pakette açık bir iade talebi var. Önce talebi sonuçlandırın.'
          : `Kalan ${money(kalanTutar)} için para iadesi kaydı yazılır ve geri alınamaz. Stok geri ALINMAZ: geri gelen ürünü iade talebi üzerinden stoğa alın.`
      "
      confirm-label="İade edildi olarak işaretle"
      @confirm="acikIade ? (elleIadeSor = false) : setStatus('refunded').then(() => (elleIadeSor = false))"
      @cancel="elleIadeSor = false"
    />
  </div>
</template>
