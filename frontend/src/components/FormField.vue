<script setup>
import { onMounted, ref, watch } from "vue";

const props = defineProps({
  label: { type: String, required: true },
  id: { type: String, required: true },
  hint: { type: String, default: "" },
  error: { type: String, default: "" },
  required: { type: Boolean, default: false }
});

/*
 * İpucu ve hata metni, alana aria-describedby ile bağlanır; hata varken alan
 * aria-invalid olur. Böylece ekran okuyucu alana odaklanınca ne yazılması
 * gerektiğini ve neyin yanlış olduğunu da okur.
 *
 * Alan (input/select/textarea) dışarıdan, slot içinde verildiği için burada
 * DOM üzerinden id ile bulunur; bu sayede onlarca kullanım yerine tek tek
 * dokunmak gerekmez. Alanın kendi aria-describedby değeri varsa korunur.
 */
const kok = ref(null);
let ozgunBaglanti = null;
let invalidBizimMi = false;

const ipucuKimligi = () => `${props.id}-ipucu`;
const hataKimligi = () => `${props.id}-hata`;

function alaniBul() {
  if (!kok.value) return null;
  return [...kok.value.querySelectorAll("[id]")].find((oge) => oge.id === props.id) ?? null;
}

function baglan() {
  const alan = alaniBul();
  if (!alan) return;
  if (ozgunBaglanti === null) {
    ozgunBaglanti = (alan.getAttribute("aria-describedby") ?? "")
      .split(/\s+/)
      .filter((k) => k && k !== ipucuKimligi() && k !== hataKimligi());
  }
  const bizim = props.error ? [hataKimligi()] : props.hint ? [ipucuKimligi()] : [];
  const hepsi = [...ozgunBaglanti, ...bizim];
  if (hepsi.length) alan.setAttribute("aria-describedby", hepsi.join(" "));
  else alan.removeAttribute("aria-describedby");

  if (props.error) {
    if (!alan.hasAttribute("aria-invalid")) invalidBizimMi = true;
    if (invalidBizimMi) alan.setAttribute("aria-invalid", "true");
  } else if (invalidBizimMi) {
    alan.removeAttribute("aria-invalid");
    invalidBizimMi = false;
  }
}

onMounted(baglan);
watch(() => [props.error, props.hint, props.id], baglan, { flush: "post" });
</script>

<template>
  <div ref="kok">
    <label :for="id" class="field-label">
      {{ label }}
      <span v-if="required" class="text-red-600" aria-hidden="true">*</span>
    </label>
    <slot />
    <p v-if="hint && !error" :id="ipucuKimligi()" class="mt-1 text-xs text-ink-500">{{ hint }}</p>
    <p v-if="error" :id="hataKimligi()" class="field-error" role="alert">{{ error }}</p>
  </div>
</template>
