<script setup>
import { RouterLink, RouterView } from "vue-router";
import { useAuthStore } from "../../stores/auth";
import AppIcon from "../../components/AppIcon.vue";

const auth = useAuthStore();

// Telefonda hap biçimli sekme, geniş ekranda menü satırı.
const OGE =
  "flex min-h-11 shrink-0 snap-start items-center gap-2 whitespace-nowrap rounded-full border border-ink-200 bg-surface px-4 py-2 text-sm font-semibold text-ink-600 transition duration-200 hover:border-brand-500/50 active:scale-95 lg:gap-3 lg:rounded-xl lg:border-transparent lg:px-3 lg:py-2.5 lg:hover:bg-ink-100";

const links = [
  { name: "account-orders", label: "Siparişlerim", icon: "kargo" },
  { name: "account-favorites", label: "Favorilerim", icon: "kalp" },
  { name: "account-loyalty", label: "Puanlarım", icon: "kupon" },
  { name: "account-addresses", label: "Adreslerim", icon: "konum" },
  { name: "account-tickets", label: "Destek Taleplerim", icon: "destek" },
  { name: "account-settings", label: "Ayarlar", icon: "ayarlar" },
  { name: "account-security", label: "Güvenlik", icon: "kalkan" }
];
</script>

<template>
  <div class="grid grid-cols-1 gap-5 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-8">
    <aside class="min-w-0 lg:sticky lg:top-36 lg:h-fit">
      <div class="devre hidden items-center gap-3 rounded-t-2xl bg-night p-4 text-white lg:flex">
        <span class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-lg font-semibold" aria-hidden="true">
          {{ (auth.displayName || "?").charAt(0).toLocaleUpperCase("tr-TR") }}
        </span>
        <span class="min-w-0">
          <span class="block text-[10px] font-bold uppercase tracking-widest text-night-accent">Hesabım</span>
          <span class="block truncate text-sm font-bold">{{ auth.displayName }}</span>
        </span>
      </div>
      <nav
        class="-mx-4 flex snap-x gap-2 overflow-x-auto scroll-smooth px-4 pb-1 [mask-image:linear-gradient(to_right,transparent,#000_1rem,#000_calc(100%-2rem),transparent)] [scrollbar-width:none] lg:[mask-image:none] lg:mx-0 lg:flex-col lg:gap-1 lg:overflow-visible lg:rounded-b-2xl lg:border lg:border-t-0 lg:border-ink-200 lg:bg-surface lg:p-2"
        aria-label="Hesap menüsü"
      >
        <RouterLink v-for="link in links" :key="link.name" :to="{ name: link.name }" :class="OGE" active-class="secili">
          <AppIcon :name="link.icon" :size="18" /> {{ link.label }}
        </RouterLink>

        <RouterLink v-if="auth.hasStorePanel" :to="{ name: 'store-panel' }" :class="OGE">
          <AppIcon name="magaza" :size="18" /> Mağaza Paneli
        </RouterLink>
        <RouterLink v-else :to="{ name: 'account-store-application' }" :class="OGE" active-class="secili">
          <AppIcon name="magaza" :size="18" /> Mağaza Aç
        </RouterLink>
      </nav>
    </aside>

    <div class="min-w-0"><RouterView /></div>
  </div>
</template>

<style scoped>
.secili {
  border-color: var(--color-brand-600);
  background-color: var(--color-brand-600);
  color: #fff;
}
</style>
