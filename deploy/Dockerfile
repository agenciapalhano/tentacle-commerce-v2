# Imagem do TDC (piloto privado). Sem dependencias npm: so Node 22 + git. Executa como usuario sem privilegios.
FROM node:22.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
 && apt-get clean \
 && useradd --system --uid 10001 --create-home tdc && mkdir -p /data && chown tdc:tdc /data
WORKDIR /app
COPY package.json package-lock.json ./
COPY src ./src
COPY scripts ./scripts
COPY fixtures ./fixtures
COPY config ./config
ENV NODE_ENV=production TDC_PILOT_HOME=/data NODE_OPTIONS=--disable-warning=ExperimentalWarning
USER tdc
VOLUME ["/data"]
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD node -e "fetch('http://127.0.0.1:8787/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/cli.js", "serve", "--no-inline-worker", "--port", "8787"]
