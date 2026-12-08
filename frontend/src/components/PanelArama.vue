<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import AppIcon from "./AppIcon.vue";

/*
 * Panel içi hızlı geçiş (Ctrl K).
 *
 * Yönetim menüsünde yirmi bağlantı var; adını bilen kişi menüde aramak yerine
 * yazıp Enter'a basabilsin. Yalnızca menüdeki SAYFALARI arar, veri aramaz.
 */
const props = defineProps({
  /** [{ label, grup, icon, to }] */
  ogeler: { type: Array, default: () => [] }
});

const router = useRouter();
const acik = ref(false);
const metin = ref("");
const secili = ref(0);
const giris = ref(null);

const kucuk = (s) => (s ?? "").toLocaleLowerCase("tr-TR");
const sonuclar = computed(() => {
  const aranan = kucuk(metin.value.trim());
  if (!aranan) return props.ogeler;
  return props.ogeler.filter((o) => kucuk(`${o.label} ${o.grup}`).includes(aranan));
});

watch(metin, () => (secili.value = 0));

async function ac() {
  metin.value = "";
  secili.value = 0;
  acik.value = true;
  await nextTick();
  giris.value?.focus();
}

function git(oge) {
  if (!oge) return;
  acik.value = false;
  router.push(oge.to);
}

function tus(olay) {
  if ((olay.ctrlKey || olay.metaKey) && olay.key.toLowerCase() === "k") {
    olay.preventDefault();
    acik.value ? (acik.value = false) : ac();
  } else if (acik.value && olay.key === "Escape") {
    acik.value = false;
  }
}

function listeTusu(olay) {
  const n = sonuclar.value.length;
  if (!n) return;
  if (olay.key === "ArrowDown") secili.value = (secili.value + 1) % n;
  else if (olay.key === "ArrowUp") secili.value = (secili.value - 1 + n) % n;
  else return;
  olay.preventDefault();
}

onMounted(() => document.addEventListener("keydown", tus));
onBeforeUnmount(() => document.removeEventListener("keydown", tus));
</script>

<template>
  <button
    type="button"
    class="flex items-center gap-2.5 rounded-xl p-2 text-sm text-ink-500 hover:bg-ink-100 sm:w-72 sm:border sm:border-ink-200 sm:bg-ink-50 sm:px-3"
    aria-label="Panelde sayfa ara"
    @click="ac"
  >
    <AppIcon name="arama" :size="17" />
    <span class="hidden flex-1 text-left sm:block">Sayfa ara…</span>
    <kbd class="hidden rounded-md border border-ink-200 bg-surface px-1.5 py-0.5 text-[11px] font-semibold sm:block">Ctrl K</kbd>
  </button>

  <Teleport to="body">
    <div v-if="acik" class="fixed inset-0 z-[60] flex items-start justify-center bg-night/50 px-4 pt-[12vh] backdrop-blur-sm" @click.self="acik = false">
      <div class="w-full max-w-lg overflow-hidden rounded-2xl border border-ink-200 bg-surface shadow-2xl" role="dialog" aria-modal="true" aria-label="Sayfa ara">
        <form class="flex items-center gap-3 border-b border-ink-200 px-4" @submit.prevent="git(sonuclar[secili])">
          <AppIcon name="arama" :size="18" class="text-ink-400" />
          <input
            ref="giris"
            v-model="metin"
            type="text"
            class="w-full bg-transparent py-4 text-sm text-ink-900 outline-none placeholder:text-ink-400"
            placeholder="Gitmek istediğiniz sayfa…"
            aria-label="Sayfa adı"
            @keydown="listeTusu"
          />
          <kbd class="rounded-md border border-ink-200 px-1.5 py-0.5 text-[11px] font-semibold text-ink-400">Esc</kbd>
        </form>
        <ul class="max-h-[50vh] overflow-y-auto p-2">
          <li v-for="(oge, i) in sonuclar" :key="oge.grup + oge.label">
            <button
              type="button"
              class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium"
              :class="i === secili ? 'bg-brand-50 text-brand-700' : 'text-ink-700'"
              @mousemove="secili = i"
              @click="git(oge)"
            >
              <AppIcon :name="oge.icon" :size="17" />
              <span class="flex-1">{{ oge.label }}</span>
              <span class="text-xs text-ink-400">{{ oge.grup }}</span>
            </button>
          </li>
          <li v-if="!sonuclar.length" class="px-3 py-8 text-center text-sm text-ink-500">Eşleşen sayfa yok.</li>
        </ul>
      </div>
    </div>
  </Teleport>
</template>
