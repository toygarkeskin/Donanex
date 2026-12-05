# Otomatik yedek servisi (docker-compose.yml → "yedek").
# pg_dump sunucuyla aynı ana sürümde (postgres:16) olmalı.
FROM node:26-alpine3.22
RUN apk add --no-cache postgresql16-client tar
WORKDIR /app
COPY yedek-sifre.js yedek-servisi.js ./
USER node
CMD ["node", "yedek-servisi.js"]
