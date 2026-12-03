# Inventários

## Funcionalidades
Ver `docs/MATRIZ-REQUISITOS.md` (57 linhas com arquivo, rota, tecnologia, teste, commit) e `docs/BACKLOG-TDC.md` (94 capacidades; 0 funcionais, 50 parciais, 44 ausentes).

## Integrações
`catalog/integrations.json`: 98 provedores em 13 categorias. Estados reais derivados (`src/integ2.js`): catalogado/configurado/testado/conectado/operacional/operacional_local/bloqueado/revogado/expirado. Nenhum está "conectado" a serviço real; testes usam fixture local (estado máximo: testado/operacional_local). 98 provedores catalogados ≠ 98 integrações.
