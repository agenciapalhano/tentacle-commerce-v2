# Tentacle Full Commerce — Desenvolvimento visual V02

Painel novo em **`/painel`** (SPA por hash, `src/web/v2/`). Backend preservado (nenhuma rota/contrato alterado desde 141ea4f); o `/loja` anterior permanece intacto. Único ajuste de servidor: servir `/painel` e `/v2/<arquivo>` (lista simples, sem diretórios).

## Referência e identidade
- Composição, navegação e experiência operacional seguem o Caderno de Navegação (Nuvorafy como referência de **estrutura**, sem copiar marca, ativos ou código): menu vertical recolhível agrupado, topbar (logo, seletor de loja, meta de configuração, ajuda, pré-visualização, claro/escuro, notificações, perfil), página = título + descrição + ação primária + abas + dados + estado vazio explicativo (guia de 3 passos).
- Identidade **provisória** (logo Tentacle + Rubi #A80017 / Vermelho #E10600 / Grafite #0B0B0D); nada é definitivo sem aprovação do proprietário. Propostas antigas de painéis e o HTML reconstruído reprovado não foram usados.
- Commerce Studio não foi misturado; Kraken mantém sua implementação (widget inferior direito + atalho de ajuda no topo, abas Início/Mensagens/Notícias/Ajuda, propostas com confirmação, "indisponível" quando não há IA).

## Cobertura (140 abas do lojista + 33 do Master, todas renderizadas em Chromium)
Dashboard · Produtos (todos/ativos/rascunho/arquivados, categorias, coleções, estoque, fornecedores, importar/exportar/edição em massa; editar, SEO, mídia) · Vendas e clientes (pedidos + detalhe/estado/rastreio/nota, abandonados, rastreio em massa, trocas/devoluções, clientes + perfil/mensagens, duplicados) · Loja virtual (temas, biblioteca, coleções, páginas, menus, preferências, avaliações, Live View, vídeos/stories, widgets, domínios) · Checkouts (biblioteca, pagamento, parcelamento, order bump/upsell, links) · Marketing (cupons, promoções, brindes, jornadas, modelos, fila, indique e ganhe, push, pixels, publicidade, relatórios, atribuição) · Pagamentos · Fretes e logística · Centrais próprias: Estoque/WMS, Digitais, Serviços, Assinaturas, Cursos, Fiscal, B2B, Internacional, PDV, Marketplace, Drop, Analytics · Sistema (App Store, funcionários, planos e taxas, webhooks/API, e-mails, segurança, suporte, conta) · Configuração inicial (checklist) · Master ADM-01..17 (visão, organizações/lojas, usuários, planos, financeiro da operadora, temas/checkout, integrações/apps, países, suporte, IA/infra, auditoria/privacidade).
- Estados: lista, criar, detalhe (modal), filtros/busca/paginação, vazio, carregando, erro com "tentar novamente", bloqueado por permissão/plano (403) e efeito externo bloqueado (423); MFA reexecuta a ação.
- Desktop, tablet e mobile (menu em gaveta).

## Limites declarados
- Telas por evidência de contrato: abas sem formulário próprio ainda abrem detalhe em modal genérico (visual a refinar após aprovação); editores visuais (seções do tema, checkout visual) continuam nos motores existentes (`/loja`, editor) e são apenas referenciados.
- Nada simulado é apresentado como real; envio de mensagens, gateways, fiscal e repasses permanecem bloqueados (EXTERNAL_BLOCKED). Homologado = 0. Q50 NO-GO. Sem publicação, implantação ou despesa.
- Verificação: `NODE_PATH=$(npm root -g) node scripts/browser-v2-check.mjs` (17/17); capturas em `docs/commerce-v01/evidencias/visual-v02/`.
