# CineOscar

Sorteador de filmes com três listas:

- **Oscar Best Pictures** (`index.html`): os 97 vencedores de Melhor Filme (1927–2024).
- **NYT 100 Best** (`nyt.html`): os 100 melhores filmes do século XXI segundo o NYT.
- **Globo de Ouro 2027** (`globo.html`): os 14 indicados a Melhor Filme — Drama, Comédia ou Musical e Filme Estrangeiro no 84º Globo de Ouro.

Site publicado em: https://rubensgcg-ops.github.io/cineoscar/

## Funcionalidades

- Sorteio aleatório com filtros por década/categoria e gênero.
- Aba de assistidos com barra de progresso e opção de devolver o filme ao pool.
- Catálogo com busca por título, título original ou diretor e filtro por década.
- Links para IMDb, trailer no YouTube e abrir no app Stremio (deep link `stremio://`).
- Títulos originais em destaque, com a tradução em português logo abaixo.
- Sinopse exibida ao passar o mouse sobre o pôster.
- Progresso salvo no `localStorage` e sincronização opcional com o GitHub.
- Fallback visual quando um pôster não está disponível.

## Estrutura

```
index.html                 # página do Oscar
nyt.html                   # página do NYT
globo.html                 # página do Globo de Ouro 2027
assets/
  styles.css               # estilos compartilhados (temas Oscar, NYT e Globo)
  app.js                   # lógica compartilhada (sorteio, filtros, sync)
data/
  oscar.js                 # lista dos 97 filmes do Oscar
  nyt.js                   # lista dos 100 filmes do NYT
  globo.js                 # lista dos 14 indicados ao Globo de Ouro 2027
posters/                   # pôsteres do Oscar (1.jpg ... 97.jpg)
posters_nyt/               # pôsteres do NYT (1.jpg ... 100.jpg)
posters_globo/             # pôsteres do Globo de Ouro (1.jpg ... 14.jpg)
meus_assistidos.json       # progresso do Oscar sincronizado
.github/workflows/         # download automático dos pôsteres
```

Os dados ficam em arquivos `.js` (e não em `.json`) para que o site continue
funcionando ao abrir o HTML diretamente pelo sistema de arquivos, sem servidor.

## Rodar localmente

Basta abrir `index.html` no navegador. Se preferir um servidor local:

```bash
npx serve .
```

## Sincronização com o GitHub

Na aba **⚙ GitHub Sync**, informe usuário, repositório e um Personal Access
Token. As credenciais são compartilhadas entre as três páginas e ficam apenas
no `localStorage` do navegador.

- Oscar: salva em `meus_assistidos.json`.
- NYT: salva em `meus_assistidos_nyt.json`.
- Globo de Ouro: salva em `meus_assistidos_globo.json`.

Recomenda-se um token *fine-grained* com permissão **Contents: Read and write**
apenas neste repositório. O progresso é enviado automaticamente após marcar ou
desmarcar um filme (com um pequeno debounce) e também pode ser enviado/baixado
manualmente. Em um dispositivo novo, use **Baixar do GitHub** antes de marcar
filmes, para não sobrescrever o progresso que já está no repositório.

O formato salvo é:

```json
{
  "watchedIds": [92, 45],
  "updated": "2026-12-07T00:00:00.000Z"
}
```

O app também lê o formato antigo (`["parasite-2020"]` ou uma lista de ids) e
converte slugs para ids automaticamente.

## Pôsteres

Os workflows em `.github/workflows/` baixam os pôsteres da Wikipédia e do
Golden Globes e fazem commit. O workflow do Oscar valida o conteúdo real do
arquivo (JPEG, PNG, GIF ou WEBP) antes de considerar o pôster baixado.
