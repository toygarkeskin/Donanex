<script setup>
/*
 * Ürün görseli kutusu.
 *
 * Tek bir görsel gösterir ve her yerde AYNI zemine oturtur. İşi, oranları
 * birbirini tutmayan fotoğrafların listede aynı çerçevede görünmesini
 * sağlamak.
 *
 * BURADA BİR ZAMANLAR arka planda aynı fotoğrafın bulanık bir kopyası
 * vardı; boş bantları doldurmak içindi. Açık temada göze çarpmıyordu ama
 * koyu temada apaçık görünüyor ve "iki fotoğraf üst üste binmiş" gibi
 * duruyordu. Kaldırıldı: bir ürünün bir fotoğrafı olur.
 *
 * Zemin ".urun-zemin" (style.css): iki temada da aydınlık bir geçiş ve
 * "multiply" karışımı. Ürün fotoğraflarının beyaz fonu zeminde eriyor, kart
 * içinde ayrı bir beyaz dikdörtgen kalmıyor.
 */
defineProps({
  src: { type: String, required: true },
  alt: { type: String, default: "" },
  /** Dar kutularda (sepet satırı gibi) iç boşluk küçülsün. */
  padding: { type: String, default: "p-3" },
  /** Liste dışındaki tek görsellerde tembel yükleme istenmeyebilir. */
  lazy: { type: Boolean, default: true }
});
</script>

<template>
  <div class="flex h-full w-full items-center justify-center overflow-hidden urun-zemin">
    <img
      :src="src"
      :alt="alt"
      :loading="lazy ? 'lazy' : 'eager'"
      class="h-full w-full object-contain"
      :class="padding"
    />
  </div>
</template>
