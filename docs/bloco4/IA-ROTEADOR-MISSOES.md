# IA: roteador, memória, delegação e missões (TDC-CAP-03-08, 02-09)

`src/providers/ollama.js` (cliente do protocolo Ollama), `src/airouter.js` (ordem e seleção), `src/missions.js` (missões), `src/ai.js` (`complete()` usa o roteador).
- **Custo zero**: só Ollama local (URL deve ser loopback/rede privada) e OpenRouter com modelo gratuito. Não existe provedor pago no roteador; failover só entre provedores de custo zero. Sem chave OpenRouter, Ollama/local seguem funcionando.
- **Missões**: objetivo, ferramentas MCP concedidas (somente leitura por padrão), limite de passos, delegação (sub-missão herda no máximo as ferramentas do pai, profundidade limitada), checkpoints por passo, aprovação humana para ferramentas que não são somente leitura, supervisão (pausar/cancelar), retomada após reinício (`reconcileMissions`).
- **Memória**: persistida por organização (`/api/b4/agent-memory`).
**Provado (B4-04/B4-05)** contra um servidor fiel ao protocolo Ollama. **Não provado**: Ollama real da VPS (sem modelo instalado aqui) e OpenRouter (sem chave). Rotas: `/api/b4/ai/router`, `/api/b4/missions*`. Tela: Roteador de IA e missões (03-08).
