"""Modelos da fase 5 (polimento): decoração das ruas e da Praça das Flores e o pórtico.

Frente = -Y no Blender (+Z no jogo), metros. Cada modelo é exportado sozinho
e o jogo espalha cópias (instâncias).
"""
import bpy, bmesh, math, random
import np_helpers as H
from np_fase4 import text


def _ferro():
    return H.mat("Ferro", H.hexc(0x1d1f22), 0.45, 0.6)


def poste():
    """Poste de praça clássico, preto, com lanterna."""
    H.reset()
    f = _ferro()
    luz = H.mat("Luz_Poste", H.hexc(0xfff1c8), 0.3, emit=(1.0, 0.88, 0.6))
    p = [H.cyl("base", 0.16, 0.35, (0, 0, 0.175), f, verts=8, r2=0.11),
         H.cyl("haste", 0.055, 3.4, (0, 0, 2.0), f, verts=8, r2=0.045),
         H.cyl("anel", 0.09, 0.08, (0, 0, 3.66), f, verts=8),
         H.cyl("lanterna", 0.13, 0.42, (0, 0, 3.92), luz, verts=6, r2=0.17),
         H.cyl("tampa", 0.22, 0.16, (0, 0, 4.2), f, verts=6, r2=0.04),
         H.cyl("ponta", 0.025, 0.14, (0, 0, 4.33), f, verts=6)]
    H.join(p, "poste")


def banco_praca():
    """Banco de madeira com pés de ferro; o assento olha para -Y (frente)."""
    H.reset()
    f = _ferro()
    mad = H.mat("Madeira_Banco", H.hexc(0x8a5a32), 0.7)
    p = []
    for i in range(4):
        p.append(H.box(f"assento{i}", (1.7, 0.09, 0.035), (0, -0.2 + i * 0.11, 0.45), mad, bevel=0.008))
    for i in range(3):
        p.append(H.box(f"encosto{i}", (1.7, 0.035, 0.09), (0, 0.17 + i * 0.025, 0.6 + i * 0.12), mad, bevel=0.008, rot=(math.radians(-12), 0, 0)))
    for x in (-0.72, 0.72):
        p.append(H.box("pe", (0.06, 0.5, 0.05), (x, 0, 0.42), f))
        p.append(H.box("perna_f", (0.05, 0.05, 0.43), (x, -0.2, 0.215), f))
        p.append(H.box("perna_t", (0.05, 0.05, 0.9), (x, 0.2, 0.45), f, rot=(math.radians(-10), 0, 0)))
        p.append(H.box("braco", (0.05, 0.45, 0.04), (x + (0.04 if x > 0 else -0.04), -0.02, 0.66), f))
    H.join(p, "banco_praca")


def lixeira():
    H.reset()
    f = _ferro()
    verde = H.mat("Lixeira", H.hexc(0x2e5d3a), 0.6)
    H.join([H.cyl("cesto", 0.22, 0.7, (0, 0, 0.45), verde, verts=10, r2=0.24),
            H.cyl("aro", 0.25, 0.05, (0, 0, 0.82), f, verts=10),
            H.cyl("pe", 0.04, 0.2, (0, 0, 0.1), f, verts=6)], "lixeira")


def canteiro(seed=1):
    """Canteiro de flores com borda de pedra e hortênsias (a flor da serra)."""
    H.reset()
    random.seed(seed)
    pedra = H.mat("Pedra_Borda", H.hexc(0xb9b2a4), 0.85)
    terra = H.mat("Terra", H.hexc(0x4a3424), 0.95)
    folha = H.mat("Folha", H.hexc(0x2f6b2a), 0.8)
    cores = [H.mat("Flor_Azul", H.hexc(0x5b7fd6), 0.7), H.mat("Flor_Rosa", H.hexc(0xe27aa8), 0.7),
             H.mat("Flor_Lilas", H.hexc(0x9a72d0), 0.7), H.mat("Flor_Branca", H.hexc(0xf1efe8), 0.7),
             H.mat("Flor_Vermelha", H.hexc(0xd0383a), 0.7), H.mat("Flor_Amarela", H.hexc(0xf2c53a), 0.7)]
    L, W = 4.0, 1.6
    p = [H.box("terra", (L, W, 0.25), (0, 0, 0.125), terra)]
    for sy in (-1, 1):
        p.append(H.box("borda", (L + 0.2, 0.12, 0.32), (0, sy * (W / 2 + 0.05), 0.16), pedra, bevel=0.02))
    for sx in (-1, 1):
        p.append(H.box("borda", (0.12, W + 0.2, 0.32), (sx * (L / 2 + 0.05), 0, 0.16), pedra, bevel=0.02))
    for i in range(16):
        x = -L / 2 + 0.3 + (i % 8) * (L - 0.6) / 7 + random.uniform(-0.08, 0.08)
        y = (-0.35 if i < 8 else 0.35) + random.uniform(-0.08, 0.08)
        r = random.uniform(0.22, 0.3)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r * 1.1, location=(x, y, 0.3 + r * 0.6))
        o = bpy.context.object; H._assign(o, folha); p.append(o)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r * 0.8, location=(x, y, 0.45 + r))
        o = bpy.context.object; H._assign(o, random.choice(cores)); p.append(o)
    H.join(p, "canteiro")


def coreto():
    """Coreto octogonal da praça: base de pedra, colunas brancas, telhado de telha."""
    H.reset()
    pedra = H.mat("Pedra_Coreto", H.hexc(0xc9c1b1), 0.85)
    branco = H.mat("Branco", H.hexc(0xf3f1ea), 0.6)
    telha = H.mat("Telha", H.hexc(0xa4462c), 0.75)
    f = _ferro()
    mad = H.mat("Madeira_Piso", H.hexc(0x8d6440), 0.7)
    R = 4.2
    p = [H.cyl("base", R, 0.8, (0, 0, 0.4), pedra, verts=8),
         H.cyl("piso", R - 0.15, 0.05, (0, 0, 0.825), mad, verts=8)]
    # escada na frente (-Y)
    for i in range(3):
        p.append(H.box(f"degrau{i}", (2.0, 0.4, 0.27 * (i + 1)), (0, -R - 0.85 + i * 0.4, 0.135 * (i + 1)), pedra))
    for k in range(8):
        a = math.radians(22.5 + k * 45)
        x, y = math.sin(a) * (R - 0.35), -math.cos(a) * (R - 0.35)
        p.append(H.cyl(f"col{k}", 0.13, 3.0, (x, y, 2.35), branco, verts=10))
        p.append(H.box(f"capitel{k}", (0.34, 0.34, 0.12), (x, y, 3.88), branco))
        # guarda-corpo entre as colunas (menos na entrada)
        if k != 7:
            a2 = math.radians(22.5 + (k + 1) * 45)
            x2, y2 = math.sin(a2) * (R - 0.35), -math.cos(a2) * (R - 0.35)
            mx, my = (x + x2) / 2, (y + y2) / 2
            ang = math.atan2(y2 - y, x2 - x)
            ln = math.hypot(x2 - x, y2 - y)
            p.append(H.box(f"corrimao{k}", (ln, 0.08, 0.07), (mx, my, 1.85), branco, rot=(0, 0, ang)))
            p.append(H.box(f"rodape{k}", (ln, 0.06, 0.06), (mx, my, 0.95), branco, rot=(0, 0, ang)))
            for j in range(1, 6):
                t = j / 6
                p.append(H.box(f"bal{k}{j}", (0.04, 0.04, 0.85), (x + (x2 - x) * t, y + (y2 - y) * t, 1.4), f))
    p.append(H.cyl("viga", R - 0.1, 0.25, (0, 0, 4.05), branco, verts=8))
    roof = H.cyl("telhado", R + 0.6, 2.2, (0, 0, 5.25), telha, verts=8, r2=0.15)
    p.append(roof)
    p.append(H.cyl("lanternim", 0.35, 0.6, (0, 0, 6.6), branco, verts=8))
    p.append(H.cyl("cume", 0.5, 0.5, (0, 0, 7.15), telha, verts=8, r2=0.02))
    p.append(H.cyl("haste", 0.03, 0.8, (0, 0, 7.7), f, verts=6))
    H.join(p, "coreto")


def portico():
    """Pórtico de entrada em estilo enxaimel sobre a rodovia.
    A rua passa no eixo Y (entre as torres); vão livre de 14 m, 6,5 m de altura."""
    H.reset()
    branco = H.mat("Reboco", H.hexc(0xf1ebdd), 0.85)
    viga = H.mat("Enxaimel", H.hexc(0x3b2416), 0.7)
    telha = H.mat("Telha", H.hexc(0x9c3f28), 0.75)
    pedra = H.mat("Pedra_Base", H.hexc(0x8e8678), 0.9)
    letra = H.mat("Letreiro", H.hexc(0x2b1a10), 0.5)
    vao = 14.0
    tw, td, th = 3.6, 3.6, 8.0
    p = []
    for sx in (-1, 1):
        cx = sx * (vao / 2 + tw / 2)
        p.append(H.box("embasamento", (tw + 0.3, td + 0.3, 1.2), (cx, 0, 0.6), pedra, bevel=0.04))
        p.append(H.box("torre", (tw, td, th - 1.2), (cx, 0, 1.2 + (th - 1.2) / 2), branco))
        # estrutura enxaimel nas quatro faces
        for face_y in (-1, 1):
            y = face_y * (td / 2 + 0.03)
            for zx in (-tw / 2 + 0.1, 0, tw / 2 - 0.1):
                p.append(H.box("montante", (0.18, 0.08, th - 1.2), (cx + zx, y, 1.2 + (th - 1.2) / 2), viga))
            for z in (1.3, 4.1, th - 0.1):
                p.append(H.box("travessa", (tw, 0.08, 0.18), (cx, y, z), viga))
            for z0 in (1.3, 4.1):
                for s in (-1, 1):
                    ln = math.hypot(tw / 2, 2.8)
                    ang = math.atan2(2.8, tw / 2) * s
                    p.append(H.box("diagonal", (ln, 0.08, 0.16), (cx + s * tw / 4, y, z0 + 1.4), viga, rot=(0, -ang, 0)))
        for face_x in (-1, 1):
            x = cx + face_x * (tw / 2 + 0.03)
            for zy in (-td / 2 + 0.1, td / 2 - 0.1):
                p.append(H.box("montante", (0.08, 0.18, th - 1.2), (x, zy, 1.2 + (th - 1.2) / 2), viga))
            for z in (1.3, 4.1, th - 0.1):
                p.append(H.box("travessa", (0.08, td, 0.18), (x, 0, z), viga))
            p.append(H.box("janela", (0.06, 1.0, 1.2), (x, 0, 5.6), H.mat("Vidro_Portico", H.hexc(0x2a3a48), 0.1, 0.3)))
        # telhado de duas águas bem inclinado
        roof_h = 3.6
        for s in (-1, 1):
            ln = math.hypot(td / 2 + 0.5, roof_h)
            ang = math.atan2(roof_h, td / 2 + 0.5)
            p.append(H.box("agua", (tw + 0.7, ln, 0.18), (cx, s * (td / 2 + 0.5) / 2, th + roof_h / 2), telha, rot=(-s * ang, 0, 0)))
        for gx in (-1, 1):
            oit = H.box("oitao", (0.1, td, roof_h), (0, 0, 0), branco)
            bm = bmesh.new(); bm.from_mesh(oit.data)
            for v in bm.verts:
                if v.co.z > 0: v.co.y = 0
            bm.to_mesh(oit.data); bm.free()
            oit.location = (cx + gx * (tw / 2 - 0.05), 0, th + roof_h / 2)
            p.append(oit)
    # ponte entre as torres, com o letreiro
    p.append(H.box("ponte", (vao + 0.4, 2.6, 1.8), (0, 0, 7.4), branco))
    for face_y in (-1, 1):
        y = face_y * 1.33
        p.append(H.box("viga_baixo", (vao + 0.4, 0.1, 0.2), (0, y, 6.55), viga))
        p.append(H.box("viga_cima", (vao + 0.4, 0.1, 0.2), (0, y, 8.25), viga))
        for k in range(-3, 4):
            p.append(H.box("mont", (0.16, 0.1, 1.8), (k * 2.25, y, 7.4), viga))
    for s in (-1, 1):
        ln = math.hypot(1.6, 1.2)
        ang = math.atan2(1.2, 1.6)
        p.append(H.box("telhado_ponte", (vao + 0.6, ln, 0.15), (0, s * 0.8, 8.3 + 0.6), telha, rot=(-s * ang, 0, 0)))
    # letreiro dos dois lados
    for face_y, yaw in ((-1, 0), (1, math.pi)):
        y = face_y * 1.42
        p.append(H.box("placa", (9.6, 0.06, 1.25), (0, y, 7.4), branco))
        p.append(text("txt", "NOVA PETRÓPOLIS", (0, y + face_y * 0.04, 7.58), (math.pi / 2, 0, yaw), 0.62, letra, extrude=0.02))
        p.append(text("txt2", "Jardim da Serra Gaúcha", (0, y + face_y * 0.04, 6.98), (math.pi / 2, 0, yaw), 0.34, letra, extrude=0.015))
    H.join(p, "portico")


ALL = {
    "poste": poste,
    "banco_praca": banco_praca,
    "lixeira": lixeira,
    "canteiro": canteiro,
    "coreto": coreto,
    "portico": portico,
}
