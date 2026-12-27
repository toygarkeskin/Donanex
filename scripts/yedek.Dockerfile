# Otomatik yedek servisi (docker-compose.yml → "yedek").
# pg_dump sunucuyla aynı ana sürümde (postgres:16) olmalı.
FROM node:26-alpine3.22
# Sistem güncellemeleri alınır; npm çalışırken kullanılmadığı için açıklarıyla birlikte çıkarılır.
RUN apk upgrade --no-cache \
  && apk add --no-cache postgresql16-client tar \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
COPY yedek-sifre.js yedek-servisi.js ./
USER node
CMD ["node", "yedek-servisi.js"]
