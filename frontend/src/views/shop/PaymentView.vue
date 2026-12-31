<script setup>
import { computed, onMounted, ref } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import { api } from "../../lib/api";
import { useAuthStore } from "../../stores/auth";
import { useCartStore } from "../../stores/cart";
import { useToastStore } from "../../stores/toast";
import AlertBox from "../../components/AlertBox.vue";
import PageHeader from "../../components/PageHeader.vue";
import KopyaliDeger from "../../components/KopyaliDeger.vue";

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const cart = useCartStore();
const toast = useToastStore();

const saved = ref(null);
const result = ref(null);
const processing = ref(false);
/** "simulated" (benzetim) ya da "iyzico" (gerçek ödeme formu); sunucu söyler. */
const mod = ref(null);
/** Ödeme kipi okunamadı (ağ/sunucu hatası): ödeme düğmeleri yerine hata ve yeniden deneme gösterilir. */
const yontemHatasi = ref(false);
const yukleniyor = ref(false);

/*
 * Sağlayıcıdan dönüş: sunucu sonucu iyzico'ya SORDUKTAN sonra buraya
 * ?sonuc= ile yönlendirir. Adres çubuğundaki değer yalnızca mesajı seçer;
 * siparişin ödenip ödenmediğinin kaynağı sunucudur.
 */
const DONUS = {
  odendi: { tone: "success", metin: "Ödeme alındı, siparişiniz onaylandı." },
  inceleme: {
    tone: "info",
    metin: "Ödemeniz ödeme kuruluşunun incelemesinde. Sonuç kısa sürede e-postayla ve siparişlerinizde görünecek."
  },
  bekliyor: {
    tone: "info",
    metin: "Ödemenizin sonucu henüz gelmedi. Yeniden ödemeden önce birkaç dakika bekleyip siparişinizi kontrol edin."
  },
  basarisiz: { tone: "error", metin: "Ödeme tamamlanamadı. Kart bilgilerinizi kontrol edip yeniden deneyebilirsiniz." },
  iade: {
    tone: "info",
    metin: "Bu sipariş artık ödeme beklemiyor. Kartınızdan çekilen bu tutarın tamamı otomatik olarak iade edilecek; yeniden ödemeyin."
  },
  hata: { tone: "error", metin: "Ödeme doğrulanamadı. Kartınızdan çekim yapıldıysa destek ekibimizle iletişime geçin." }
};
const donus = computed(() => DONUS[route.query.sonuc] ?? null);
const tekrarDenenebilir = computed(() => ["basarisiz", "hata"].includes(route.query.sonuc));

/** Bu sekmede saklanan sipariş kaydı; yoksa ya da bozuksa (elle değiştirilmiş) null: sayfa çökmez. */
function sekmedekiKayit(orderId) {
  try {
    return JSON.parse(sessionStorage.getItem(`donanex.order.${orderId}`) ?? "null");
  } catch {
    return null;
  }
}

/**
 * Takip kodu yalnızca sipariş yanıtında açık gelir ve sessionStorage'da
 * bu sekme için saklanır. Sunucuda yalnızca özeti vardır.
 */
onMounted(async () => {
  const stored = sekmedekiKayit(route.params.orderId);
  if (stored) saved.value = stored;
  else if (auth.isSignedIn) {
    // Sekme yenilenmiş/yeni açılmış olabilir: hesap sahibi kodu sunucudan (şifreli kayıttan) alır.
    try {
      const siparis = await api.get(`/me/orders/${route.params.orderId}`);
      if (siparis?.orderNumber) {
        saved.value = { orderNumber: siparis.orderNumber, trackingCode: siparis.trackingCode ?? null };
      }
    } catch {
      /* kod gösterilemez; ödeme akışı hesapla devam eder */
    }
  }
  cart.load().catch(() => {});
  await yontemiOgren();
});

/**
 * Ödeme kipini sunucudan öğrenir. Öğrenilemezse kip UYDURULMAZ: eskiden
 * "benzetim" varsayılıyordu; gerçek ödemede geçici bir ağ hatası müşteriye
 * "Bu bir ödeme benzetimidir, kart girmeyin" gösterip akışı bozuk gösteriyordu.
 * Artık hata ve "Yeniden dene" gösterilir, ödeme düğmeleri çıkmaz.
 */
async function yontemiOgren() {
  yontemHatasi.value = false;
  yukleniyor.value = true;
  try {
    mod.value = (await api.get("/payments/methods")).mode;
  } catch {
    mod.value = null;
    yontemHatasi.value = true;
  } finally {
    yukleniyor.value = false;
  }
}

/** Gerçek ödeme: sağlayıcının güvenli sayfasına gider (kart bilgisi orada girilir). */
async function kartlaOde() {
  processing.value = true;
  try {
    const r = await api.post(`/orders/${route.params.orderId}/checkout-form`, {
      trackingCode: saved.value?.trackingCode ?? null
    });
    window.location.assign(r.paymentPageUrl);
  } catch (error) {
    toast.error(error.message);
    processing.value = false;
  }
}

async function yenidenDene() {
  await router.replace({ query: {} });
  await kartlaOde();
}

async function pay(outcome) {
  processing.value = true;
  try {
    result.value = await api.post(`/orders/${route.params.orderId}/payment`, {
      outcome,
      trackingCode: saved.value?.trackingCode ?? null
    });
    await cart.load().catch(() => {});
    toast[outcome === "success" ? "success" : "info"](
      outcome === "success" ? "Ödeme alındı." : "Ödeme başarısız olarak işaretlendi, stok iade edildi."
    );
  } catch (error) {
    toast.error(error.message);
  } finally {
    processing.value = false;
  }
}
</script>

<template>
  <div class="mx-auto max-w-2xl">
    <PageHeader title="Ödeme" :description="saved ? `Sipariş ${saved.orderNumber}` : ''" />

    <AlertBox v-if="mod === 'simulated'" tone="warn" title="Bu bir ödeme benzetimidir">
      Gerçek bir ödeme sağlayıcısı bağlı değildir ve hiçbir para hareketi olmaz.
      <strong>Kart bilgisi girmeyin.</strong> Aşağıdan sonucu siz seçersiniz; sistem gerçek bir ödeme
      dönmüş gibi davranır.
    </AlertBox>

    <AlertBox v-if="yontemHatasi" tone="error" title="Ödeme yöntemi yüklenemedi" class="mt-6">
      <p>Bağlantı kurulamadı. Siparişiniz kayıtlı; ödeme seçenekleri açılınca devam edebilirsiniz.</p>
      <button type="button" class="btn-secondary mt-3" :disabled="yukleniyor" @click="yontemiOgren">
        {{ yukleniyor ? "Deneniyor…" : "Yeniden dene" }}
      </button>
    </AlertBox>

    <AlertBox v-if="donus" :tone="donus.tone" class="mb-2">
      <p class="font-semibold">{{ donus.metin }}</p>
    </AlertBox>

    <div v-if="saved" class="card mt-6 space-y-4 p-5">
      <KopyaliDeger etiket="Sipariş numaranız" :deger="saved.orderNumber" dugme="Numarayı kopyala" hata="Numarayı seçip kopyalayabilirsiniz." />
      <KopyaliDeger v-if="saved.trackingCode" etiket="Sipariş takip kodunuz" :deger="saved.trackingCode" />
      <p class="text-xs text-ink-500">
        Bu kodu saklayın. Siparişinizi sipariş takip sayfasında sipariş numaranız ve bu kodla sorgulayabilirsiniz;
        üyeler kodu siparişlerim sayfasında da görür.
      </p>
    </div>

    <AlertBox v-else-if="!auth.isSignedIn" tone="warn" class="mt-6">
      Bu siparişin takip kodu bu sekmede bulunamadı. Ödeme yapabilmek için siparişi oluşturduğunuz
      sekmeyi kullanın ya da giriş yaparak
      <RouterLink :to="{ name: 'account-orders' }" class="font-semibold underline">siparişlerinizden</RouterLink>
      devam edin.
    </AlertBox>

    <!-- Gerçek ödeme (iyzico) -->
    <div v-if="mod === 'iyzico' && (!donus || tekrarDenenebilir)" class="mt-6 space-y-3">
      <button
        type="button"
        class="btn-primary w-full py-3"
        :disabled="processing"
        @click="tekrarDenenebilir ? yenidenDene() : kartlaOde()"
      >
        {{ processing ? "Ödeme sayfası açılıyor…" : tekrarDenenebilir ? "Yeniden dene" : "Kartla öde" }}
      </button>
      <p class="text-center text-xs text-ink-500">
        Kart bilgilerinizi iyzico'nun güvenli ödeme sayfasında girersiniz; Donanex kart bilgisi görmez ve saklamaz.
      </p>
    </div>

    <!-- Benzetim -->
    <div v-if="mod === 'simulated' && !result && !donus" class="mt-6 flex flex-col gap-3">
      <button type="button" class="btn-primary py-3" :disabled="processing" @click="pay('success')">
        {{ processing ? "İşleniyor…" : "Ödemeyi başarılı tamamla" }}
      </button>
      <button type="button" class="btn-secondary py-3" :disabled="processing" @click="pay('failure')">
        Ödemeyi başarısız olarak dene
      </button>
    </div>

    <div v-if="result || (donus && !tekrarDenenebilir)" class="mt-6 space-y-4">
      <AlertBox v-if="result" :tone="result.status === 'paid' ? 'success' : 'error'">
        <p v-if="result.status === 'paid'" class="font-semibold">
          Ödeme alındı — sipariş {{ result.orderNumber }} onaylandı.
        </p>
        <p v-else class="font-semibold">
          Ödeme tamamlanamadı. Sipariş iptal edildi ve ürünler stoğa geri alındı.
        </p>
      </AlertBox>

      <div class="flex flex-wrap gap-3">
        <RouterLink v-if="auth.isSignedIn" :to="{ name: 'account-orders' }" class="btn-primary">
          Siparişlerime git
        </RouterLink>
        <RouterLink
          v-else-if="saved"
          :to="{ name: 'track', query: { no: saved.orderNumber } }"
          class="btn-primary"
        >
          Siparişimi takip et
        </RouterLink>
        <RouterLink :to="{ name: 'products' }" class="btn-secondary">Alışverişe devam et</RouterLink>
      </div>

      <p v-if="!auth.isSignedIn" class="rounded-lg bg-ink-50 p-4 text-sm text-ink-600">
        <RouterLink :to="{ name: 'register' }" class="font-semibold text-brand-600">Hesap oluşturursanız</RouterLink>
        bundan sonraki siparişlerinizi takip kodu olmadan görebilir, adreslerinizi kaydedebilirsiniz.
      </p>
    </div>
  </div>
</template>
