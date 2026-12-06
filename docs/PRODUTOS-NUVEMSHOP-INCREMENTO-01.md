# Adequação do painel de produtos à Nuvemshop — incremento 01

Fonte exclusiva de referência funcional: documentação pública de ajuda da Nuvemshop (consulta 06/12/2026):
- https://atendimento.nuvemshop.com.br/pt_BR/adicionar-um-novo-produto/como-atualizar-um-produto-cadastrado-na-minha-loja-nuvemshop
- https://atendimento.nuvemshop.com.br/pt_BR/adicionar-um-novo-produto/como-cadastrar-um-produto
- https://atendimento.nuvemshop.com.br/pt_BR/organizar-produtos/como-cadastrar-variacoes-em-meus-produtos

Implementação nesta revisão: campos de marca, custo, margem sobre preço normal, código de barras, MPN, faixa etária, gênero, peso e dimensões; valores por variante existente; gravação conjunta com criação/edição, rollback em erro, isolamento pela loja. Peso em kg na UI, inteiro em gramas no motor existente. Dimensões inteiras em cm (limitação do motor atual). Cadastro de código de barras no catálogo não altera automaticamente a classificação fiscal. Nenhuma chamada externa.

Não implementado neste incremento: promoção efetiva no checkout, preço sob consulta, produto físico/digital, estoque infinito, editor de propriedades/combinatória, visibilidade em três estados, frete grátis, campos personalizados, ações e demais detalhes da listagem. Não simular controles que não tenham efeito real.

Validação: caso de teste adicionado; execução local/visual ainda pendente. Nenhuma publicação/ativação. Não se trata de reprodução integral.
