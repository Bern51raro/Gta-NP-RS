# Decisões do projeto

| Data | Decisão |
| --- | --- |
| 2026-12-16 | Jogo para navegador de PC, com Three.js, Rapier, TypeScript e Vite. |
| 2026-12-16 | Mapa a partir do OpenStreetMap + relevo de satélite. Google Maps só como referência visual (as regras do Google proíbem gerar modelos 3D com os dados deles). |
| 2026-12-16 | Mapa da 1.0: centro da cidade, estendido para incluir o Parque Aldeia do Imigrante (cerca de 3,9 km × 4,4 km, ver `game/src/world/mapArea.json`). |
| 2026-12-16 | Visual realista leve. |
| 2026-12-16 | Bancos e lojas para assaltar: os locais marcados no OpenStreetMap, com os nomes reais. |
| 2026-12-16 | Marcos feitos à mão: igreja matriz, prefeitura, Praça das Flores, pórtico, Labirinto Verde e Parque Aldeia do Imigrante. |
| 2026-12-16 | Mapa gerado em JSON + grade de alturas e montado no navegador (menor que GLB por bloco). Relevo do Copernicus DEM 30 m, suavizado; ruas seguem uma versão ainda mais suave do relevo. |
| 2026-12-16 | Só 126 prédios estão no OpenStreetMap; os demais (~3.500) são gerados ao longo das ruas, mais densos no centro. |
