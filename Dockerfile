FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund || npm install --no-audit --no-fund

COPY . .
RUN npm run build

ENV CLONE_LIVE_HOME=/data
ENV HOST=0.0.0.0
ENV PORT=8787
RUN mkdir -p /data && chown -R node:node /data /app

USER node
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:8787/api/health >/dev/null || exit 1

CMD ["node", "--import", "tsx", "server/index.ts"]
