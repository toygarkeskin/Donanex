/*
 * Kaydırınca belirme animasyonu: `v-reveal` yönergesi.
 *
 * Kütüphane yok, kaydırma dinleyicisi yok. Tek bir IntersectionObserver tüm
 * öğeleri izler; öğe ekrana girince `rv-in` sınıfı eklenir ve izleme biter
 * (animasyon bir kez oynar, sürekli çalışan bir şey kalmaz). Hareket yalnızca
 * transform ve opacity ile yapılır (stil/çizim maliyeti yok).
 *
 * Güvenli geri dönüş: gizleme sınıfı (`rv`) yalnızca BURADA, JS çalışırken
 * eklenir. IntersectionObserver yoksa (eski tarayıcı, test ortamı) ya da
 * kullanıcı "hareketi azalt" demişse öğe hiç gizlenmez.
 *
 * Kullanım:  v-reveal            → yukarıdan yumuşak belirme
 *            v-reveal="3"        → 3. sıradaki öğe (kademeli: 60 ms x sıra, en çok 8)
 */
let gozlemci = null;

const hareketAzalt = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function gozlemciAl() {
  if (gozlemci) return gozlemci;
  gozlemci = new IntersectionObserver(
    (kayitlar) => {
      for (const kayit of kayitlar) {
        if (!kayit.isIntersecting) continue;
        const el = kayit.target;
        // Apple gibi YALNIZCA aşağı inerken oynar: öğe ekranın üstünden
        // (yukarı kaydırırken) giriyorsa animasyonsuz, olduğu gibi gösterilir.
        if (kayit.boundingClientRect && kayit.boundingClientRect.top < 0) {
          el.classList.add("rv-in", "rv-aninda");
          el.style.transitionDelay = "";
        } else {
          el.classList.add("rv-in");
        }
        gozlemci.unobserve(el);
        // Animasyon bitince geçici sınıfları sök: öğenin kendi hover geçişleri
        // (kart yükselmesi gibi) bu uzun geçişin altında ezilmesin.
        setTimeout(() => {
          el.classList.remove("rv", "rv-in", "rv-aninda");
          el.style.transitionDelay = "";
        }, 1000 + (parseInt(el.style.transitionDelay, 10) || 0));
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
  );
  return gozlemci;
}

export const vReveal = {
  mounted(el, binding) {
    if (typeof IntersectionObserver === "undefined" || hareketAzalt()) return;
    if (el.classList.contains("rv")) return; // bileşenin kökünde çift yönerge
    const sira = Math.min(8, Math.max(0, Number(binding.value) || 0));
    el.classList.add("rv");
    if (sira) el.style.transitionDelay = `${sira * 60}ms`;
    gozlemciAl().observe(el);
  },
  unmounted(el) {
    gozlemci?.unobserve(el);
  }
};
