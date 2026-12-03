# Sandbox, Testing e Staging — ambientes independentes (TDC-CAP-07-05, 07-07, 07-06)

Cada ambiente tem painel, página, permissões, perfil de recursos, variáveis, janela, banco e distribuição próprios (`src/envs4.js`, `src/envwin.js`; rec `envprofile` versionado).

| Aspecto | Sandbox | Testing | Staging |
|---|---|---|---|
| Finalidade | desenvolvimento isolado | verificação antes do Staging | ensaio final com dados próprios |
| Memória / CPU acumulada / apps | 96 MB / 900 s / 5 | 128 MB / 1800 s / 5 | 128 MB / 7200 s / 3 |
| Quem inicia | owner, approver (configurável) | idem | idem (promoção exige MFA e respeita janela) |
| Banco | SQLite próprio por ambiente (`TDC_DB`) | idem | idem |
| URL | `<amb>--<projeto>.<base>` pelo proxy de ambientes | idem | idem |

**Provas (B4-02/B4-03)**: perfil salvo em um ambiente não afeta os outros; variáveis com segredo são recusadas; apps leem apenas o próprio banco/dados; o proxy remove cookies e aplica CSP sandbox; independência listada por verificação (`/api/b4/envs/independence`) e sonda de isolamento (`/envs/:env/probe`).
**Limites honestos**: sem DNS curinga/TLS público (decisão do proprietário); egress de rede por app é do container, não por app; CPU por tempo acumulado.
