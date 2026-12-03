# Cloud Terminal Engine (TDC-CAP-05-06)

Motor de sessões interativas persistentes sobre o terminal contido já existente (`src/terminal.js`: allowlist, redação de segredos, limites). Módulo `src/cloudterm.js`; tabelas `ct_sessions`, `ct_cmds`, `ct_chunks`.

**Operações efetivas (testadas em B4-01)**: abrir/listar/fechar sessão por projeto; fila serial de comandos por sessão; saída em pedaços com cursor (`output?after=`) para reconexão sem perda; cancelamento de comando por API; lista de processos do motor; estatísticas; reconciliação no reinício (comando em voo vira "interrompido"); expiração por ociosidade.
**Limites**: 5 sessões abertas por organização, 8 comandos na fila, 30 min de ociosidade, 30 s por comando, 128 kB de saída, memória 96 MB.
**Rotas**: `/api/b4/cterm/sessions`, `.../:id/commands`, `.../:id/output`, `.../commands/:cmd/cancel`, `.../:id/close`, `/api/b4/cterm/processes`, `/api/b4/cterm/stats`.
**Segurança**: comandos fora da allowlist retornam 422 (COMMAND_NOT_ALLOWED); fila cheia 429; isolamento por organização; segredos redigidos na saída.
**Limites honestos**: não é um PTY interativo; CPU limitada por tempo acumulado (`prlimit`), não por cgroup; sem container dedicado por sessão.
