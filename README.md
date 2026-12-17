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

**Controles:** clique na tela para controlar a câmera com o mouse · WASD andar ou dirigir · Shift correr · Espaço pular (a pé) ou freio de mão (no carro) · F entrar e sair do carro, das lojas e dos bancos (perto de um carro do trânsito, F rouba o carro; no banco, segure F no cofre) · botão direito mirar · botão esquerdo atirar · R recarregar (a pé) ou desvirar o carro · 1–8, Q ou a roda do mouse trocam de arma · M abre o mapa (arraste para mover, roda para zoom, clique esquerdo marca o destino do GPS, clique direito apaga) · na loja de armas, F no balcão abre a lista (W/S escolhem, Enter compra, Esc sai) · Esc pausa.

O jogo salva sozinho no navegador a cada 20 segundos quando você não está sendo procurado. Para começar do zero, use "Novo jogo" na pausa ou abra o endereço com `?novo`.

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
  src/ui/        HUD, minimapa e mapa
  src/ai/        trânsito, pedestres e polícia
  src/combat/    armas e tiros
  src/crime/     nível de procurado
  src/audio/     sons (sintetizados com Web Audio)
tools/blender/   scripts que geram os modelos no Blender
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
- [x] Fase 5 (versão 1.0): minimapa e mapa grande, salvamento automático, pausa, sons, protagonista novo, Praça das Flores com coreto e canteiros, postes nas calçadas e o pórtico na rodovia
- [x] Ajustes depois da 1.0: dá para entrar no cofre do banco e assaltar os caixas mirando neles; GPS no mapa grande (arrastar, zoom, marcar destino e rota roxa); carros novos (picape, SUV, perua, clássico); armas novas (faca, revólver, submetralhadora, rifle de precisão com zoom) e armas, vida e colete espalhados pela cidade
- [x] Ruas sem degraus: cada pedaço de asfalto segue a altura do chão onde está, e os cruzamentos ganharam asfalto no meio (antes ruas se cruzavam em alturas diferentes, até 2,7 m, e o carro travava)
- [x] Fase 6: loja de armas (2 lojas; compre armas, munição e colete no balcão), oficina (entre com o carro: conserta, pinta e a polícia perde sua pista, R$ 300), esconderijo (F na porta salva o jogo; o carro deixado na vaga da garagem fica guardado) e dano nos carros (batidas estragam, sai fumaça e o motor funde)
- [x] Polimento: interiores da loja e do banco enfeitados (plantas, cartazes, caixas eletrônicos, fila com cordão), pontos de ônibus e hidrantes nas calçadas

Dados do mapa © colaboradores do OpenStreetMap, licença ODbL. Relevo: Copernicus DEM GLO-30 © ESA. Origem dos modelos 3D em [docs/creditos.md](docs/creditos.md).
