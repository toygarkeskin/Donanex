# ---- Vue uygulamasını derle ----
FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_API_BASE=/api
ENV VITE_API_BASE=$VITE_API_BASE
# SEO: kanonik adres kökü ve (isteğe bağlı) gizlilik dostu ölçüm. Boşsa ölçüm hiç yüklenmez.
ARG VITE_SITE_URL=
ARG VITE_ANALITIK_ALAN=
ARG VITE_ANALITIK_BETIK=
ENV VITE_SITE_URL=$VITE_SITE_URL VITE_ANALITIK_ALAN=$VITE_ANALITIK_ALAN VITE_ANALITIK_BETIK=$VITE_ANALITIK_BETIK
RUN npm run build

# ---- Root olmayan nginx ----
FROM nginxinc/nginx-unprivileged:1.31-alpine
# Taban imaj yenilenene kadar çıkan sistem güncellemeleri alınır; sonra yine root olmayan kullanıcı.
USER root
RUN apk upgrade --no-cache
USER 101
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
