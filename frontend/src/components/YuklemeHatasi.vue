<script setup>
import AlertBox from "./AlertBox.vue";

/*
 * Liste/ayrıntı yüklenemediğinde gösterilen ortak hata kutusu: sunucunun
 * Türkçe mesajı ve "Yeniden dene" düğmesi. Sayfa, başarılı yüklemede
 * mesajını boşaltarak kutuyu kaldırır.
 */
defineProps({
  mesaj: { type: String, required: true }
});
defineEmits(["tekrar"]);
</script>

<template>
  <div role="alert">
    <AlertBox tone="error">
      <div class="flex flex-wrap items-center gap-3">
        <span>{{ mesaj }}</span>
        <button type="button" class="btn-secondary" @click="$emit('tekrar')">Yeniden dene</button>
      </div>
    </AlertBox>
  </div>
</template>
