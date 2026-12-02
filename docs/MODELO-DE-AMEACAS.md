# Modelo de ameaças do piloto (defensivo)

| Ameaça | Contenção implementada | Evidência |
|---|---|---|
| Conta autorizada comprometida | Papéis/escopo lidos do banco a cada requisição; negação por organização/projeto; 404 sem enumeração; limite de login; revogação imediata | SEC-03/04/10/11/25 |
| Credencial administrativa roubada | MFA (TOTP) recente para administração e promoção de ambiente; auditoria + alertas | SEC-08/09/24 |
| Agente com instrução maliciosa em anexo | Anexo = dado; ferramentas só por allowlist com argumentos validados; grant por org+projeto; agente nunca aprova | SEC-06/07 |
| Job fora de controle | Cancelamento/suspensão com abort da chamada em andamento; limite de tentativas, tokens, concorrência | SEC-12/13/20 |
| Dependência comprometida | Zero dependências; lockfile; sem scripts de instalação; sem recursos externos no HTML | SEC-17 |
| Falha de infraestrutura | Backup verificável; restauração isolada; jobs retidos até reconciliação; revogações reaplicadas | SEC-22/23 |
| Vazamento por erro/log | Mensagem pública curta + ID; detalhe em log restrito; logs operacionais sem conteúdo | SEC-16 |

**Fora de escopo/limitações declaradas:** malware no dispositivo do usuário; janela residual de uma chamada já enviada a um provedor externo; revogar **usuário** não interrompe jobs em andamento (use suspensão/cancelamento); o confinamento de testes do Node 22 não bloqueia rede (a revisão estática rejeita módulos de rede/processo).
