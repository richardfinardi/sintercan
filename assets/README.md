# Identidade visual Sintercan

Referência: RS atual (`rs/index.html`).

- `assets/sintercan.css`: tokens de cor, tipografia, cabeçalhos, botões, abas, painéis e adaptações específicas de cada módulo.
- `assets/sintercan-ui.js`: sincroniza a preferência de tema entre abas do navegador, mantendo os controles originais.
- `data-sc-ui`: identifica o módulo no elemento html. Para novos módulos, usar os tokens e manter as cores semânticas de status.
- As regras de autenticação, APIs, filtros, cálculos e scripts existentes permanecem intactas. O portal externo de clientes conserva o modo escuro original. Os relatórios externos incorporados e a página pública gerada pela API não fazem parte desta camada estática.
- RS permanece a referência e mantém sua responsividade e estrutura. O service worker inclui os novos arquivos no cache.
- Ao alterar a folha compartilhada, atualizar o parâmetro de versão nos links e no service worker.
