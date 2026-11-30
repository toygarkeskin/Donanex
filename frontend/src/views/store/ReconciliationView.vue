<script setup>
import { computed } from "vue";
import { useMagaza } from "../../lib/magaza";
import PageHeader from "../../components/PageHeader.vue";
import MutabakatRaporu from "../../components/MutabakatRaporu.vue";

/* Mağazanın mutabakatı: ödenen satış, kupon indirimi ve iadeler günlük. Mağaza sahibi görür. */
const { id: storeId } = useMagaza();
const yol = computed(() => `/stores/${storeId.value}/reconciliation`);
</script>

<template>
  <div>
    <PageHeader
      title="Mutabakat"
      description="Ödemesi alınmış satışlar, kupon indirimi, iadeler, platform komisyonu ve hakedişiniz gün gün. Komisyon sipariş anındaki orandan (%10) hesaplanır; iade edilen tutarın komisyonu geri döner."
    />
    <MutabakatRaporu :yol="yol" tur="magaza" />
  </div>
</template>
