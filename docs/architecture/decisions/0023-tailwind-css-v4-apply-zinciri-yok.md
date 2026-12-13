# ADR-0023: Tailwind CSS v4, `@apply` zinciri yok

v4'te `@apply` başka bir **component** sınıfını (ör. `.btn`) uygulayamaz; yalnızca utility'leri
uygular. Bu yüzden buton türevleri ortak taban seçicisiyle birlikte tanımlanır.

Bu bir üslup tercihi değil, derleme hatasıdır: `Cannot apply unknown utility class 'btn'`.
