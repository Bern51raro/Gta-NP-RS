# Créditos dos assets

| Arquivo | Origem | Observação |
| --- | --- | --- |
| `game/public/models/characters/protagonista.glb` | Feito no Blender (`tools/blender/np_pedestre.py`, variante protagonista) | Mesmo esqueleto e animações dos pedestres |
| `game/public/models/characters/pedestre.glb` | Feito no Blender para o jogo (`tools/blender/np_pedestre.py`), com esqueleto e animações próprias | Cores da roupa e da pele sorteadas no jogo |
| `game/public/models/characters/policial.glb` | Feito no Blender (`tools/blender/np_pedestre.py`, variante policial) | Farda, quepe, cinto e distintivo |
| `game/public/models/vehicles/viatura.glb` | Feito no Blender (`tools/blender/np_fase4.py`) | Sedan branco com faixa azul e giroflex |
| `game/public/models/armas/*.glb` | Feitos no Blender (`tools/blender/np_fase4.py`) | Pistola, escopeta e fuzil; faca, revólver, submetralhadora e rifle de precisão em `tools/blender/np_armas2.py` |
| `game/public/models/interiores/*.glb` | Feitos no Blender (`tools/blender/np_fase4.py`) | Interior de loja e de banco (com cofre) |
| `game/public/models/decoracao/*.glb` | Feitos no Blender (`tools/blender/np_fase5.py`) | Poste, banco, lixeira, canteiro de hortênsias, coreto e pórtico |
| `game/public/models/vehicles/{picape,suv,van,classico}.glb` | Feitos no Blender (`tools/blender/np_veiculos.py`) | Picape, SUV, perua e clássico do trânsito |
| `game/public/models/interiores/armaria.glb`, `game/public/models/marcos/{oficina,esconderijo}.glb` | Feitos no Blender (`tools/blender/np_fase6.py`) | Loja de armas, oficina e esconderijo; a loja e o banco foram enfeitados no mesmo script |
| `game/public/models/decoracao/{hidrante,abrigo_onibus}.glb` | Feitos no Blender (`tools/blender/np_fase6.py`) | Hidrante e ponto de ônibus |
| Sons | Sintetizados no próprio jogo (`game/src/audio/sound.ts`) | Nenhum arquivo de áudio |
| `game/public/models/vehicles/esportivo.glb` | Exemplos do [three.js](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf) (ferrari.glb) | Muito detalhado (~450 mil triângulos); trocar por carros mais leves antes do tráfego |
| `game/public/draco/` | Decodificador Draco do three.js | Descompacta modelos GLB comprimidos |
