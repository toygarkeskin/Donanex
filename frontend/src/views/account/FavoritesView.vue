<script setup>
import { vReveal } from "../../lib/reveal";
import { onMounted, ref } from "vue";
import { api } from "../../lib/api";
import { useFavoriStore } from "../../stores/favori";
import PageHeader from "../../components/PageHeader.vue";
import EmptyState from "../../components/EmptyState.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import ProductCard from "../../components/ProductCard.vue";

/* Favorilerim: sunucudaki liste. Kalp kapatılınca kart listeden hemen düşer. */
const favori = useFavoriStore();
const urunler = ref([]);
const loading = ref(true);
const yuklemeHatasi = ref("");

async function load() {
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    urunler.value = (await api.get("/me/favorites")).items;
  } catch (e) {
    yuklemeHatasi.value = e.message || "Favorileriniz yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

// Kalp kapanınca (depodaki kimlik düşer) kartı da listeden çıkar.
const gorunen = () => urunler.value.filter((u) => favori.has(u.id));

onMounted(load);
</script>

<template>
  <div>
    <PageHeader title="Favorilerim" description="Beğendiğiniz ürünler. Satıştan kalkan ürünler burada görünmez." />
    <LoadingBlock v-if="loading" :rows="3" />
    <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />
    <EmptyState
      v-else-if="!gorunen().length"
      icon="kalp"
      title="Henüz favoriniz yok"
      description="Bir ürünün üstündeki kalbe basarak buraya ekleyebilirsiniz."
    />
    <div v-else class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]">
      <ProductCard v-for="(u, i) in gorunen()" :key="u.id" v-reveal="i % 6" :product="u" />
    </div>
  </div>
</template>
