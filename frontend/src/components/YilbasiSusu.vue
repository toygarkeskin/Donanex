<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { susDurdu } from "../lib/yilbasi";

/*
 * Yılbaşı şeridi ve yağan kar. Renkler, ışıklar ve düğme karı style.css'te (".yilbasi").
 *
 * Kar tek bir tuvalde çizilir; tıklamayı engellemez, menülerin altında kalır, sekme
 * arka plandayken durur. "Hareketi azalt" seçiliyse hiç çizilmez; diğer herkes şeritteki
 * düğmeyle durdurabilir (WCAG 2.2.2: kendiliğinden süren hareket durdurulabilmeli).
 */
const props = defineProps({
  mesaj: { type: String, required: true },
  kar: { type: Boolean, default: true }
});

const tuval = ref(null);
const hareketAz = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const karVar = computed(() => props.kar && !hareketAz && !susDurdu.value);

let kare = 0;
let taneler = [];
let sonAn = 0;

const taneYap = (en, boy, ustten) => ({
  x: Math.random() * en,
  y: ustten ? -6 : Math.random() * boy,
  r: 1 + Math.random() * 2.4,
  hiz: 22 + Math.random() * 38,
  salinim: Math.random() * Math.PI * 2
});

function boyutla() {
  const c = tuval.value;
  if (!c) return;
  c.width = window.innerWidth;
  c.height = window.innerHeight;
  const adet = Math.min(90, Math.round(c.width / 14));
  taneler = Array.from({ length: adet }, () => taneYap(c.width, c.height, false));
}

function ciz(an) {
  const c = tuval.value;
  const k = c?.getContext("2d");
  if (!k) return;
  // Uzun aradan (sekme değişimi) dönünce taneler sıçramasın.
  const gecen = Math.min(0.05, (an - sonAn) / 1000);
  sonAn = an;
  k.clearRect(0, 0, c.width, c.height);
  // Açık temada beyaz kar beyaz sayfada görünmez: çevresine soluk mavi çizgi.
  const acikTema = document.documentElement.dataset.theme !== "dark";
  k.fillStyle = "rgb(255 255 255 / 0.85)";
  k.strokeStyle = "rgb(110 148 196 / 0.75)";
  taneler.forEach((t, i) => {
    t.y += t.hiz * gecen;
    t.salinim += gecen;
    t.x += Math.sin(t.salinim) * 14 * gecen;
    if (t.y > c.height + 6) taneler[i] = taneYap(c.width, c.height, true);
    k.beginPath();
    k.arc(t.x, t.y, t.r, 0, Math.PI * 2);
    k.fill();
    if (acikTema) k.stroke();
  });
  kare = requestAnimationFrame(ciz);
}

function durdur() {
  cancelAnimationFrame(kare);
  kare = 0;
}

function baslat() {
  durdur();
  if (!karVar.value || document.hidden || !tuval.value) return;
  sonAn = performance.now();
  kare = requestAnimationFrame(ciz);
}

// flush: "post" — tuval DOM'a girdikten sonra boyutlanır.
watch(karVar, () => { boyutla(); baslat(); }, { flush: "post" });

onMounted(() => {
  boyutla();
  baslat();
  window.addEventListener("resize", boyutla);
  document.addEventListener("visibilitychange", baslat);
});
onBeforeUnmount(() => {
  durdur();
  window.removeEventListener("resize", boyutla);
  document.removeEventListener("visibilitychange", baslat);
});
</script>

<template>
  <div class="yilbasi-serit" :data-sus-durdu="susDurdu">
    <span>{{ mesaj }}</span>
    <button
      v-if="!hareketAz"
      type="button"
      class="rounded px-1 text-xs text-white/85 underline underline-offset-2 hover:text-white focus-visible:outline-white"
      @click="susDurdu = !susDurdu"
    >
      {{ susDurdu ? "Süsleri oynat" : "Süsleri durdur" }}
    </button>
    <canvas v-if="karVar" ref="tuval" class="yilbasi-kar" aria-hidden="true" />
  </div>
</template>
