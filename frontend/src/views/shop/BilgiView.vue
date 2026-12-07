<script setup>
import { computed, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import { BILGI_SAYFALARI, BILGI_ROTALARI } from "../../content/bilgiSayfalari";
import { PROJE, BOS_NOT, SIRKET_SATIRLARI, sirketDegeri } from "../../content/sirketBilgisi";
import { footerAyari, footerYukle } from "../../lib/footerAyari";
import AlertBox from "../../components/AlertBox.vue";
import AppIcon from "../../components/AppIcon.vue";
import EmptyState from "../../components/EmptyState.vue";
import { api } from "../../lib/api";
import { sayfayiTanimla, yapilandirilmisVeri } from "../../lib/sayfaBilgisi";
import { metniBolumlereCevir } from "../../lib/sayfaMetni";

/*
 * Bütün bilgilendirme sayfalarını çizen tek görünüm.
 *
 * Hangi sayfa olduğu rotadan "anahtar" olarak geliyor (bkz. router).
 * Metinler content/bilgiSayfalari.js içinde; burada yalnızca düzen var.
 *
 * Ölçü sınırı (max-w-3xl) bilinçli: uzun metin ekran genişliği kadar
 * uzayınca satırlar 150 karaktere çıkıyor ve göz satır başını kaybediyor.
 */
const props = defineProps({
  anahtar: { type: String, required: true },
  // Panelden açılan ek sayfa (/sayfa/<adres>, karar 95): koddaki varsayılan metni yok.
  ozel: { type: Boolean, default: false }
});

// İletişim bilgisi footer ile aynı kaynaktan (panelden yönetilir; panel boşsa şirket bilgisi, o da boşsa görünmez).
footerYukle();
const iletisim = computed(() => footerAyari.value.contact);

/*
 * Panelden yayınlanmış metin varsa o gösterilir; yoksa (ya da sunucuya
 * ulaşılamazsa) koddaki varsayılan metin. Yayınlanan metin yöneticinin
 * kendi metnidir: "örnek metin" uyarısı yalnızca varsayılanda çıkar.
 */
const yayinda = ref(null);
const yuklendi = ref(false);
watch(
  () => props.anahtar,
  async (anahtar) => {
    yayinda.value = null;
    yuklendi.value = false;
    try {
      const veri = await api.get(`/pages/${anahtar}`);
      if (anahtar !== props.anahtar) return;
      // Yanıt gerçek bir sayfa değilse (başlık ve metin yok) varsayılan metne dön.
      if (!veri || typeof veri.title !== "string" || !veri.title.trim() || typeof veri.body !== "string") return;
      yayinda.value = veri;
      sayfayiTanimla(veri.title, veri.description || undefined);
    } catch {
      yayinda.value = null;
    } finally {
      if (anahtar === props.anahtar) yuklendi.value = true;
    }
  },
  { immediate: true }
);

const varsayilan = computed(() => (props.ozel ? null : BILGI_SAYFALARI[props.anahtar]));
// Ek sayfa yayında değilse (ya da hiç yoksa) "bulunamadı" gösterilir.
const bulunamadi = computed(() => props.ozel && yuklendi.value && !yayinda.value);
watch(bulunamadi, (yok) => {
  if (yok) sayfayiTanimla("Sayfa bulunamadı", undefined, { indeksle: false });
});
const sayfa = computed(() =>
  yayinda.value
    ? {
        baslik: yayinda.value.title,
        aciklama: yayinda.value.description,
        bolumler: metniBolumlereCevir(yayinda.value.body),
        ornekMetin: false
      }
    : varsayilan.value
);

/*
 * SSS sayfası için FAQPage yapılandırılmış verisi: soru = bölüm başlığı,
 * yanıt = o bölümün paragrafları. Veri, ekranda görünen metinle AYNI
 * kaynaktan (varsayılan ya da panelden yayınlanan) üretilir; ekranda olmayan
 * bir soru-yanıt yazılmaz.
 */
watch(
  [() => props.anahtar, sayfa],
  ([anahtar, guncel]) => {
    if (anahtar !== "sss" || !guncel) return yapilandirilmisVeri("sss", null);
    const sorular = (guncel.bolumler ?? [])
      .filter((b) => b.baslik && (b.paragraflar?.length || b.liste?.length))
      .map((b) => ({
        "@type": "Question",
        name: b.baslik,
        acceptedAnswer: { "@type": "Answer", text: [...(b.paragraflar ?? []), ...(b.liste ?? [])].join(" ") }
      }));
    yapilandirilmisVeri("sss", sorular.length ? { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: sorular } : null);
  },
  { immediate: true }
);

/*
 * Kenardaki "diğer sayfalar" listesi: bulunduğumuz sayfa hariç. Sabit sayfalar
 * ve panelden açılıp yayınlanan ek sayfalar (taslaklar sunucudan hiç gelmez).
 */
const ekSayfalar = ref([]);
api
  .get("/pages")
  .then((veri) => (ekSayfalar.value = Array.isArray(veri?.items) ? veri.items : []))
  .catch(() => (ekSayfalar.value = []));
const digerleri = computed(() => [
  ...BILGI_ROTALARI.filter((r) => r.anahtar !== props.anahtar).map((r) => ({
    anahtar: r.anahtar,
    to: { name: r.ad },
    baslik: BILGI_SAYFALARI[r.anahtar].baslik
  })),
  ...ekSayfalar.value
    .filter((s) => s.slug !== props.anahtar)
    .map((s) => ({ anahtar: s.slug, to: { name: "info-custom", params: { anahtar: s.slug } }, baslik: s.title }))
]);
</script>

<template>
  <EmptyState
    v-if="bulunamadi"
    icon="arama"
    baslik-etiketi="h1"
    title="Sayfa bulunamadı"
    description="Bu sayfa kaldırılmış ya da henüz yayınlanmamış olabilir."
  >
    <RouterLink :to="{ name: 'home' }" class="btn-primary">Ana sayfaya dön</RouterLink>
  </EmptyState>
  <div v-else-if="sayfa" class="lg:grid lg:grid-cols-[minmax(0,1fr)_16rem] lg:gap-10">
    <article class="min-w-0 max-w-3xl">
      <header class="mb-6">
        <h1 class="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">{{ sayfa.baslik }}</h1>
        <p v-if="sayfa.aciklama" class="mt-1.5 text-sm text-ink-500">{{ sayfa.aciklama }}</p>
      </header>

      <!--
        Örnek metin uyarısı SAYFANIN ÜSTÜNDE: hukuki metin gibi görünen bir
        yazının gerçek sanılmaması, okunduktan sonra değil okunmadan önce
        belli olmalı.
      -->
      <AlertBox v-if="sayfa.ornekMetin" tone="warn" class="mb-6">
        <strong>{{ PROJE.baslik }}.</strong> {{ PROJE.uyari }}
      </AlertBox>

      <div class="space-y-7">
        <section v-for="(bolum, i) in sayfa.bolumler" :key="i">
          <h2 v-if="bolum.baslik" class="mb-2 text-base font-semibold text-ink-900">
            {{ bolum.baslik }}
          </h2>

          <p v-for="(metin, j) in bolum.paragraflar || []" :key="'p' + j" class="text-sm leading-relaxed text-ink-600">
            {{ metin }}
          </p>

          <ul v-if="bolum.liste" class="mt-2 space-y-1.5">
            <li
              v-for="(madde, k) in bolum.liste"
              :key="'l' + k"
              class="flex gap-2 text-sm leading-relaxed text-ink-600"
            >
              <span class="mt-1 shrink-0 text-brand-600"><AppIcon name="onay" :size="14" /></span>
              {{ madde }}
            </li>
          </ul>
        </section>
      </div>

      <!-- Şirket bilgileri tek kaynaktan (content/sirketBilgisi.js); boş alan not gösterir, uydurma değer yok. -->
      <div v-if="sayfa.ornekMetin" class="card mt-8">
        <h2 class="text-base font-semibold text-ink-900">Şirket bilgileri</h2>
        <dl class="mt-3 space-y-1.5 text-sm text-ink-600">
          <div v-for="[etiket, alan] in SIRKET_SATIRLARI" :key="alan" class="flex flex-wrap gap-x-2">
            <dt class="text-ink-500">{{ etiket }}:</dt>
            <dd :class="sirketDegeri(alan) ? '' : 'text-ink-400'">{{ sirketDegeri(alan) || BOS_NOT }}</dd>
          </div>
        </dl>
      </div>

      <div class="card mt-8">
        <h2 class="text-base font-semibold text-ink-900">Bize ulaşın</h2>
        <dl v-if="iletisim.phone || iletisim.email" class="mt-3 space-y-1.5 text-sm text-ink-600">
          <div v-if="iletisim.phone" class="flex flex-wrap gap-x-2">
            <dt class="text-ink-500">Telefon:</dt>
            <dd>{{ iletisim.phone }} <span v-if="iletisim.hours" class="text-ink-400">({{ iletisim.hours }})</span></dd>
          </div>
          <div v-if="iletisim.email" class="flex flex-wrap gap-x-2">
            <dt class="text-ink-500">E-posta:</dt>
            <dd>{{ iletisim.email }}</dd>
          </div>
        </dl>
        <p v-else class="mt-2 text-sm text-ink-500">Bize destek talebi üzerinden ulaşabilirsiniz.</p>
        <RouterLink :to="{ name: 'support' }" class="btn-primary mt-4 inline-flex">Destek talebi aç</RouterLink>
      </div>
    </article>

    <!--
      Diğer sayfalar listesi telefonda METNİN ALTINDA, masaüstünde yanda.
      Telefonda yukarıda olsaydı kullanıcı aradığı metne ulaşmak için dokuz
      bağlantıyı geçmek zorunda kalırdı.
    -->
    <aside
      class="mt-8 rounded-xl border border-ink-200 p-4 lg:mt-0 lg:rounded-none lg:border-0 lg:p-0"
    >
      <p class="text-xs font-semibold uppercase tracking-wide text-ink-400">Diğer sayfalar</p>
      <ul class="mt-2 lg:mt-3 lg:space-y-1">
        <li v-for="d in digerleri" :key="d.anahtar" class="border-t border-ink-200 first:border-t-0 lg:border-t-0">
          <RouterLink
            :to="d.to"
            class="block py-2.5 text-sm text-ink-600 hover:text-ink-900 lg:rounded-lg lg:px-2 lg:py-1.5 lg:hover:bg-ink-100"
          >
            {{ d.baslik }}
          </RouterLink>
        </li>
      </ul>
    </aside>
  </div>
</template>
