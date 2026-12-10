<script setup>
import { nextTick, onBeforeUnmount, ref, useId, watch } from "vue";

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, required: true },
  message: { type: String, default: "" },
  confirmLabel: { type: String, default: "Onayla" },
  tone: { type: String, default: "danger" },
  busy: { type: Boolean, default: false }
});
const emit = defineEmits(["confirm", "cancel"]);

/*
 * Erişilebilirlik:
 *  - Başlık ve açıklama, ekran okuyucunun pencereyi tanıtabilmesi için aria-labelledby /
 *    aria-describedby ile bağlanır.
 *  - Açılınca odak "Vazgeç" düğmesine gider (yanlışlıkla Enter'a basınca yıkıcı işlem
 *    onaylanmasın); kapanınca odak, pencereyi açan öğeye geri verilir.
 *  - Tab pencerenin içinde döner (arkadaki sayfaya kaçmaz); Escape iptal eder
 *    (işlem sürerken yok sayılır, düğmeler de o sırada kapalıdır).
 */
const kimlik = useId();
const kutu = ref(null);
const vazgecDugmesi = ref(null);
let oncekiOdak = null;

function odagiVer() {
  if (oncekiOdak && typeof oncekiOdak.focus === "function" && document.contains(oncekiOdak)) oncekiOdak.focus();
  oncekiOdak = null;
}

watch(
  () => props.open,
  async (acik) => {
    if (acik) {
      oncekiOdak = document.activeElement;
      await nextTick();
      (vazgecDugmesi.value && !vazgecDugmesi.value.disabled ? vazgecDugmesi.value : kutu.value)?.focus();
    } else {
      odagiVer();
    }
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  if (props.open) odagiVer();
});

function tusaBasildi(olay) {
  if (olay.key === "Escape") {
    if (props.busy) return;
    olay.stopPropagation();
    emit("cancel");
    return;
  }
  if (olay.key !== "Tab" || !kutu.value) return;
  const odaklanabilirler = [...kutu.value.querySelectorAll("button:not([disabled])")];
  if (odaklanabilirler.length === 0) {
    olay.preventDefault();
    kutu.value.focus();
    return;
  }
  const ilk = odaklanabilirler[0];
  const son = odaklanabilirler[odaklanabilirler.length - 1];
  const simdi = document.activeElement;
  if (olay.shiftKey && (simdi === ilk || simdi === kutu.value)) {
    olay.preventDefault();
    son.focus();
  } else if (!olay.shiftKey && simdi === son) {
    olay.preventDefault();
    ilk.focus();
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-40 flex items-center justify-center bg-night/40 p-4"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="`${kimlik}-baslik`"
      :aria-describedby="message ? `${kimlik}-aciklama` : undefined"
      @click.self="emit('cancel')"
      @keydown="tusaBasildi"
    >
      <div ref="kutu" tabindex="-1" class="card w-full max-w-md p-6 shadow-xl outline-none">
        <h2 :id="`${kimlik}-baslik`" class="text-lg font-semibold text-ink-900">{{ title }}</h2>
        <p v-if="message" :id="`${kimlik}-aciklama`" class="mt-2 text-sm text-ink-600">{{ message }}</p>
        <div class="mt-6 flex justify-end gap-2">
          <button ref="vazgecDugmesi" type="button" class="btn-secondary" :disabled="busy" @click="emit('cancel')">Vazgeç</button>
          <button
            type="button"
            :class="tone === 'danger' ? 'btn-danger' : 'btn-primary'"
            :disabled="busy"
            @click="emit('confirm')"
          >
            {{ busy ? "İşleniyor…" : confirmLabel }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
