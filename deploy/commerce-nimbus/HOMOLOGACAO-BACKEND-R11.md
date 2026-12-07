# R11 — backend prioritário

Base 1637848e65b7b20f49a905772928e1d0634a7f6a. Alterações exclusivamente de backend e testes. O package.json raiz não tem dependências npm externas; a compilação Nimbus é independente.

Corrigidos: validação de estrutura e valores da migração, caminhos de redirecionamento, ciclos no conjunto explícito, duplicidade de SKUs de variantes, preservação da hierarquia de categorias existentes, rollback bloqueado para produtos ativos ou com pedidos/reservas; proteção de reservas em ajuste legado, movimentos e transferências. Não substitui validação integral de dados reais, rollback completo de entidades em uso, nem homologação de gateways externos. Testes de contrato adicionados; execução pendente neste registro inicial. Nenhuma instalação, publicação, cobrança ou mudança de DNS. Não liberar produção sem validação.
