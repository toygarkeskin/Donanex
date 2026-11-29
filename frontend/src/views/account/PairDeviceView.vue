<script setup>
import { onMounted, ref } from "vue";
import { RouterLink } from "vue-router";
import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
import AlertBox from "../../components/AlertBox.vue";
import FormField from "../../components/FormField.vue";

/*
 * QR ile giriş onayı (girişli cihaz tarafı): telefonun kamerasıyla okutulan
 * QR bu sayfayı açar. Belirteç adresin "#" kısmında gelir; okunur okunmaz
 * adresten silinir (geçmişte ve ekran görüntüsünde kalmasın).
 *
 * Onay için yeni cihazda görünen 2 haneli sayının burada YAZILMASI gerekir:
 * kullanıcı başkasının gönderdiği bir QR'ı farkında olmadan onaylamasın.
 */
const belirtec = ref("");
const istek = ref(null);
const sayi = ref("");
const durum = ref("yukleniyor");
const hata = ref("");
const isleniyor = ref(false);

onMounted(async () => {
  belirtec.value = new URLSearchParams(window.location.hash.slice(1)).get("t") || "";
  if (belirtec.value) history.replaceState(null, "", window.location.pathname);
  if (!belirtec.value) {
    durum.value = "gecersiz";
    hata.value = "QR bağlantısı eksik. Yeni cihazdaki QR'ı yeniden okutun.";
    return;
  }
  try {
    istek.value = await api.post("/me/qr/inspect", { scanToken: belirtec.value });
    durum.value = "hazir";
  } catch (e) {
    durum.value = "gecersiz";
    hata.value = e.message;
  }
});

async function karar(approve) {
  hata.value = "";
  isleniyor.value = true;
  try {
    const r = await api.post("/me/qr/approve", { scanToken: belirtec.value, code: sayi.value, approve });
    durum.value = r.approved ? "onaylandi" : "reddedildi";
  } catch (e) {
    hata.value = e.message;
    sayi.value = "";
    if (/iptal|süresi doldu|kullanıldı/i.test(e.message)) durum.value = "gecersiz";
  } finally {
    isleniyor.value = false;
  }
}
</script>

<template>
  <div class="mx-auto max-w-md">
    <div class="card p-6">
      <h1 class="text-xl font-bold text-ink-900">Yeni cihaza giriş onayı</h1>

      <p v-if="durum === 'yukleniyor'" class="mt-4 text-sm text-ink-500">İstek kontrol ediliyor…</p>

      <template v-else-if="durum === 'hazir'">
        <p class="mt-2 text-sm text-ink-600">Bu cihaz hesabınıza giriş yapmak istiyor:</p>
        <dl class="mt-3 space-y-1 rounded-lg border border-ink-200 p-3 text-sm">
          <div class="flex justify-between gap-3"><dt class="text-ink-500">Cihaz</dt><dd class="font-medium text-ink-900">{{ istek.device }}</dd></div>
          <div class="flex justify-between gap-3"><dt class="text-ink-500">IP</dt><dd class="font-mono text-ink-900">{{ istek.ip || "—" }}</dd></div>
          <div class="flex justify-between gap-3"><dt class="text-ink-500">Saat</dt><dd class="text-ink-900">{{ formatDate(istek.createdAt) }}</dd></div>
        </dl>
        <AlertBox tone="warn" class="mt-4">
          Yalnızca şu an <strong>kendi önünüzdeki</strong> cihazda giriş yapıyorsanız onaylayın. Biri size QR gönderip
          "okut" dediyse reddedin.
        </AlertBox>
        <form class="mt-4 space-y-3" @submit.prevent="karar(true)">
          <FormField id="eslesme-sayisi" label="Yeni cihazda görünen sayı" required>
            <input
              id="eslesme-sayisi"
              v-model="sayi"
              type="text"
              inputmode="numeric"
              maxlength="2"
              pattern="\d{2}"
              required
              autocomplete="off"
              class="field text-center font-mono text-3xl tracking-[0.4em]"
            />
          </FormField>
          <AlertBox v-if="hata" tone="error">{{ hata }}</AlertBox>
          <button type="submit" class="btn-primary w-full" :disabled="isleniyor || !/^\d{2}$/.test(sayi)">
            {{ isleniyor ? "Onaylanıyor…" : "Onayla ve giriş yap" }}
          </button>
          <button type="button" class="btn-ghost w-full text-red-600" :disabled="isleniyor" @click="karar(false)">
            Bu ben değilim, reddet
          </button>
        </form>
      </template>

      <AlertBox v-else-if="durum === 'onaylandi'" tone="success" class="mt-4">
        Onaylandı. Yeni cihazda oturum açılıyor; bu sayfayı kapatabilirsiniz.
      </AlertBox>
      <AlertBox v-else-if="durum === 'reddedildi'" tone="info" class="mt-4">
        İstek reddedildi; yeni cihazda oturum açılmadı.
      </AlertBox>
      <AlertBox v-else tone="error" class="mt-4">{{ hata }}</AlertBox>

      <RouterLink :to="{ name: 'account-security' }" class="mt-5 inline-block text-sm font-medium text-brand-600">
        Açık oturumlarım →
      </RouterLink>
    </div>
  </div>
</template>
