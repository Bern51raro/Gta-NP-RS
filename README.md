# GTA Nova Petrópolis

Jogo de mundo aberto no estilo GTA que roda no navegador, ambientado em Nova Petrópolis (RS).
Feito com Three.js, Rapier (física) e TypeScript.

Plano completo: [Plano do jogo GTA Nova Petrópolis](https://claude.ai/artifact/KVXPS2sFVUUpVFBTyzEBjF)

## Rodar no seu PC

Precisa do [Node.js](https://nodejs.org) 20 ou mais novo.

```bash
cd game
npm install
npm run dev
```

Abra o endereço que aparecer (normalmente http://localhost:5173).

**Controles:** clique na tela para controlar a câmera com o mouse · WASD andar ou dirigir · Shift correr · Espaço pular (a pé) ou freio de mão (no carro) · F entrar e sair do carro (perto de um carro do trânsito, F rouba o carro) · R desvirar o carro · Esc solta o mouse.

## Comandos

| Comando (dentro de `game/`) | O que faz |
| --- | --- |
| `npm run dev` | Abre o jogo com recarga automática |
| `npm test` | Roda os testes |
| `npm run build` | Gera a versão final em `game/dist` |
| `node tools/mapgen/generate.mjs` (na raiz) | Gera o mapa (`game/public/map/`) a partir de `data/osm/nova-petropolis.osm` e `data/dem/relevo.json` |
| `node tools/mapgen/fetch-dem.mjs` (na raiz) | Baixa de novo o relevo de satélite |
| `node tools/mapgen/fetch-osm.mjs` (na raiz) | Alternativa: baixa os dados do OSM pela Overpass API |

Antes de rodar os scripts do mapa pela primeira vez: `cd tools/mapgen && npm install`.

O jogo abre na cidade. Para o cenário de teste antigo, adicione `?teste` ao endereço.

## Estrutura

```
game/            o jogo (Vite + TypeScript)
  src/core/      laço do jogo, eventos, entrada
  src/render/    renderizador, céu, luz
  src/physics/   Rapier
  src/player/    personagem, animações e câmera
  src/vehicles/  carros: física, modelos e fichas técnicas
  src/world/     cenário, área do mapa, projeção geográfica
  src/ui/        HUD
tools/mapgen/    gerador do mapa a partir do OpenStreetMap
data/osm/        dados do OpenStreetMap
data/dem/        relevo recortado (Copernicus DEM)
docs/            decisões do projeto
```

## Situação

- [x] Fase 0: base do jogo, personagem andando, câmera em terceira pessoa, publicação automática
- [x] Fase 1: mapa da cidade com relevo real, ruas, calçadas, 3.600 prédios e árvores (falta streaming por blocos e marcos feitos à mão)
- [x] Personagem animado (andar, correr, parado)
- [x] Fase 2: carros com física, entrar e sair, câmera de carro (falta dano)
- [x] Fase 3: tráfego e pedestres (carros seguem as ruas, pedestres nas calçadas, atropelar, bater e roubar carros)
- [x] Fase 4: armas (soco, pistola, escopeta, fuzil), estrelas de procurado, polícia que persegue, atira e prende, assaltos a lojas e bancos com cofre (loja de armas, oficina e esconderijo ficam para depois)
- [ ] Fase 5: HUD completo, salvar, áudio e versão 1.0

Dados do mapa © colaboradores do OpenStreetMap, licença ODbL. Relevo: Copernicus DEM GLO-30 © ESA. Origem dos modelos 3D em [docs/creditos.md](docs/creditos.md).
