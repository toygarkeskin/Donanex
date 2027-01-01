<script setup>
import { useAuthStore } from "../stores/auth";

// Demo hesabında her sayfanın üstünde durur; neden kaydedilmediğini baştan söyler.
const auth = useAuthStore();

async function cik() {
  await auth.signOut();
  window.location.assign("/");
}
</script>

<template>
  <div role="status" class="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-amber-100 px-4 py-2 text-sm text-amber-900">
    <span>Demo: kayıtlar örnektir, değişiklik kaydedilmez.</span>
    <button type="button" class="font-semibold underline" @click="cik">Demodan çık</button>
  </div>
</template>
