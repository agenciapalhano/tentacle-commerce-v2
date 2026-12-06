# Painel de produtos — adequação funcional R02

Branch privada de trabalho. Referência: central oficial Nuvemshop, cadastro e edição de produto. Não utiliza requisitos históricos.

## Implementação
- Descrição formatada segura (títulos, negrito, itálico, listas e prévia), sugestão de descrição por adaptador Kraken configurado, revisão humana.
- Editor local de fotos: remoção por cor/bordas, borracha e preenchimento de região por pixels vizinhos; original preservado. Não é segmentação semântica nem IA generativa.
- Preço promocional por variante, preço sob consulta, custo, margem, GTIN, MPN, faixa etária, gênero, peso/dimensões, tipo físico/digital, foto de variante.
- Atributos e combinações (3 propriedades, até 100 combinações), preservação de SKU existente, estoque por variante e local, controle ilimitado, reservas e pedidos.
- Coleções, categorias, relacionados, campos personalizados tipados, visibilidade, frete grátis, dados fiscais e regras vinculadas. Feed Google XML privado.
- Rotas privadas com permissões, isolamento e alterações de banco aditivas. Módulos de frontend registrados no servidor.

## Limites e validação
- A edição de algumas seções exige primeiro salvar o produto; não houve homologação visual no navegador.
- IA de descrição exige modelo autorizado/configurado; nenhum modelo ou serviço externo ativado. Google Shopping externo não conectado. Fotos locais e temas instalados precisam de verificação de renderização na vitrine. Destaques, lançamentos e promoções usam coleções.
- Sem emissão fiscal real, checkout real, deploy, merge ou alteração de dados da loja.
- Oito verificações isoladas executadas via funções de código: combinações 2x2; valores repetidos rejeitados; limite 100 combinações; descrição formatada e escapada; preenchimento local; preço efetivo promocional; compra sob consulta e oculto bloqueadas; frete grátis. Análise sintática aproximada dos arquivos alterados. Teste de integração adicionado ao repositório, não executado neste ambiente. Suite completa e regressão de checkout/estoque/fiscal ainda não homologadas.
