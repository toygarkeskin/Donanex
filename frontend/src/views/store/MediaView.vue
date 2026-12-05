<script setup>
import MedyaKutuphanesi from "../../components/MedyaKutuphanesi.vue";
import { useMagaza } from "../../lib/magaza";

const { id: storeId } = useMagaza();
</script>

<template>
  <MedyaKutuphanesi
    :key="storeId"
    :base="`/stores/${storeId}/media`"
    title="Medya kütüphanesi"
    description="Mağazanızın görselleri. Yalnızca mağazanızın çalışanları görür."
  />
</template>
