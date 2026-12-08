# Candidato de pacote integral privado. Não instala, não ativa, não publica por si só.
# Fixar digest aprovado da imagem antes de homologar a versão de produção.
ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE} AS base
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
FROM base AS build
WORKDIR /app
COPY package.json package-lock.json .gitignore .env.example README.md VERSAO-V13.1.md MANIFEST.sha256 ./
COPY src ./src
COPY scripts ./scripts
COPY fixtures ./fixtures
COPY config ./config
COPY catalog ./catalog
COPY backlog ./backlog
COPY test ./test
COPY admin-nimbus ./admin-nimbus
COPY deploy ./deploy
COPY docs ./docs
COPY design-system ./design-system
COPY extension ./extension
RUN node deploy/commerce-nimbus/verify-full.mjs
# Falha fechada: exige lockfile previamente resolvido e revisado, sem depender de ranges transitivos.
RUN test -s admin-nimbus/package-lock.json
RUN git init -q && git add -A && git add -f .env.example && git -c user.name=Commerce-QA -c user.email=qa@local.invalid commit -qm 'snapshot sintético de build; não é histórico original'
# Exclui 5 arquivos do centro de desenvolvimento que exigem unshare/ffmpeg/pdftotext (ausentes na imagem base); nao sao da loja.
RUN --network=none sh -c "node --disable-warning=ExperimentalWarning --test $(ls test/*.test.js | grep -vE 'bloco2a|bloco4-journey|bloco4\.test|design\.test|workspace\.test' | tr '\\n' ' ')"
RUN cd admin-nimbus && npm ci --ignore-scripts --no-audit --no-fund
RUN --network=none cd admin-nimbus && npm test && npm run build
RUN node deploy/commerce-nimbus/verify-full.mjs --compiled
RUN --network=none COMMERCE_REQUIRE_NIMBUS_BUILD=1 node --disable-warning=ExperimentalWarning --test test/nimbus-homologation.test.js

FROM base AS runtime
WORKDIR /app
RUN mkdir -p /data && chown node:node /data
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/src ./src
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/fixtures ./fixtures
COPY --from=build /app/config ./config
COPY --from=build /app/catalog ./catalog
COPY --from=build /app/backlog ./backlog
# Incluir fontes e lock do frontend para rastreabilidade; dependências de build não entram no runtime.
COPY --from=build /app/admin-nimbus/package.json /app/admin-nimbus/package-lock.json ./admin-nimbus/
COPY --from=build /app/deploy/commerce-nimbus/source-manifest.json ./deploy/commerce-nimbus/
USER node
ENV TDC_PILOT_HOME=/data TDC_ENV=sandbox TDC_BIND=0.0.0.0 TDC_COLLECTOR=0 COMMERCE_NIMBUS_PREVIEW=0
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD node -e "fetch('http://127.0.0.1:8787/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","--disable-warning=ExperimentalWarning","src/cli.js","serve","--no-inline-worker","--port","8787"]
