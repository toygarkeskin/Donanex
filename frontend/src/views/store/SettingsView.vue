<script setup>
import { onMounted, reactive, ref } from "vue";
import { api } from "../../lib/api";
import { useMagaza } from "../../lib/magaza";
import { STORE_STATUS } from "../../lib/format";
import { useAuthStore } from "../../stores/auth";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import FormField from "../../components/FormField.vue";
import StatusBadge from "../../components/StatusBadge.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import AlertBox from "../../components/AlertBox.vue";

const { id: storeId } = useMagaza();
const auth = useAuthStore();
const toast = useToastStore();

const store = ref(null);
const loading = ref(true);
const yuklemeHatasi = ref("");
const saving = ref(false);
const form = reactive({ name: "", description: "", contactEmail: "", phone: "" });

async function load() {
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    store.value = await api.get(`/stores/${storeId.value}`);
    Object.assign(form, {
      name: store.value.name,
      description: store.value.description,
      contactEmail: store.value.contactEmail,
      phone: store.value.phone
    });
  } catch (e) {
    yuklemeHatasi.value = e.message || "Mağaza ayarları yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

async function save() {
  saving.value = true;
  try {
    const result = await api.put(`/stores/${storeId.value}`, { ...form });
    toast.success(result.message);
    await auth.loadUser();
    await load();
  } catch (error) {
    toast.error(error.message);
  } finally {
    saving.value = false;
  }
}

// Ödeme hesabı (iyzico pazaryeri alt üye işyeri). Bilgiler yalnızca ödeme
// sağlayıcısına iletilir; Donanex IBAN'ın yalnızca son 4 hanesini tutar.
const PAYOUT_TYPES = [
  { value: "PERSONAL", label: "Şahıs (bireysel satıcı)" },
  { value: "PRIVATE_COMPANY", label: "Şahıs şirketi" },
  { value: "LIMITED_OR_JOINT_STOCK_COMPANY", label: "Limited / anonim şirket" }
];
const payout = reactive({
  subMerchantType: "PERSONAL",
  email: "",
  gsmNumber: "",
  address: "",
  iban: "",
  contactName: "",
  contactSurname: "",
  identityNumber: "",
  taxOffice: "",
  taxNumber: "",
  legalCompanyTitle: ""
});
const payoutSaving = ref(false);

async function registerPayout() {
  payoutSaving.value = true;
  try {
    const body = { ...payout };
    if (body.subMerchantType === "PERSONAL") {
      for (const k of ["taxOffice", "taxNumber", "legalCompanyTitle"]) delete body[k];
    } else {
      for (const k of ["contactName", "contactSurname"]) delete body[k];
      if (body.subMerchantType === "LIMITED_OR_JOINT_STOCK_COMPANY") delete body.identityNumber;
    }
    const result = await api.post(`/stores/${storeId.value}/payout-account`, body);
    toast.success(result.message);
    // Hassas alanlar ekranda tutulmaz.
    Object.assign(payout, { iban: "", identityNumber: "", taxNumber: "" });
    await load();
  } catch (error) {
    toast.error(error.message);
  } finally {
    payoutSaving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div>
    <PageHeader title="Mağaza ayarları" description="Müşterilerin gördüğü bilgiler." />

    <LoadingBlock v-if="loading" :rows="3" />

    <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />

    <template v-else-if="store">
      <div class="card mb-6 flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <p class="text-sm text-ink-500">Mağaza durumu</p>
          <StatusBadge :map="STORE_STATUS" :value="store.status" class="mt-1" />
        </div>
        <p class="text-sm text-ink-500">
          Adres: <code class="rounded bg-ink-100 px-2 py-0.5 text-xs">/magazalar/{{ store.slug }}</code>
        </p>
      </div>

      <AlertBox v-if="store.status === 'pending'" tone="warn" class="mb-6" title="Onay bekleniyor">
        Mağazanız yönetici onayından sonra vitrinde görünecek ve sipariş alabileceksiniz.
      </AlertBox>
      <AlertBox v-else-if="store.status === 'suspended'" tone="error" class="mb-6" title="Mağazanız askıya alınmış">
        Ürünleriniz vitrinde görünmüyor. Ayrıntı için destek ekibiyle iletişime geçin.
      </AlertBox>

      <div class="grid items-start gap-6 xl:grid-cols-2">
      <form class="card space-y-4 p-5" @submit.prevent="save">
        <FormField id="name" label="Mağaza adı" required>
          <input id="name" v-model="form.name" type="text" class="field" required maxlength="120" />
        </FormField>

        <FormField id="description" label="Açıklama" required>
          <textarea id="description" v-model="form.description" rows="4" class="field" required maxlength="2000" />
        </FormField>

        <div class="grid gap-4 sm:grid-cols-2">
          <FormField id="contactEmail" label="İletişim e-postası" required>
            <input id="contactEmail" v-model="form.contactEmail" type="email" class="field" required maxlength="254" />
          </FormField>
          <FormField id="phone" label="Telefon" required>
            <input id="phone" v-model="form.phone" type="tel" class="field" required maxlength="30" />
          </FormField>
        </div>

        <button type="submit" class="btn-primary" :disabled="saving">
          {{ saving ? "Kaydediliyor…" : "Değişiklikleri kaydet" }}
        </button>
      </form>

      <section class="card space-y-4 p-5" aria-labelledby="payout-title">
        <div>
          <h2 id="payout-title" class="text-lg font-semibold text-ink-900">Ödeme hesabı (iyzico)</h2>
          <p class="text-sm text-ink-500">
            Satışlarınızın komisyon düşülmüş payı bu hesaba aktarılır (teslimden 14 gün sonra, iade süresi dolunca).
          </p>
        </div>

        <AlertBox v-if="store.payoutAccountRegistered" tone="success" title="Ödeme hesabı kayıtlı">
          TR…{{ store.payoutIbanLast4 }} kayıtlı. Hesap değişikliği için destek ekibiyle iletişime geçin.
        </AlertBox>

        <form v-else class="space-y-4" @submit.prevent="registerPayout">
          <AlertBox tone="warn" title="Ödeme hesabı gerekli">
            Ödeme hesabı kaydedilmeden mağazanızın ürünleri kartla satın alınamaz. IBAN, kimlik ve vergi numarası
            yalnızca ödeme sağlayıcısına iletilir; Donanex'te saklanmaz.
          </AlertBox>

          <FormField id="subMerchantType" label="İşletme türü" required>
            <select id="subMerchantType" v-model="payout.subMerchantType" class="field" required>
              <option v-for="t in PAYOUT_TYPES" :key="t.value" :value="t.value">{{ t.label }}</option>
            </select>
          </FormField>

          <div v-if="payout.subMerchantType === 'PERSONAL'" class="grid gap-4 sm:grid-cols-2">
            <FormField id="contactName" label="Ad" required>
              <input id="contactName" v-model="payout.contactName" type="text" class="field" required maxlength="100" />
            </FormField>
            <FormField id="contactSurname" label="Soyad" required>
              <input id="contactSurname" v-model="payout.contactSurname" type="text" class="field" required maxlength="100" />
            </FormField>
          </div>
          <template v-else>
            <FormField id="legalCompanyTitle" label="Ticari unvan" required>
              <input id="legalCompanyTitle" v-model="payout.legalCompanyTitle" type="text" class="field" required maxlength="200" />
            </FormField>
            <div class="grid gap-4 sm:grid-cols-2">
              <FormField id="taxOffice" label="Vergi dairesi" required>
                <input id="taxOffice" v-model="payout.taxOffice" type="text" class="field" required maxlength="100" />
              </FormField>
              <FormField
                id="taxNumber"
                label="Vergi numarası"
                :required="payout.subMerchantType === 'LIMITED_OR_JOINT_STOCK_COMPANY'"
              >
                <input
                  id="taxNumber"
                  v-model="payout.taxNumber"
                  type="text"
                  inputmode="numeric"
                  class="field"
                  :required="payout.subMerchantType === 'LIMITED_OR_JOINT_STOCK_COMPANY'"
                  pattern="\d{10}"
                  maxlength="10"
                  autocomplete="off"
                />
              </FormField>
            </div>
          </template>

          <FormField
            v-if="payout.subMerchantType !== 'LIMITED_OR_JOINT_STOCK_COMPANY'"
            id="identityNumber"
            label="TC kimlik numarası"
            :required="payout.subMerchantType === 'PERSONAL'"
          >
            <input
              id="identityNumber"
              v-model="payout.identityNumber"
              type="text"
              inputmode="numeric"
              class="field"
              :required="payout.subMerchantType === 'PERSONAL'"
              pattern="\d{11}"
              maxlength="11"
              autocomplete="off"
            />
          </FormField>

          <FormField id="iban" label="IBAN" required>
            <input
              id="iban"
              v-model="payout.iban"
              type="text"
              class="field"
              required
              maxlength="34"
              placeholder="TR00 0000 0000 0000 0000 0000 00"
              autocomplete="off"
            />
          </FormField>

          <div class="grid gap-4 sm:grid-cols-2">
            <FormField id="payoutEmail" label="E-posta" required>
              <input id="payoutEmail" v-model="payout.email" type="email" class="field" required maxlength="254" />
            </FormField>
            <FormField id="gsmNumber" label="Cep telefonu" required>
              <input id="gsmNumber" v-model="payout.gsmNumber" type="tel" class="field" required maxlength="20" placeholder="05xx xxx xx xx" />
            </FormField>
          </div>

          <FormField id="payoutAddress" label="Adres" required>
            <textarea id="payoutAddress" v-model="payout.address" rows="2" class="field" required maxlength="300" />
          </FormField>

          <button type="submit" class="btn-primary" :disabled="payoutSaving">
            {{ payoutSaving ? "Kaydediliyor…" : "Ödeme hesabını kaydet" }}
          </button>
        </form>
      </section>
      </div>
    </template>
  </div>
</template>
