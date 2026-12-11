<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";
import { api } from "../../lib/api";
import { money } from "../../lib/format";
import { useCartStore } from "../../stores/cart";
import { useAuthStore } from "../../stores/auth";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";
import EmptyState from "../../components/EmptyState.vue";

const cart = useCartStore();
const auth = useAuthStore();
const toast = useToastStore();
const router = useRouter();

const form = reactive({
  email: "",
  fullName: "",
  phone: "",
  city: "",
  district: "",
  line: "",
  postalCode: "",
  note: ""
});

const addresses = ref([]);
const submitting = ref(false);
const error = ref("");

/*
 * Bu sipariş denemesinin anahtarı (Idempotency-Key). Çift tıklama ya da ağ
 * tekrarı aynı anahtarla gelir; sunucu ikinci siparişi açmaz, ilkinin
 * yanıtını döndürür. Sipariş oluşunca sayfa değişiyor, anahtar yeniden
 * kullanılmıyor.
 */
const denemeAnahtari = crypto.randomUUID();

/** Fiyat değiştiyse (sunucu 409 price_changed): yeni toplam gösterilir, kullanıcı yeniden onaylar. */
const fiyatDegisti = ref(false);

/*
 * Mağaza kuponu. "Uygula" sunucuya sorar (önizleme); asıl denetim sipariş
 * anında yapılır. Kupon yalnızca kendi mağazasının ürünlerine uygulanır.
 */
const kuponGirdisi = ref("");
const kupon = ref(null);
const kuponHata = ref("");
const kuponSoruluyor = ref(false);

/*
 * Sadakat puanı: giriş yapmış müşteri bakiyesinden harcayabilir (1 puan = 0,50 TL,
 * kupon sonrası tutarın en çok %50'si). Sunucu yine denetler; burası önizleme.
 */
const puanBilgisi = ref({ balance: 0, pointValueCents: 50, maxRedeemPercent: 50 });
const puan = ref(0);
const kuponluTutar = computed(() => Number(cart.subtotal?.cents ?? 0) - Number(kupon.value?.discount?.cents ?? 0));
const azamiPuan = computed(() => {
  const tavan = Math.floor((kuponluTutar.value * puanBilgisi.value.maxRedeemPercent) / 100 / puanBilgisi.value.pointValueCents);
  return Math.max(0, Math.min(tavan, puanBilgisi.value.balance));
});
const puanIndirimi = computed(() => Math.min(Math.max(0, Math.trunc(Number(puan.value) || 0)), azamiPuan.value) * puanBilgisi.value.pointValueCents);
const odenecek = computed(() => kuponluTutar.value - puanIndirimi.value);
const tl = (cents) => money({ cents, amount: (cents / 100).toFixed(2), currency: "TRY" });

async function kuponUygula(kod = kuponGirdisi.value) {
  kuponHata.value = "";
  if (!kod.trim()) return;
  kuponSoruluyor.value = true;
  try {
    kupon.value = await api.get(`/cart/coupon?code=${encodeURIComponent(kod.trim())}`);
    kuponGirdisi.value = kupon.value.code;
  } catch (e) {
    kupon.value = null;
    kuponHata.value = e.message;
  } finally {
    kuponSoruluyor.value = false;
  }
}

function kuponKaldir() {
  kupon.value = null;
  kuponGirdisi.value = "";
  kuponHata.value = "";
}

/** Kayıtlı adres seçilince form doldurulur. */
function useAddress(address) {
  Object.assign(form, {
    fullName: address.fullName,
    phone: address.phone,
    city: address.city,
    district: address.district,
    line: address.line,
    postalCode: address.postalCode || ""
  });
}

async function submit() {
  error.value = "";
  submitting.value = true;
  try {
    const result = await api.post("/orders", {
      // Ekranda gösterilen toplam: sunucuda farklıysa sipariş açılmaz.
      expectedTotalCents: cart.subtotal ? odenecek.value : null,
      couponCode: kupon.value?.code ?? null,
      loyaltyPoints: puanIndirimi.value ? puanIndirimi.value / puanBilgisi.value.pointValueCents : undefined,
      contact: { email: form.email, fullName: form.fullName, phone: form.phone },
      shippingAddress: {
        fullName: form.fullName,
        phone: form.phone,
        city: form.city,
        district: form.district,
        line: form.line,
        postalCode: form.postalCode || null
      },
      note: form.note || null
    }, { headers: { "Idempotency-Key": denemeAnahtari } });

    fiyatDegisti.value = false;
    cart.reset();
    // Takip kodu yalnızca bu yanıtta açık gelir; ödeme ekranına taşınır.
    sessionStorage.setItem(
      `donanex.order.${result.orderId}`,
      JSON.stringify({ trackingCode: result.trackingCode, orderNumber: result.orderNumber })
    );
    // replace: sipariş oluştu, sepet boşaldı. Geri tuşu boş "Siparişi tamamla"
    // formuna değil, ondan önceki sayfaya (sepet) dönmeli.
    router.replace({ name: "payment", params: { orderId: result.orderId } });
  } catch (requestError) {
    if (requestError.details?.reason === "price_changed") {
      // Sepet yeni fiyatlarla yeniden yükleniyor; toplam ekranda güncelleniyor.
      await cart.load().catch(() => {});
      // İndirim yeni ara toplama göre yeniden hesaplanır.
      if (kupon.value) await kuponUygula(kupon.value.code);
      fiyatDegisti.value = true;
      error.value = "";
      toast.error("Fiyatlar değişti. Yeni toplamı kontrol edip siparişi yeniden onaylayın.");
      return;
    }
    if (requestError.details?.reason === "coupon_invalid") {
      // Kupon artık geçmiyor: kaldırılır, müşteri indirimsiz toplamı görüp yeniden onaylar.
      kupon.value = null;
      kuponHata.value = requestError.message;
      toast.error(requestError.message);
      return;
    }
    error.value = requestError.message;
    toast.error(requestError.message);
  } finally {
    submitting.value = false;
  }
}

onMounted(async () => {
  await cart.load().catch(() => {});

  if (auth.isSignedIn) {
    form.email = auth.user.email;
    form.fullName = auth.user.fullName;
    form.phone = auth.user.phone || "";
    try {
      puanBilgisi.value = await api.get("/me/loyalty");
    } catch {
      /* puan bilgisi alınamazsa puan kullanımı gizli kalır */
    }
    try {
      const saved = await api.get("/me/addresses");
      addresses.value = saved.items;
      if (saved.items.length) useAddress(saved.items[0]);
    } catch {
      /* adres yoksa form elle doldurulur */
    }
  }
});
</script>

<template>
  <div>
    <PageHeader title="Siparişi tamamla" description="Teslimat ve iletişim bilgilerinizi girin." />

    <EmptyState
      v-if="cart.loaded && !cart.items.length"
      title="Sepetiniz boş"
      description="Sipariş verebilmek için önce sepetinize ürün ekleyin."
      icon="sepet"
    >
      <RouterLink :to="{ name: 'products' }" class="btn-primary">Ürünlere git</RouterLink>
    </EmptyState>

    <form v-else class="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]" @submit.prevent="submit">
      <div class="space-y-6">
        <AlertBox v-if="!auth.isSignedIn" tone="info" title="Üye olmadan devam ediyorsunuz">
          Siparişinizi takip edebilmeniz için size tek kullanımlık bir takip kodu vereceğiz.
          <RouterLink :to="{ name: 'register', query: { donus: '/odeme' } }" class="font-semibold underline">
            Kayıt olursanız
          </RouterLink>
          sepetiniz korunur ve siparişleriniz hesabınızda görünür.
        </AlertBox>

        <AlertBox v-if="error" tone="error">{{ error }}</AlertBox>

        <section class="card p-5">
          <h2 class="mb-4 text-base font-semibold text-ink-900">İletişim bilgileri</h2>
          <div class="grid gap-4 sm:grid-cols-2">
            <FormField id="email" label="E-posta" required hint="Sipariş bilgileri bu adrese gönderilir.">
              <input id="email" v-model="form.email" type="email" class="field" required maxlength="254" autocomplete="email" />
            </FormField>
            <FormField id="phone" label="Telefon" required>
              <input id="phone" v-model="form.phone" type="tel" class="field" required maxlength="30" autocomplete="tel" />
            </FormField>
          </div>
        </section>

        <section class="card p-5">
          <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-base font-semibold text-ink-900">Teslimat adresi</h2>
            <div v-if="addresses.length" class="flex flex-wrap gap-2">
              <button
                v-for="address in addresses"
                :key="address.id"
                type="button"
                class="btn-secondary text-xs"
                @click="useAddress(address)"
              >
                {{ address.title }}
              </button>
            </div>
          </div>

          <div class="grid gap-4 sm:grid-cols-2">
            <FormField id="fullName" label="Ad Soyad" required>
              <input id="fullName" v-model="form.fullName" type="text" class="field" required maxlength="150" autocomplete="name" />
            </FormField>
            <FormField id="city" label="İl" required>
              <input id="city" v-model="form.city" type="text" class="field" required maxlength="80" autocomplete="address-level1" />
            </FormField>
            <FormField id="district" label="İlçe" required>
              <input id="district" v-model="form.district" type="text" class="field" required maxlength="80" autocomplete="address-level2" />
            </FormField>
            <FormField id="postalCode" label="Posta kodu">
              <input id="postalCode" v-model="form.postalCode" type="text" class="field" maxlength="20" autocomplete="postal-code" />
            </FormField>
            <div class="sm:col-span-2">
              <FormField id="line" label="Açık adres" required>
                <textarea id="line" v-model="form.line" rows="3" class="field" required maxlength="500" autocomplete="street-address" />
              </FormField>
            </div>
            <div class="sm:col-span-2">
              <FormField id="note" label="Sipariş notu">
                <textarea id="note" v-model="form.note" rows="2" class="field" maxlength="500" placeholder="İsteğe bağlı" />
              </FormField>
            </div>
          </div>
        </section>
      </div>

      <aside class="card h-fit p-5 lg:sticky lg:top-36">
        <h2 class="text-base font-semibold text-ink-900">Özet</h2>
        <ul class="mt-4 space-y-3 text-sm">
          <li v-for="item in cart.items" :key="item.productId" class="flex justify-between gap-3">
            <span class="min-w-0 flex-1 truncate text-ink-600">
              {{ item.name }} × {{ item.quantity }}
              <span v-if="item.variantLabel" class="block truncate text-xs text-ink-500">{{ item.variantLabel }}</span>
            </span>
            <span class="font-medium">{{ money(item.lineTotal) }}</span>
          </li>
        </ul>
        <hr class="my-4 border-ink-200" />

        <div v-if="!kupon">
          <label for="kupon" class="text-sm font-medium text-ink-700">Kupon kodu</label>
          <div class="mt-1 flex gap-2">
            <input
              id="kupon"
              v-model="kuponGirdisi"
              type="text"
              class="field min-w-0 flex-1 font-mono uppercase"
              maxlength="30"
              autocomplete="off"
              @keydown.enter.prevent="kuponUygula()"
            />
            <button type="button" class="btn-secondary shrink-0" :disabled="kuponSoruluyor || !kuponGirdisi.trim()" @click="kuponUygula()">
              {{ kuponSoruluyor ? "…" : "Uygula" }}
            </button>
          </div>
          <p v-if="kuponHata" class="mt-1 text-xs text-red-700" role="alert">{{ kuponHata }}</p>
        </div>
        <div v-else class="flex items-start justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          <span>
            <span class="font-mono font-semibold">{{ kupon.code }}</span> uygulandı
            <span class="block text-xs">{{ kupon.storeName }} ürünlerinde</span>
          </span>
          <button type="button" class="text-xs font-semibold underline" @click="kuponKaldir">Kaldır</button>
        </div>

        <div v-if="auth.isSignedIn && azamiPuan > 0" class="mt-4">
          <label for="puan" class="text-sm font-medium text-ink-700">
            Puan kullan <span class="font-normal text-ink-500">(bakiye {{ puanBilgisi.balance }}, en çok {{ azamiPuan }})</span>
          </label>
          <div class="mt-1 flex gap-2">
            <input id="puan" v-model.number="puan" type="number" min="0" :max="azamiPuan" step="1" class="field min-w-0 flex-1" />
            <button type="button" class="btn-secondary shrink-0" @click="puan = azamiPuan">En çok</button>
          </div>
        </div>

        <div v-if="kupon || puanIndirimi" class="mt-4 space-y-1 text-sm">
          <div class="flex justify-between text-ink-500">
            <span>Ara toplam</span><span>{{ money(cart.subtotal) }}</span>
          </div>
          <div v-if="kupon" class="flex justify-between text-emerald-700">
            <span>Kupon indirimi</span><span>−{{ money(kupon.discount) }}</span>
          </div>
          <div v-if="puanIndirimi" class="flex justify-between text-emerald-700">
            <span>Puan indirimi</span><span>−{{ tl(puanIndirimi) }}</span>
          </div>
        </div>
        <div class="mt-3 flex items-baseline justify-between">
          <span class="text-sm text-ink-500">Toplam</span>
          <span class="text-xl font-bold text-ink-900">{{ tl(odenecek) }}</span>
        </div>
        <AlertBox v-if="fiyatDegisti" tone="warn" class="mt-3">
          Siz bu sayfadayken bazı ürünlerin fiyatı değişti; toplam güncellendi. Kontrol edip siparişi yeniden onaylayın.
        </AlertBox>

        <button type="submit" class="btn-primary mt-5 w-full" :disabled="submitting || !cart.canCheckout">
          {{ submitting ? "Sipariş oluşturuluyor…" : "Siparişi oluştur" }}
        </button>
        <p class="mt-3 text-center text-xs text-ink-400">Sonraki adımda ödeme ekranına yönlendirileceksiniz.</p>
      </aside>
    </form>
  </div>
</template>
