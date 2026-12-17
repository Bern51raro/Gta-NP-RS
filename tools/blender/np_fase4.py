"""Modelos da fase 4: viatura, armas e interiores de loja e banco.

Convenções (iguais às dos outros scripts): frente = -Y no Blender (+Z no jogo),
unidades em metros. Pontos que o jogo precisa encontrar são "empties" com nome
(atendente, dinheiro, entrada, cofre...).
"""
import bpy, math
import np_helpers as H
import np_cars as C


def empty(name, loc, yaw_deg=0.0):
    o = bpy.data.objects.new(name, None)
    o.location = loc
    o.rotation_euler = (0, 0, math.radians(yaw_deg))
    bpy.context.scene.collection.objects.link(o)
    return o


def text(name, body, loc, rot, size, m, extrude=0.004):
    bpy.ops.object.text_add(location=loc, rotation=rot)
    o = bpy.context.object
    o.data.body = body
    o.data.size = size
    o.data.extrude = extrude
    o.data.align_x = 'CENTER'
    o.data.align_y = 'CENTER'
    bpy.ops.object.convert(target='MESH')
    o = bpy.context.object
    o.name = name
    H._assign(o, m)
    return o


# ------------------------------------------------------------------ viatura
def viatura():
    H.reset()
    d = C.build_car('sedan', 0xf4f4f2)
    L, W = d["L"], d["W"]
    azul = H.mat("Faixa_Azul", H.hexc(0x1b3a78), 0.4, 0.2)
    preto = H.mat("Plastic", (0.018, 0.018, 0.018), 0.75)
    sir_a = H.mat("Sirene_Azul", H.hexc(0x2050ff), 0.2, 0.0, emit=(0.1, 0.25, 1.0))
    sir_v = H.mat("Sirene_Vermelha", H.hexc(0xff2020), 0.2, 0.0, emit=(1.0, 0.1, 0.1))
    parts = [bpy.data.objects["carroceria"]]
    for sx in (-1, 1):
        # faixa azul ao longo das portas e o nome
        parts.append(H.box("faixa", (0.015, L - 0.9, 0.2), (sx * (W / 2 + 0.008), 0.05, 0.70), azul))
        rot = (math.pi / 2, 0, sx * math.pi / 2)
        parts.append(text("txt", "POLÍCIA", (sx * (W / 2 + 0.018), -0.05, 0.93), rot, 0.17, azul))
    parts.append(text("txt_capo", "POLÍCIA", (0, -L / 2 + 0.45, 0.885), (0, 0, math.pi), 0.2, azul))
    # giroflex no teto
    roof_z = 1.50
    parts.append(H.box("barra", (W - 0.55, 0.28, 0.06), (0, 0.15, roof_z + 0.03), preto, bevel=0.02))
    parts.append(H.box("sir_v", ((W - 0.6) / 2 - 0.05, 0.24, 0.09), (-(W - 0.6) / 4 - 0.03, 0.15, roof_z + 0.1), sir_v, bevel=0.02))
    parts.append(H.box("sir_a", ((W - 0.6) / 2 - 0.05, 0.24, 0.09), ((W - 0.6) / 4 + 0.03, 0.15, roof_z + 0.1), sir_a, bevel=0.02))
    # para-choque de impulsão
    parts.append(H.box("impulsao", (1.1, 0.08, 0.32), (0, -L / 2 - 0.16, 0.5), preto, bevel=0.02))
    for sx in (-1, 1):
        parts.append(H.box("imp_haste", (0.06, 0.18, 0.06), (sx * 0.4, -L / 2 - 0.08, 0.45), preto))
    H.join(parts, "carroceria")
    return d


# ------------------------------------------------------------------ armas
def _metal():
    return H.mat("Arma_Metal", H.hexc(0x2a2b2e), 0.35, 0.7)


def _poly():
    return H.mat("Arma_Polimero", H.hexc(0x151515), 0.7)


def _madeira():
    return H.mat("Arma_Madeira", H.hexc(0x6b4126), 0.55)


def ycyl(name, r, length, y_center, z, m, verts=10):
    return H.cyl(name, r, length, (0, y_center, z), m, rot=(math.pi / 2, 0, 0), verts=verts)


def pistola():
    H.reset()
    met, pol = _metal(), _poly()
    p = [H.box("ferrolho", (0.03, 0.19, 0.034), (0, -0.065, 0.075), met, bevel=0.004),
         H.box("armacao", (0.028, 0.15, 0.024), (0, -0.05, 0.047), pol),
         H.box("cabo", (0.03, 0.05, 0.115), (0, 0.025, -0.005), pol, rot=(math.radians(-14), 0, 0)),
         H.box("guarda", (0.01, 0.05, 0.008), (0, -0.04, 0.022), pol),
         ycyl("cano", 0.006, 0.01, -0.162, 0.078, met)]
    H.join(p, "pistola")
    empty("boca", (0, -0.17, 0.078))


def escopeta():
    H.reset()
    met, pol, mad = _metal(), _poly(), _madeira()
    p = [ycyl("cano", 0.012, 0.62, -0.42, 0.062, met),
         ycyl("tubo", 0.011, 0.46, -0.34, 0.036, met),
         ycyl("telha", 0.021, 0.19, -0.36, 0.036, mad, verts=8),
         H.box("caixa", (0.044, 0.22, 0.068), (0, -0.05, 0.05), met, bevel=0.006),
         H.box("cabo", (0.032, 0.05, 0.1), (0, 0.06, -0.01), mad, rot=(math.radians(-20), 0, 0)),
         H.box("coronha", (0.04, 0.3, 0.075), (0, 0.24, 0.015), mad, bevel=0.01, rot=(math.radians(-6), 0, 0)),
         H.box("guarda", (0.01, 0.06, 0.01), (0, 0.0, 0.006), met)]
    H.join(p, "escopeta")
    empty("boca", (0, -0.735, 0.062))


def fuzil():
    H.reset()
    met, pol, mad = _metal(), _poly(), _madeira()
    p = [H.box("caixa", (0.05, 0.3, 0.075), (0, -0.07, 0.06), met, bevel=0.006),
         ycyl("cano", 0.01, 0.36, -0.42, 0.075, met),
         H.box("guarda_mao", (0.052, 0.2, 0.058), (0, -0.31, 0.068), mad, bevel=0.008),
         H.box("carregador", (0.03, 0.075, 0.17), (0, -0.12, -0.045), met, rot=(math.radians(18), 0, 0)),
         H.box("cabo", (0.03, 0.045, 0.1), (0, 0.04, -0.015), pol, rot=(math.radians(-16), 0, 0)),
         H.box("coronha", (0.04, 0.26, 0.085), (0, 0.22, 0.04), mad, bevel=0.01),
         H.box("mira", (0.012, 0.03, 0.04), (0, -0.55, 0.1), met),
         H.box("alca", (0.02, 0.05, 0.03), (0, -0.02, 0.11), met)]
    H.join(p, "fuzil")
    empty("boca", (0, -0.6, 0.075))


# ------------------------------------------------------------------ interiores
def room(W, D, Hh, floor_m, wall_m, ceil_m, door_w=1.8, glass_front=False, glass=None, frame=None):
    """Sala fechada com origem no centro do piso e porta no meio da parede da frente (-Y)."""
    p = [H.box("piso", (W, D, 0.1), (0, 0, -0.05), floor_m),
         H.box("teto", (W, D, 0.1), (0, 0, Hh + 0.05), ceil_m),
         H.box("parede_fundo", (W, 0.2, Hh), (0, D / 2 + 0.1, Hh / 2), wall_m),
         H.box("parede_esq", (0.2, D, Hh), (W / 2 + 0.1, 0, Hh / 2), wall_m),
         H.box("parede_dir", (0.2, D, Hh), (-W / 2 - 0.1, 0, Hh / 2), wall_m)]
    side = (W - door_w) / 2
    for sx in (-1, 1):
        cx = sx * (door_w / 2 + side / 2)
        if glass_front:
            p.append(H.box("mureta", (side, 0.2, 0.7), (cx, -D / 2 - 0.1, 0.35), wall_m))
            p.append(H.box("vitrine", (side, 0.05, Hh - 1.0), (cx, -D / 2 - 0.1, 0.7 + (Hh - 1.0) / 2), glass))
            p.append(H.box("viga", (side, 0.2, 0.3), (cx, -D / 2 - 0.1, Hh - 0.15), wall_m))
        else:
            p.append(H.box("frente", (side, 0.2, Hh), (cx, -D / 2 - 0.1, Hh / 2), wall_m))
    p.append(H.box("verga", (door_w, 0.2, Hh - 2.3), (0, -D / 2 - 0.1, 2.3 + (Hh - 2.3) / 2), wall_m))
    # porta de vidro fechada (a saída é pelo marcador)
    p.append(H.box("porta", (door_w, 0.06, 2.3), (0, -D / 2 - 0.1, 1.15), glass))
    p.append(H.box("porta_quadro", (door_w + 0.1, 0.1, 0.08), (0, -D / 2 - 0.1, 2.3), frame))
    return p


def ceiling_lights(p, W, D, Hh, m, nx=2, ny=2):
    for i in range(nx):
        for j in range(ny):
            x = -W / 2 + W * (i + 0.5) / nx
            y = -D / 2 + D * (j + 0.5) / ny
            p.append(H.box("luz", (1.2, 0.6, 0.04), (x, y, Hh - 0.02), m))


def loja():
    """Loja de conveniência (também usada em postos e farmácias)."""
    H.reset()
    W, D, Hh = 10.0, 8.0, 3.2
    piso = H.mat("Piso_Loja", H.hexc(0xd9d5cc), 0.4)
    parede = H.mat("Parede_Loja", H.hexc(0xf0ece2), 0.9)
    teto = H.mat("Teto", H.hexc(0xf5f5f5), 0.9)
    vidro = H.mat("Vidro", H.hexc(0x8fb4c8), 0.05, 0.1, alpha=0.35)
    quadro = H.mat("Quadro", H.hexc(0x3a3d42), 0.5, 0.5)
    luz = H.mat("Luz_Teto", (1, 1, 1), 0.5, 0.0, emit=(1, 1, 0.95))
    balcao = H.mat("Balcao", H.hexc(0xb33a2e), 0.5)
    tampo = H.mat("Tampo", H.hexc(0x2e2e2e), 0.3)
    prat = H.mat("Prateleira", H.hexc(0x9aa0a6), 0.4, 0.6)
    gel = H.mat("Geladeira", H.hexc(0xf2f2f2), 0.4)
    gel_v = H.mat("Vidro_Geladeira", H.hexc(0x9fd3ff), 0.1, 0.0, emit=(0.35, 0.55, 0.7))
    caixa = H.mat("Caixa_Registradora", H.hexc(0x222428), 0.4, 0.3)
    prods = [H.mat(f"Produto_{k}", H.hexc(c), 0.6) for k, c in enumerate([0xe0b030, 0x2f7d3a, 0x2a5fb0, 0xd04a2a, 0xf2f2f2, 0x7a3fa0])]
    p = room(W, D, Hh, piso, parede, teto, glass_front=True, glass=vidro, frame=quadro)
    ceiling_lights(p, W, D, Hh, luz, 3, 2)
    # balcão do caixa (frente esquerda, olhando para a porta)
    p.append(H.box("balcao", (3.0, 0.7, 1.0), (-3.0, -1.6, 0.5), balcao))
    p.append(H.box("balcao_lado", (0.7, 1.6, 1.0), (-1.85, -0.55, 0.5), balcao))
    p.append(H.box("tampo", (3.1, 0.8, 0.05), (-3.0, -1.6, 1.02), tampo))
    p.append(H.box("caixa", (0.42, 0.36, 0.22), (-3.4, -1.55, 1.15), caixa, bevel=0.02))
    p.append(H.box("tela", (0.3, 0.03, 0.2), (-3.4, -1.45, 1.38), caixa))
    # prateleira de cigarros atrás do caixa
    p.append(H.box("prat_caixa", (3.0, 0.35, 1.6), (-3.0, 0.05, 1.6), prat))
    for k in range(10):
        for z in (1.15, 1.55, 1.95):
            p.append(H.box("cig", (0.24, 0.2, 0.25), (-4.3 + k * 0.29, -0.05, z), prods[(k + int(z * 10)) % len(prods)]))
    # gôndolas
    for gx in (0.3, 2.4):
        p.append(H.box("gondola", (0.7, 4.0, 0.12), (gx, 0.6, 0.15), prat))
        p.append(H.box("gondola_meio", (0.08, 4.0, 1.5), (gx, 0.6, 0.85), prat))
        for z in (0.55, 0.95, 1.35):
            p.append(H.box("tabua", (0.7, 4.0, 0.03), (gx, 0.6, z - 0.12), prat))
            for k in range(8):
                for sx in (-1, 1):
                    p.append(H.box("prod", (0.22, 0.38, 0.22), (gx + sx * 0.2, -1.2 + k * 0.5, z), prods[(k * 3 + int(z * 7) + (sx > 0)) % len(prods)]))
    # geladeiras no fundo
    p.append(H.box("geladeira", (6.0, 0.75, 2.1), (1.5, D / 2 - 0.4, 1.05), gel))
    for k in range(5):
        p.append(H.box("porta_gel", (1.1, 0.04, 1.8), (-0.9 + k * 1.2, D / 2 - 0.8, 1.1), gel_v))
    H.join(p, "loja")
    empty("entrada", (0, -D / 2 + 1.0, 0), 180)       # jogador entra olhando para o fundo
    empty("saida", (0, -D / 2 + 0.45, 0))
    empty("atendente", (-3.0, -0.85, 0), 0)            # olha para a porta (-Y)
    empty("dinheiro", (-2.6, -1.6, 1.05))
    empty("luz_1", (-2.5, -1.0, 2.8)); empty("luz_2", (2.5, 1.5, 2.8))


def banco():
    H.reset()
    W, D, Hh = 16.0, 12.0, 3.8
    piso = H.mat("Marmore", H.hexc(0xd8d1c4), 0.25)
    parede = H.mat("Parede_Banco", H.hexc(0xe9e3d6), 0.85)
    teto = H.mat("Teto", H.hexc(0xf5f5f5), 0.9)
    vidro = H.mat("Vidro", H.hexc(0x8fb4c8), 0.05, 0.1, alpha=0.35)
    quadro = H.mat("Quadro", H.hexc(0x3a3d42), 0.5, 0.5)
    luz = H.mat("Luz_Teto", (1, 1, 1), 0.5, 0.0, emit=(1, 1, 0.95))
    madeira = H.mat("Madeira_Escura", H.hexc(0x4b2e1e), 0.45)
    verde = H.mat("Faixa_Banco", H.hexc(0x1f6b4a), 0.5)
    cadeira = H.mat("Cadeira", H.hexc(0x2a3f66), 0.6)
    cofre = H.mat("Cofre", H.hexc(0x8a8f96), 0.3, 0.85)
    dinheiro = H.mat("Dinheiro_Pacote", H.hexc(0x6f9a5a), 0.7)
    ouro = H.mat("Ouro", H.hexc(0xd6a73a), 0.25, 1.0)
    vaso = H.mat("Vaso", H.hexc(0x6a4a3a), 0.7)
    planta = H.mat("Planta", H.hexc(0x2f6b2f), 0.8)
    p = room(W, D, Hh, piso, parede, teto, door_w=2.4, glass_front=True, glass=vidro, frame=quadro)
    ceiling_lights(p, W, D, Hh, luz, 3, 3)
    p.append(H.box("faixa", (W, 0.02, 0.5), (0, D / 2 - 0.005, 2.8), verde))
    # balcão dos caixas com vidro (passagem nas duas pontas)
    p.append(H.box("balcao", (11.0, 0.8, 1.1), (0, 0.6, 0.55), madeira))
    p.append(H.box("tampo", (11.1, 0.9, 0.05), (0, 0.6, 1.12), quadro))
    p.append(H.box("vidro_caixas", (11.0, 0.03, 1.1), (0, 0.4, 1.7), vidro))
    for x in (-3.6, 0.0, 3.6):
        p.append(H.box("divisoria", (0.06, 0.9, 1.1), (x + 1.8, 0.6, 1.7), quadro))
        p.append(H.box("monitor", (0.45, 0.05, 0.32), (x, 0.9, 1.35), quadro))
    # cadeiras de espera
    for k in range(5):
        for y in (-3.2, -4.4):
            p.append(H.box("assento", (0.5, 0.5, 0.08), (-5.5 + k * 0.6, y, 0.45), cadeira))
            p.append(H.box("encosto", (0.5, 0.06, 0.5), (-5.5 + k * 0.6, y + 0.25, 0.72), cadeira))
    for x in (-7.0, 7.0):
        p.append(H.cyl("vaso", 0.3, 0.6, (x, -D / 2 + 0.8, 0.3), vaso, verts=10))
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.55, location=(x, -D / 2 + 0.8, 1.05))
        s = bpy.context.object; s.name = "folhas"; H._assign(s, planta); p.append(s)
    # sala do cofre (fundo direito)
    vx0, vx1, vy0 = 2.5, 7.8, 3.0
    p.append(H.box("cofre_parede_frente_a", (1.9, 0.4, Hh), (vx0 + 0.95, vy0, Hh / 2), parede))
    p.append(H.box("cofre_parede_frente_b", (vx1 - vx0 - 4.1, 0.4, Hh), (vx0 + 4.1 + (vx1 - vx0 - 4.1) / 2, vy0, Hh / 2), parede))
    p.append(H.box("cofre_verga", (2.2, 0.4, Hh - 2.3), (vx0 + 3.0, vy0, 2.3 + (Hh - 2.3) / 2), parede))
    p.append(H.box("cofre_parede_lado", (0.3, D / 2 - vy0, Hh), (vx0 - 0.15, vy0 + (D / 2 - vy0) / 2, Hh / 2), parede))
    # moldura de aço em volta da passagem (vão livre de 1,7 x 2,05 m para entrar no cofre)
    for x in (vx0 + 1.9 + 0.125, vx0 + 4.1 - 0.125):
        p.append(H.box("cofre_batente", (0.25, 0.5, 2.3), (x, vy0 - 0.05, 1.15), cofre))
    p.append(H.box("cofre_moldura_topo", (2.2, 0.5, 0.25), (vx0 + 3.0, vy0 - 0.05, 2.175), cofre))
    for k in range(4):
        y = vy0 + 0.6 + k * 0.6
        p.append(H.box("estante", (0.5, 0.5, 2.0), (vx1 - 0.5, y, 1.0), quadro))
        for z in (0.5, 1.0, 1.5):
            p.append(H.box("pacotes", (0.4, 0.4, 0.25), (vx1 - 0.5, y, z + 0.15), dinheiro))
    for k in range(3):
        p.append(H.box("ouro", (0.5, 0.25, 0.1), (vx0 + 1.2 + k * 0.6, D / 2 - 0.5, 0.85), ouro))
        p.append(H.box("mesa_cofre", (0.6, 0.5, 0.8), (vx0 + 1.2 + k * 0.6, D / 2 - 0.5, 0.4), quadro))
    H.join(p, "banco")
    # porta redonda do cofre (gira na dobradiça; objeto separado)
    door = H.cyl("cofre_porta", 1.05, 0.35, (vx0 + 3.0, vy0 - 0.35, 1.15), cofre, rot=(math.pi / 2, 0, 0), verts=24)
    roda = H.cyl("roda", 0.3, 0.08, (vx0 + 3.0, vy0 - 0.56, 1.15), quadro, rot=(math.pi / 2, 0, 0), verts=12)
    door = H.join([door, roda], "cofre_porta")
    H.set_origin(door, (vx0 + 3.0 - 1.05, vy0 - 0.35, 1.15))
    empty("entrada", (0, -D / 2 + 1.2, 0), 180)
    empty("saida", (0, -D / 2 + 0.5, 0))
    for k, x in enumerate((-3.6, 0.0, 3.6)):
        empty(f"atendente_{k + 1}", (x, 1.45, 0), 0)
        empty(f"dinheiro_{k + 1}", (x + 0.4, 0.45, 1.16))
    empty("cofre", (vx0 + 3.0, vy0 - 1.4, 0))
    empty("cofre_dinheiro", (vx0 + 3.0, vy0 + 1.6, 1.0))
    for k, (x, y) in enumerate(((-4, -2), (4, -2), (0, 3), (5, 4.5))):
        empty(f"luz_{k + 1}", (x, y, 3.3))
