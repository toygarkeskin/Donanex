<script setup>
import { onMounted, ref } from "vue";
import { useAuthStore } from "../stores/auth";
import { useToastStore } from "../stores/toast";
import { ac, durum, kapat } from "../lib/tarayiciBildirimi";

/* Site kapalıyken gelen bildirimler. Desteklenmiyorsa hiç görünmez. */
const auth = useAuthStore();
const toast = useToastStore();
const hal = ref("yok");
const calisiyor = ref(false);

async function yenile() {
  hal.value = await durum(auth.user?.id).catch(() => "yok");
}

async function degistir() {
  calisiyor.value = true;
  try {
    const r = hal.value === "acik" ? await kapat() : await ac(auth.user.id);
    toast.success(r.message);
  } catch (e) {
    toast.error(e.message);
  } finally {
    await yenile();
    calisiyor.value = false;
  }
}

onMounted(yenile);
</script>

<template>
  <div v-if="hal !== 'yok'" class="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ink-200 p-4">
    <div class="min-w-0 flex-1">
      <p class="font-medium text-ink-900">Bu tarayıcıda bildirim</p>
      <p class="mt-0.5 text-sm text-ink-500">
        {{
          hal === "engelli"
            ? "Tarayıcı bu site için bildirimleri engelliyor. İzni tarayıcının site ayarlarından açabilirsiniz."
            : "Site kapalıyken de haber verilir. Çıkış yapınca bu tarayıcıya gönderilmez."
        }}
      </p>
    </div>
    <button v-if="hal !== 'engelli'" type="button" class="btn-secondary" :disabled="calisiyor" @click="degistir">
      {{ hal === "acik" ? "Kapat" : "Aç" }}
    </button>
  </div>
</template>
