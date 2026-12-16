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

**Controles:** clique na tela para controlar a câmera com o mouse · WASD andar · Shift correr · Espaço pular · Esc solta o mouse.

## Comandos

| Comando (dentro de `game/`) | O que faz |
| --- | --- |
| `npm run dev` | Abre o jogo com recarga automática |
| `npm test` | Roda os testes |
| `npm run build` | Gera a versão final em `game/dist` |
| `node tools/mapgen/fetch-osm.mjs` (na raiz) | Baixa ruas, prédios e lojas do OpenStreetMap para `data/osm/` |

## Estrutura

```
game/            o jogo (Vite + TypeScript)
  src/core/      laço do jogo, eventos, entrada
  src/render/    renderizador, céu, luz
  src/physics/   Rapier
  src/player/    personagem e câmera
  src/world/     cenário, área do mapa, projeção geográfica
  src/ui/        HUD
tools/mapgen/    gerador do mapa a partir do OpenStreetMap
data/osm/        dados baixados (não vão para o git)
docs/            decisões do projeto
```

## Situação

- [x] Fase 0: base do jogo, personagem andando, câmera em terceira pessoa, publicação automática
- [ ] Fase 1: mapa da cidade gerado do OpenStreetMap
- [ ] Fase 2: carros
- [ ] Fase 3: tráfego e pedestres
- [ ] Fase 4: armas, assaltos e polícia
- [ ] Fase 5: HUD completo, salvar, áudio e versão 1.0

Dados do mapa © colaboradores do OpenStreetMap, licença ODbL.
