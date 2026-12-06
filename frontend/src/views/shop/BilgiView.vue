<script setup>
import { computed, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import { BILGI_SAYFALARI, BILGI_ROTALARI, ILETISIM } from "../../content/bilgiSayfalari";
import AlertBox from "../../components/AlertBox.vue";
import AppIcon from "../../components/AppIcon.vue";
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
  anahtar: { type: String, required: true }
});

/*
 * Panelden yayınlanmış metin varsa o gösterilir; yoksa (ya da sunucuya
 * ulaşılamazsa) koddaki varsayılan metin. Yayınlanan metin yöneticinin
 * kendi metnidir: "örnek metin" uyarısı yalnızca varsayılanda çıkar.
 */
const yayinda = ref(null);
watch(
  () => props.anahtar,
  async (anahtar) => {
    yayinda.value = null;
    try {
      const veri = await api.get(`/pages/${anahtar}`);
      if (anahtar !== props.anahtar) return;
      yayinda.value = veri;
      sayfayiTanimla(veri.title, veri.description || undefined);
    } catch {
      yayinda.value = null;
    }
  },
  { immediate: true }
);

const varsayilan = computed(() => BILGI_SAYFALARI[props.anahtar]);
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

/** Kenardaki "diğer sayfalar" listesi: bulunduğumuz sayfa hariç. */
const digerleri = computed(() =>
  BILGI_ROTALARI.filter((r) => r.anahtar !== props.anahtar).map((r) => ({
    ad: r.ad,
    baslik: BILGI_SAYFALARI[r.anahtar].baslik
  }))
);
</script>

<template>
  <div v-if="sayfa" class="lg:grid lg:grid-cols-[minmax(0,1fr)_16rem] lg:gap-10">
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
      <AlertBox v-if="sayfa.ornekMetin" tone="error" class="mb-6">
        <strong>DEMO — GEÇERLİ BİR HUKUK METNİ DEĞİLDİR.</strong> Donanex bir okul/demo projesidir; gerçek bir şirket,
        gerçek satış ya da gerçek ödeme yoktur. Bu sayfadaki yazı yapının nasıl durduğunu gösteren bir şablondur:
        sizi bağlamaz, hukuki danışmanlık yerine geçmez. Sayfadaki unvan, adres, telefon ve e-posta da örnektir.
        Bu metne dayanarak işlem yapmayın.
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

      <div class="card mt-8">
        <h2 class="text-base font-semibold text-ink-900">Bize ulaşın <span class="text-xs font-normal text-ink-400">(örnek bilgiler — demo)</span></h2>
        <dl class="mt-3 space-y-1.5 text-sm text-ink-600">
          <div class="flex flex-wrap gap-x-2">
            <dt class="text-ink-500">Telefon:</dt>
            <dd>{{ ILETISIM.telefon }} <span class="text-ink-400">({{ ILETISIM.calismaSaatleri }})</span></dd>
          </div>
          <div class="flex flex-wrap gap-x-2">
            <dt class="text-ink-500">E-posta:</dt>
            <dd>{{ ILETISIM.eposta }}</dd>
          </div>
        </dl>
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
        <li v-for="d in digerleri" :key="d.ad" class="border-t border-ink-200 first:border-t-0 lg:border-t-0">
          <RouterLink
            :to="{ name: d.ad }"
            class="block py-2.5 text-sm text-ink-600 hover:text-ink-900 lg:rounded-lg lg:px-2 lg:py-1.5 lg:hover:bg-ink-100"
          >
            {{ d.baslik }}
          </RouterLink>
        </li>
      </ul>
    </aside>
  </div>
</template>
