# Base de runtime indicada no pacote original; build da imagem ainda não executado.
FROM node:22.23-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --create-home commerce && mkdir -p /data && chown commerce:commerce /data
WORKDIR /app
COPY package.json package-lock.json ./
COPY src ./src
COPY scripts ./scripts
COPY fixtures ./fixtures
COPY config ./config
COPY catalog ./catalog
COPY backlog ./backlog
USER commerce
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD node -e "fetch('http://127.0.0.1:8787/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","--disable-warning=ExperimentalWarning","src/cli.js","serve","--no-inline-worker","--port","8787"]
