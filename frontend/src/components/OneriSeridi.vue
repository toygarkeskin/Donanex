<script setup>
import { computed, ref, watch } from "vue";
import { api, query } from "../lib/api";
import ProductCard from "./ProductCard.vue";
import YataySerit from "./YataySerit.vue";

/*
 * "Bunları da sepete ekleyebilirsiniz" şeridi.
 *
 * Öneriler TAMAMLAYICI: sepette mouse varsa klavye, mousepad, kulaklık
 * geliyor — bir mouse daha değil (kural sunucuda, domain/catalog/Complements).
 * Ürün verilmezse (boş sepet) farklı kategorilerden en yeni ürünler geliyor.
 *
 * Kart, sitenin her yerindeki ürün kartıyla AYNI (ProductCard, "vitrin"
 * görünümü): sepete ekleme yalnızca ürün sayfasında yapılır.
 *
 * Şerit yatay kayıyor (oklar başlık satırında, telefonda parmakla):
 * sitedeki uygun ürün sayısı kadar öneri sığıyor, sayfa uzamıyor.
 */
const props = defineProps({
  urunIdleri: { type: Array, default: () => [] },
  baslik: { type: String, default: "Bunları da sepete ekleyebilirsiniz" },
  adet: { type: Number, default: 24 }
});

const oneriler = ref([]);

/* Kimlik listesi değişmedikçe yeniden istek atılmıyor (sıra önemsiz). */
const anahtar = computed(() => [...props.urunIdleri].sort().join(","));

async function yukle() {
  try {
    const sonuc = await api.get(`/oneriler${query({ adet: props.adet })}${props.urunIdleri.map((id) => `&urun=${id}`).join("")}`);
    oneriler.value = sonuc.items ?? [];
  } catch {
    // Öneri yüklenemezse şerit hiç çizilmiyor; sayfanın geri kalanı etkilenmesin.
    oneriler.value = [];
  }
}

watch(anahtar, yukle, { immediate: true });
</script>

<template>
  <section v-if="oneriler.length">
    <YataySerit :etiket="baslik" :baslik="baslik">
      <!-- pt-1: hover'da yükselen kartın üstü şeridin kaydırma kutusunda kesilmesin. -->
      <div v-for="urun in oneriler" :key="urun.id" class="w-48 shrink-0 snap-start pb-2 pt-1 sm:w-56">
        <ProductCard :product="urun" gorunum="vitrin" />
      </div>
    </YataySerit>
  </section>
</template>
