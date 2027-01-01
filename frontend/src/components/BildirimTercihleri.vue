<script setup>
import { onMounted, ref } from "vue";
import { api } from "../lib/api";
import { useToastStore } from "../stores/toast";
import AlertBox from "./AlertBox.vue";
import TarayiciBildirimi from "./TarayiciBildirimi.vue";

/*
 * Bildirim tercihleri: yalnızca kapatılabilen konular listelenir. Güvenlik,
 * ödeme, iptal ve iade bildirimleri sunucuda da kapatılamaz.
 */
const KONULAR = {
  shipping: { ad: "Kargo adımları", aciklama: "Paket hazırlanıyor, kargoya verildi, teslim edildi" },
  support: { ad: "Destek yanıtları", aciklama: "Destek talebinize cevap yazıldığında" },
  feedback: { ad: "Soru ve yorum yanıtları", aciklama: "Mağaza sorunuzu ya da yorumunuzu yanıtladığında" }
};

const toast = useToastStore();
const konular = ref([]);
const hata = ref("");
const kaydediliyor = ref(false);

async function yukle() {
  hata.value = "";
  try {
    konular.value = (await api.get("/me/notification-preferences")).topics;
  } catch (e) {
    hata.value = e.message;
  }
}

async function kaydet() {
  kaydediliyor.value = true;
  try {
    const r = await api.put("/me/notification-preferences", { topics: konular.value });
    toast.success(r.message);
  } catch (e) {
    toast.error(e.message);
  } finally {
    kaydediliyor.value = false;
  }
}

onMounted(yukle);
</script>

<template>
  <section id="bildirim" class="card scroll-mt-24 p-5" aria-labelledby="bildirim-baslik">
    <h2 id="bildirim-baslik" class="text-base font-semibold text-ink-900">Bildirim tercihleri</h2>
    <p class="mt-2 text-sm text-ink-600">
      Hangi gelişmelerde e-posta ve site içi bildirim alacağınızı seçin. Güvenlik, giriş kodu, sipariş ve ödeme,
      iptal, iade ve garanti bildirimleri her zaman gönderilir.
    </p>

    <TarayiciBildirimi />

    <AlertBox v-if="hata" tone="error" class="mt-4">
      {{ hata }}
      <button type="button" class="font-semibold underline" @click="yukle">Yeniden dene</button>
    </AlertBox>

    <form v-else-if="konular.length" class="mt-4" @submit.prevent="kaydet">
      <ul class="divide-y divide-ink-200 rounded-lg border border-ink-200">
        <li v-for="k in konular" :key="k.topic" class="flex flex-wrap items-center justify-between gap-3 p-4">
          <div class="min-w-0">
            <p class="font-medium text-ink-900">{{ KONULAR[k.topic]?.ad || k.topic }}</p>
            <p class="mt-0.5 text-sm text-ink-500">{{ KONULAR[k.topic]?.aciklama }}</p>
          </div>
          <fieldset class="flex shrink-0 gap-4">
            <legend class="sr-only">{{ KONULAR[k.topic]?.ad || k.topic }}</legend>
            <label class="flex items-center gap-2 text-sm text-ink-700">
              <input v-model="k.email" type="checkbox" class="size-4 accent-brand-600" />
              E-posta
            </label>
            <label class="flex items-center gap-2 text-sm text-ink-700">
              <input v-model="k.inApp" type="checkbox" class="size-4 accent-brand-600" />
              Site içi
            </label>
          </fieldset>
        </li>
      </ul>
      <button type="submit" class="btn-primary mt-4" :disabled="kaydediliyor">
        {{ kaydediliyor ? "Kaydediliyor…" : "Tercihlerimi kaydet" }}
      </button>
    </form>

    <p v-else class="mt-4 text-sm text-ink-500" role="status">Yükleniyor…</p>
  </section>
</template>
