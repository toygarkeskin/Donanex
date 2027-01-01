<script setup>
import { onMounted, reactive, ref, watch } from "vue";
import { api, query } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import StatCard from "../../components/StatCard.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import EmptyState from "../../components/EmptyState.vue";
import PaginationBar from "../../components/PaginationBar.vue";
import ConfirmDialog from "../../components/ConfirmDialog.vue";
import AlertBox from "../../components/AlertBox.vue";

/*
 * Yönetici güvenlik panosu.
 *
 * Üstte sistem geneli sayılar; ortada son 24 saatte en çok başarısız deneme
 * alan hesaplar ve en çok deneme yapan IP'ler; altta aranabilir olay listesi.
 * Hesap satırından o hesabın bütün oturumları kapatılabiliyor (askıya almak
 * Kullanıcılar sayfasında). Hesaba ya da IP'ye tıklamak listeyi ona süzer.
 */
const toast = useToastStore();

const OLAY = {
  "user.signin_failed": "Hatalı parola",
  "user.signin_blocked": "Askıdaki hesaba giriş denemesi",
  "user.signin_throttled": "Çok fazla deneme: giriş bekletildi",
  "user.login_code_locked": "Giriş kodu kilitlendi",
  "user.passkey_failed": "Başarısız passkey denemesi",
  "user.signed_in": "Giriş yapıldı",
  "user.password_changed": "Parola değiştirildi",
  "user.password_reset": "Parola sıfırlandı",
  "user.passkey_added": "Passkey eklendi",
  "user.passkey_removed": "Passkey silindi",
  "user.session_revoked": "Oturum kapatıldı",
  "user.other_sessions_revoked": "Diğer oturumlar kapatıldı",
  "user.sessions_revoked_by_admin": "Yönetici oturumları kapattı",
  "user.recovery_code_used": "Kurtarma koduyla giriş",
  "user.recovery_codes_generated": "Kurtarma kodları yenilendi",
  "user.totp_enabled": "Doğrulama uygulaması açıldı",
  "user.totp_disabled": "Doğrulama uygulaması kapatıldı",
  "user.data_exported": "Kişisel veriler indirildi",
  "user.device_pairing_approved": "QR ile giriş onaylandı",
  "user.device_pairing_denied": "QR giriş isteği reddedildi",
  "user.suspended": "Hesap askıya alındı",
  "user.active": "Hesap etkinleştirildi",
  "role.assigned": "Rol atandı",
  "role.revoked": "Rol kaldırıldı"
};
const UYARI = new Set(["user.signin_failed", "user.signin_blocked", "user.signin_throttled", "user.login_code_locked", "user.passkey_failed"]);

const pano = ref(null);
const panoHata = ref("");
const olaylar = ref({ items: [], total: 0, page: 1, pages: 1 });
const yukleniyor = ref(true);
const filtre = reactive({ q: "", action: "", failures: "", userId: "", ip: "", page: 1 });
const kapatilacak = ref(null);
const isleniyor = ref(false);

async function panoYukle() {
  try {
    pano.value = await api.get("/admin/security");
    panoHata.value = "";
  } catch (e) {
    panoHata.value = e.message;
  }
}

async function olaylariYukle() {
  yukleniyor.value = true;
  try {
    olaylar.value = await api.get(`/admin/security/events${query(filtre)}`);
  } catch (e) {
    toast.error(e.message);
  } finally {
    yukleniyor.value = false;
  }
}

function suz(alan, deger) {
  Object.assign(filtre, { q: "", action: "", failures: "", userId: "", ip: "", page: 1 }, { [alan]: deger });
  document.getElementById("olaylar")?.scrollIntoView({ behavior: "smooth" });
}

async function oturumlariKapat() {
  isleniyor.value = true;
  try {
    const r = await api.post(`/admin/users/${kapatilacak.value.id}/sessions/revoke`, {});
    toast.success(r.message);
    kapatilacak.value = null;
    await Promise.all([panoYukle(), olaylariYukle()]);
  } catch (e) {
    toast.error(e.message);
  } finally {
    isleniyor.value = false;
  }
}

/** Tarayıcı bilgisinden kısa cihaz adı (yalnızca gösterim). */
function cihaz(ua) {
  const s = ua || "";
  const sistem = /iPhone|iPad/.test(s) ? "iOS" : /Android/.test(s) ? "Android" : /Mac OS X/.test(s) ? "Mac" : /Windows/.test(s) ? "Windows" : /Linux/.test(s) ? "Linux" : "";
  const tarayici = /Edg\//.test(s) ? "Edge" : /Chrome\//.test(s) ? "Chrome" : /Firefox\//.test(s) ? "Firefox" : /Safari\//.test(s) ? "Safari" : "";
  return [sistem, tarayici].filter(Boolean).join(" · ") || (s ? s.slice(0, 40) : "—");
}

let gecikme;
watch(
  () => filtre.q,
  () => {
    clearTimeout(gecikme);
    gecikme = setTimeout(() => {
      filtre.page = 1;
      olaylariYukle();
    }, 350);
  }
);
watch(
  () => [filtre.action, filtre.failures, filtre.userId, filtre.ip],
  () => {
    filtre.page = 1;
    olaylariYukle();
  }
);
watch(() => filtre.page, olaylariYukle);
onMounted(() => Promise.all([panoYukle(), olaylariYukle()]));
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="Güvenlik" description="Başarısız girişler, hedef alınan hesaplar ve güvenlik olayları." />

    <AlertBox v-if="panoHata" tone="error">{{ panoHata }}</AlertBox>
    <LoadingBlock v-else-if="!pano" :rows="3" />

    <template v-else>
      <div class="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Hatalı parola (24 saat)"
          :value="pano.failedSignIns24h"
          :tone="pano.failedSignIns24h > 20 ? 'bad' : pano.failedSignIns24h ? 'warn' : 'good'"
          icon="kalkan"
          :hint="`7 günde ${pano.failedSignIns7d}`"
        />
        <StatCard
          label="Kilitlenen kod / passkey hatası"
          :value="`${pano.lockedCodes7d} / ${pano.passkeyFailures7d}`"
          :tone="pano.lockedCodes7d + pano.passkeyFailures7d ? 'warn' : 'neutral'"
          hint="son 7 gün"
        />
        <StatCard label="Giriş (24 saat)" :value="pano.signIns24h" :hint="`${pano.activeSessions} açık oturum`" />
        <StatCard
          label="Askıdaki hesap"
          :value="pano.suspendedUsers"
          :tone="pano.suspendedUsers ? 'warn' : 'neutral'"
          :hint="`${pano.blockedSignIns7d} engellenen deneme (7 gün)`"
        />
      </div>

      <p class="text-sm text-ink-500">
        {{ pano.totalUsers }} kullanıcıdan {{ pano.usersWithPasskey }} kişi passkey kullanıyor,
        {{ pano.unverifiedUsers }} kişinin e-postası doğrulanmamış.
      </p>

      <div class="grid gap-6 lg:grid-cols-2">
        <section class="card p-5" aria-labelledby="hedef-baslik">
          <h2 id="hedef-baslik" class="text-base font-semibold text-ink-900">Hedef alınan hesaplar</h2>
          <p class="mt-1 text-sm text-ink-500">Son 24 saatte başarısız giriş denemesi alan hesaplar.</p>
          <p v-if="!pano.targetedAccounts.length" class="mt-4 text-sm text-ink-500">Yok.</p>
          <ul v-else class="mt-4 divide-y divide-ink-100 rounded-lg border border-ink-200">
            <li v-for="a in pano.targetedAccounts" :key="a.id" class="flex flex-wrap items-center gap-3 p-3">
              <button type="button" class="min-w-48 flex-1 text-left" @click="suz('userId', a.id)">
                <span class="block truncate font-medium text-ink-900 hover:underline">{{ a.email }}</span>
                <span class="block text-xs text-ink-500">
                  {{ a.failures }} deneme · son {{ formatDate(a.lastAt) }}
                  <template v-if="a.status === 'suspended'"> · askıda</template>
                </span>
              </button>
              <button type="button" class="btn-secondary text-sm" @click="kapatilacak = a">Oturumlarını kapat</button>
            </li>
          </ul>
        </section>

        <section class="card p-5" aria-labelledby="ip-baslik">
          <h2 id="ip-baslik" class="text-base font-semibold text-ink-900">Deneme yapan IP'ler</h2>
          <p class="mt-1 text-sm text-ink-500">Son 24 saat. Çok hesabı deneyen IP parola denemesi saldırısı olabilir.</p>
          <p v-if="!pano.sourceIps.length" class="mt-4 text-sm text-ink-500">Yok.</p>
          <ul v-else class="mt-4 divide-y divide-ink-100 rounded-lg border border-ink-200">
            <li v-for="ip in pano.sourceIps" :key="ip.ip">
              <button type="button" class="flex w-full flex-wrap items-center gap-2 p-3 text-left hover:bg-ink-50" @click="suz('ip', ip.ip)">
                <span class="font-mono text-sm font-medium text-ink-900">{{ ip.ip }}</span>
                <span
                  v-if="ip.accounts > 3"
                  class="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700"
                >
                  {{ ip.accounts }} hesap
                </span>
                <span class="ml-auto text-xs text-ink-500">{{ ip.failures }} deneme · {{ formatDate(ip.lastAt) }}</span>
              </button>
            </li>
          </ul>
        </section>
      </div>
    </template>

    <section id="olaylar" class="scroll-mt-24 space-y-4" aria-labelledby="olay-baslik">
      <h2 id="olay-baslik" class="text-base font-semibold text-ink-900">Güvenlik olayları</h2>
      <div class="flex flex-wrap gap-3">
        <input v-model="filtre.q" type="search" class="field max-w-xs" placeholder="E-posta, ad ya da IP…" aria-label="Ara" />
        <select v-model="filtre.action" class="field w-auto" aria-label="Olay türü">
          <option value="">Bütün olaylar</option>
          <option v-for="(ad, anahtar) in OLAY" :key="anahtar" :value="anahtar">{{ ad }}</option>
        </select>
        <label class="flex items-center gap-2 text-sm text-ink-700">
          <input v-model="filtre.failures" type="checkbox" true-value="1" false-value="" class="size-4 accent-brand-600" />
          Yalnızca başarısız
        </label>
        <button
          v-if="filtre.userId || filtre.ip"
          type="button"
          class="btn-ghost text-sm"
          @click="Object.assign(filtre, { userId: '', ip: '' })"
        >
          {{ filtre.ip ? `IP: ${filtre.ip}` : "Seçili hesap" }} ✕
        </button>
      </div>

      <LoadingBlock v-if="yukleniyor" :rows="4" />
      <EmptyState v-else-if="!olaylar.items.length" title="Olay bulunamadı" icon="kalkan" />
      <template v-else>
        <ul class="card divide-y divide-ink-100">
          <li v-for="e in olaylar.items" :key="e.id" class="flex gap-3 p-3 text-sm">
            <span
              class="mt-1.5 size-2 shrink-0 rounded-full"
              :class="UYARI.has(e.action) ? 'bg-amber-500' : 'bg-brand-500'"
              aria-hidden="true"
            />
            <div class="min-w-0 flex-1">
              <p class="text-ink-900">
                <span class="font-medium">{{ OLAY[e.action] || e.action }}</span>
                <template v-if="e.email"> · {{ e.email }}</template>
                <template v-else-if="e.metadata?.email"> · {{ e.metadata.email }} (kayıtsız)</template>
                <span v-if="e.byOther" class="text-ink-500"> · yönetici işlemi</span>
              </p>
              <p class="text-xs text-ink-500">
                {{ formatDate(e.createdAt) }} ·
                <button v-if="e.ip" type="button" class="font-mono hover:underline" @click="suz('ip', e.ip)">{{ e.ip }}</button>
                <template v-else>IP yok</template>
                · {{ cihaz(e.userAgent) }}
              </p>
            </div>
          </li>
        </ul>
        <PaginationBar
          :page="olaylar.page"
          :pages="olaylar.pages"
          :total="olaylar.total"
          unit="olay"
          @change="(next) => (filtre.page = next)"
        />
      </template>
    </section>

    <ConfirmDialog
      :open="Boolean(kapatilacak)"
      :busy="isleniyor"
      title="Bütün oturumlar kapatılsın mı?"
      :message="
        kapatilacak
          ? `${kapatilacak.email} her cihazda hemen çıkış yapmış olacak, hatırlanan cihazları da unutulacak. Hesap askıya alınmaz; parola ve e-posta koduyla yeniden girebilir.`
          : ''
      "
      confirm-label="Oturumları kapat"
      @confirm="oturumlariKapat"
      @cancel="kapatilacak = null"
    />
  </div>
</template>
