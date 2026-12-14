<script setup>
import { RouterLink, useRoute } from "vue-router";
import YataySerit from "./YataySerit.vue";
import ProductImage from "./ProductImage.vue";

/*
 * Kategori şeridi: ürün listesinin üstündeki görsel hızlı filtre. Her karo o
 * kategorideki en yeni ürünün fotoğrafını ve ürün sayısını taşır (sunucudan).
 *
 * Kaydırma ipuçları (ok düğmeleri ve kenar solması) YataySerit'te;
 * aynı mantık ana sayfadaki markalar şeridinde de kullanılıyor, iki
 * yerde ayrı ayrı yazılmıyor.
 */
defineProps({
  categories: { type: Array, default: () => [] }
});

const route = useRoute();
</script>

<template>
  <nav v-if="categories.length" aria-label="Kategoriler">
    <YataySerit etiket="Kategoriler" bosluk="gap-2.5" class="py-1">
      <RouterLink
        v-for="kategori in categories"
        :key="kategori.id"
        :to="{ name: 'products', query: { kategori: kategori.slug } }"
        class="group flex shrink-0 items-center gap-3 rounded-2xl border py-1.5 pl-1.5 pr-4 transition hover:border-brand-600/45"
        :class="route.query.kategori === kategori.slug ? 'border-brand-600 bg-ink-100 text-ink-900' : 'border-ink-200/70 bg-surface text-ink-700'"
      >
        <span v-if="kategori.imageUrl" class="block size-12 overflow-hidden rounded-xl transition duration-300 group-hover:scale-105">
          <ProductImage :src="kategori.imageUrl" alt="" padding="p-1" />
        </span>
        <span class="whitespace-nowrap" :class="kategori.imageUrl ? '' : 'py-2 pl-2'">
          <span class="block text-sm font-semibold">{{ kategori.name }}</span>
          <span v-if="kategori.productCount" class="block text-xs text-ink-500">{{ kategori.productCount }} ürün</span>
        </span>
      </RouterLink>
    </YataySerit>
  </nav>
</template>
