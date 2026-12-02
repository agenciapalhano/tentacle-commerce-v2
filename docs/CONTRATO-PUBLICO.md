# Contrato público do cliente (o que o navegador pode receber)

**Princípio:** o navegador é território não confiável. Toda decisão sensível é tomada de novo no servidor.

## Pode ir ao navegador
- Dados da sessão do usuário autorizado: estado (fatos, requisitos, restrições, decisões, pendências, critérios), tarefas (título, responsável, status, tentativa, dependências), erro **público** (código + mensagem curta + ID de ocorrência), evidências por **nome e hash**, aprovações.
- Descrição pública do profissional: `id`, `registry`, `version`, `status` (candidato/habilitado). Nada além disso.
- Conteúdo de um artefato **somente** por `GET /api/artifacts/:id` (autorizado) ou link temporário de 60 s.
- Manifesto de build (`/api/build`): identificador e SHA-256 dos 4 ativos públicos.

## Nunca vai ao navegador (fica no servidor)
Prompts mestres, missão e limites internos dos perfis, regras de seleção de ferramentas, grants de piloto, roteamento de modelo/provedor, regras de orquestração, decisões de autorização, tetos de consumo, `scenario`/dicas de simulação, segredos, stack traces, caminhos internos, detalhe de incidente (só `GET /api/diagnostics/:id`, papel owner).

## Como é verificado
`test/sec-server.test.js` [SEC-01][SEC-02]: varre HTML/JS/CSS e **todas** as respostas da API com sentinelas sintéticas e os textos privados dos perfis; garante que o diretório público tem só `index.html`, `app.js`, `draft.js`, `style.css`, sem source maps, e que `/.env`, `/src/*`, `/config/*`, `/.git/*` retornam 404.
