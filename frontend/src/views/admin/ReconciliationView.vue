<script setup>
import PageHeader from "../../components/PageHeader.vue";
import MutabakatRaporu from "../../components/MutabakatRaporu.vue";

/* Platform mutabakatı: tahsilat, sipariş tutarı ve iadeler; tüm tutarsızlıklar. */
</script>

<template>
  <div>
    <PageHeader
      title="Mutabakat"
      description="Başarılı ödemeler, sipariş tutarları ve iadeler gün gün; ödeme, sipariş ve iade kayıtları arasındaki tutarsızlıklar."
    />
    <MutabakatRaporu yol="/admin/reconciliation" tur="platform" />
  </div>
</template>
