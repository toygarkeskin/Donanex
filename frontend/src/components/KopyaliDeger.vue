<script setup>
import { onBeforeUnmount, ref } from "vue";
import { useToastStore } from "../stores/toast";

/**
 * Etiketli, kopyalanabilir bir değer (sipariş numarası, takip kodu).
 * Değer olduğu gibi gösterilir ve kopyalanır: kesilmez, değiştirilmez.
 */
const props = defineProps({
  etiket: { type: String, required: true },
  deger: { type: String, required: true },
  dugme: { type: String, default: "Kopyala" },
  hata: { type: String, default: "Kodu seçip kopyalayabilirsiniz." },
  yaziSinifi: { type: String, default: "" }
});

const toast = useToastStore();
const kopyalandi = ref(false);
let zamanlayici = null;

/** Pano API'si yoksa (güvensiz bağlam) eski yöntem; olmazsa false döner. */
function eskiKopya(metin) {
  try {
    const alan = document.createElement("textarea");
    alan.value = metin;
    alan.setAttribute("readonly", "");
    alan.style.position = "fixed";
    alan.style.opacity = "0";
    document.body.appendChild(alan);
    alan.select();
    const tamam = document.execCommand("copy");
    document.body.removeChild(alan);
    return tamam;
  } catch {
    return false;
  }
}

async function kopyala() {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(props.deger);
    else if (!eskiKopya(props.deger)) throw new Error("pano yok");
    kopyalandi.value = true;
    clearTimeout(zamanlayici);
    zamanlayici = setTimeout(() => (kopyalandi.value = false), 2500);
  } catch {
    toast.info(props.hata);
  }
}

onBeforeUnmount(() => clearTimeout(zamanlayici));
</script>

<template>
  <div>
    <p class="text-xs font-semibold uppercase tracking-wide text-ink-500">{{ etiket }}</p>
    <div class="mt-1 flex flex-wrap items-center gap-2">
      <code class="flex-1 select-all break-all rounded-lg bg-ink-100 px-3 py-2 font-mono text-sm" :class="yaziSinifi">{{ deger }}</code>
      <button type="button" class="btn-secondary" @click.stop.prevent="kopyala">
        {{ kopyalandi ? "Kopyalandı" : dugme }}
      </button>
    </div>
  </div>
</template>
