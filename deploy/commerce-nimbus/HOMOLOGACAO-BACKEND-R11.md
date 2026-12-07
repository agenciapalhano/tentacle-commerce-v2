# R11 — backend prioritário

Base 1637848e65b7b20f49a905772928e1d0634a7f6a. Alterações exclusivamente de backend e testes. O package.json raiz não tem dependências npm externas; a compilação Nimbus é independente.

Corrigidos: validação de estrutura e valores da migração, caminhos de redirecionamento, ciclos no conjunto explícito, duplicidade de SKUs de variantes, preservação da hierarquia de categorias existentes, rollback bloqueado para produtos ativos ou com pedidos/reservas; proteção de reservas em ajuste legado, movimentos e transferências. Não substitui validação integral de dados reais, rollback completo de entidades em uso, nem homologação de gateways externos. Testes unitários do contrato de migração executados com Node v22.16.0: 5/5 aprovados, zero falhas. Hashes conferidos antes da execução: migration-contract.js ab11ba83c3c40e4bc24999cb5a8fc08afc033f19; migration-contract.test.js 702cbb8c89daa9b55d3e1efbf2b6d979ff7b6e83. Não foram executados os ensaios HTTP integrados das rotas alteradas ou suíte integral. Nenhuma instalação, publicação, cobrança ou mudança de DNS. Não liberar produção sem validação.

Manifesto remoto: 522 arquivos, sem divergências ou extras nas raízes inventariadas. Não equivale a teste de funcionamento.
