"""Mais carros: picape, SUV, van (estilo perua dos anos 70) e um clássico arredondado.

Mesmas convenções do np_cars.py: frente = -Y no Blender (+Z no jogo), rodas
wheel_fl/fr/rl/rr com a origem no eixo, lataria com o material Body_Color
(o jogo troca a cor).
"""
import bpy, bmesh, math
import np_helpers as H


def _mats(body_hex):
    return {
        "body": H.mat("Body_Color", H.hexc(body_hex), 0.32, 0.35),
        "glass": H.mat("Glass", (0.02, 0.035, 0.05), 0.05, 0.2),
        "plastic": H.mat("Plastic", (0.018, 0.018, 0.018), 0.75),
        "chrome": H.mat("Chrome", (0.8, 0.8, 0.8), 0.15, 1.0),
        "head": H.mat("Headlight", (0.9, 0.9, 0.85), 0.1, 0.0, emit=(1, 1, 0.9)),
        "tail": H.mat("Taillight", (0.5, 0.0, 0.0), 0.2, 0.0, emit=(0.6, 0, 0)),
        "tire": H.mat("Tire", (0.012, 0.012, 0.012), 0.92),
        "rim": H.mat("Rim", (0.75, 0.76, 0.78), 0.35, 0.4),
        "white": H.mat("Branco_Fixo", H.hexc(0xf1efe8), 0.4, 0.2),
    }


def _wheels(m, W, wb, R, width=0.2, inset=0.15, rim_mat=None):
    for name, sx, sy in (("wheel_fl", 1, -1), ("wheel_fr", -1, -1), ("wheel_rl", 1, 1), ("wheel_rr", -1, 1)):
        x, y = sx * (W / 2 - inset), sy * wb / 2
        t = H.cyl(name + "_t", R, width, (x, y, R), m["tire"], rot=(0, math.pi / 2, 0), verts=20)
        r = H.cyl(name + "_r", R * 0.62, width + 0.015, (x, y, R), rim_mat or m["rim"], rot=(0, math.pi / 2, 0), verts=12)
        hub = H.cyl(name + "_h", R * 0.16, width + 0.025, (x, y, R), m["chrome"], rot=(0, math.pi / 2, 0), verts=8)
        w = H.join([t, r, hub], name)
        H.set_origin(w, (x, y, R))


def _lights(p, m, W, L, zf, zr, wide=0.34):
    for sx in (-1, 1):
        p.append(H.box("headl", (wide, 0.05, 0.13), (sx * (W / 2 - 0.3), -L / 2 - 0.02, zf), m["head"]))
        p.append(H.box("taill", (0.24, 0.05, 0.22), (sx * (W / 2 - 0.18), L / 2 + 0.02, zr), m["tail"]))


def _arches(p, m, W, wb, R):
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.append(H.cyl("arch", R + 0.07, 0.05, (sx * (W / 2 - 0.005), sy * wb / 2, R + 0.02), m["plastic"], rot=(0, math.pi / 2, 0), verts=16))


def picape(body_hex=0x9a1d1d):
    """Picape cabine dupla com caçamba aberta."""
    H.reset()
    m = _mats(body_hex)
    L, W, wb, R = 5.2, 1.86, 3.05, 0.38
    p = []
    lower = H.box("lower", (W, L, 0.62), (0, 0, 0.78), m["body"], bevel=0.08)
    p.append(lower)
    # cabine (frente até o meio) e caçamba (atrás)
    cab_y0, cab_y1 = -L / 2 + 1.25, 0.55
    cab = H.box("cabin", (W - 0.1, cab_y1 - cab_y0, 0.62), (0, (cab_y0 + cab_y1) / 2, 1.39), m["glass"])
    H.taper_top(cab, 0.88, 0.8, shift_y=0.08)
    p.append(cab)
    p.append(H.box("roof", (W - 0.25, (cab_y1 - cab_y0) * 0.8, 0.07), (0, (cab_y0 + cab_y1) / 2 + 0.08, 1.72), m["body"], bevel=0.03))
    p.append(H.box("belt", (W - 0.02, cab_y1 - cab_y0, 0.08), (0, (cab_y0 + cab_y1) / 2, 1.12), m["body"]))
    for sx in (-1, 1):
        p.append(H.box("pB", (0.05, 0.1, 0.5), (sx * (W / 2 - 0.06), (cab_y0 + cab_y1) / 2, 1.38), m["plastic"]))
    # caçamba: piso, laterais e tampa
    bed_y0, bed_y1 = cab_y1 + 0.05, L / 2
    p.append(H.box("bed_floor", (W - 0.2, bed_y1 - bed_y0, 0.06), (0, (bed_y0 + bed_y1) / 2, 1.1), m["plastic"]))
    for sx in (-1, 1):
        p.append(H.box("bed_side", (0.08, bed_y1 - bed_y0, 0.42), (sx * (W / 2 - 0.04), (bed_y0 + bed_y1) / 2, 1.3), m["body"]))
    p.append(H.box("bed_front", (W, 0.08, 0.42), (0, bed_y0, 1.3), m["body"]))
    p.append(H.box("tailgate", (W, 0.08, 0.42), (0, bed_y1 - 0.04, 1.3), m["body"]))
    p.append(H.box("santo_antonio", (W - 0.2, 0.06, 0.06), (0, bed_y0 + 0.15, 1.75), m["chrome"]))
    for sx in (-1, 1):
        p.append(H.box("santo_haste", (0.06, 0.06, 0.45), (sx * (W / 2 - 0.15), bed_y0 + 0.15, 1.52), m["chrome"]))
    p.append(H.box("grille", (1.1, 0.05, 0.3), (0, -L / 2 - 0.02, 0.86), m["chrome"]))
    p.append(H.box("bumperF", (W + 0.05, 0.2, 0.26), (0, -L / 2 - 0.05, 0.52), m["plastic"], bevel=0.05))
    p.append(H.box("bumperR", (W + 0.05, 0.2, 0.22), (0, L / 2 + 0.05, 0.55), m["chrome"], bevel=0.04))
    for sx in (-1, 1):
        p.append(H.box("estribo", (0.18, 2.0, 0.05), (sx * (W / 2 + 0.05), cab_y0 + 1.0, 0.45), m["plastic"]))
        p.append(H.box("mirror", (0.16, 0.08, 0.12), (sx * (W / 2 + 0.08), cab_y0 + 0.3, 1.25), m["plastic"], bevel=0.02))
    _lights(p, m, W, L, 0.95, 1.05, wide=0.38)
    _arches(p, m, W, wb, R)
    H.join(p, "carroceria")
    _wheels(m, W, wb, R, width=0.26, inset=0.18)
    return {"L": L, "W": W, "wb": wb, "R": R}


def suv(body_hex=0x2b2f36):
    """SUV alto, quadrado, com rack no teto."""
    H.reset()
    m = _mats(body_hex)
    L, W, wb, R = 4.6, 1.84, 2.7, 0.36
    p = []
    lower = H.box("lower", (W, L, 0.72), (0, 0, 0.8), m["body"], bevel=0.1)
    bm = bmesh.new(); bm.from_mesh(lower.data)
    for v in bm.verts:
        if v.co.y < -L / 2 + 0.6 and v.co.z > 1.0: v.co.z -= 0.08
    bm.to_mesh(lower.data); bm.free()
    p.append(lower)
    cab = H.box("cabin", (W - 0.1, 3.1, 0.62), (0, 0.45, 1.47), m["glass"])
    H.taper_top(cab, 0.9, 0.86, shift_y=0.12)
    p.append(cab)
    p.append(H.box("roof", (W - 0.22, 2.7, 0.07), (0, 0.57, 1.8), m["body"], bevel=0.03))
    p.append(H.box("belt", (W - 0.02, 3.1, 0.08), (0, 0.45, 1.18), m["body"]))
    for sx in (-1, 1):
        for y in (-0.2, 0.75):
            p.append(H.box("pilar", (0.05, 0.1, 0.55), (sx * (W / 2 - 0.06), y, 1.47), m["plastic"]))
        p.append(H.box("rack", (0.05, 2.4, 0.05), (sx * (W / 2 - 0.25), 0.57, 1.88), m["chrome"]))
        p.append(H.box("mirror", (0.16, 0.08, 0.12), (sx * (W / 2 + 0.08), -1.0, 1.3), m["body"], bevel=0.02))
        p.append(H.box("protecao", (0.04, L - 1.0, 0.18), (sx * (W / 2 + 0.01), 0, 0.55), m["plastic"]))
    p.append(H.box("grille", (1.0, 0.05, 0.26), (0, -L / 2 - 0.02, 0.92), m["plastic"]))
    p.append(H.box("bumperF", (W + 0.04, 0.18, 0.28), (0, -L / 2 - 0.04, 0.55), m["plastic"], bevel=0.05))
    p.append(H.box("bumperR", (W + 0.04, 0.18, 0.28), (0, L / 2 + 0.04, 0.55), m["plastic"], bevel=0.05))
    p.append(H.cyl("estepe", 0.34, 0.22, (0, L / 2 + 0.16, 1.05), m["tire"], rot=(math.pi / 2, 0, 0), verts=16))
    _lights(p, m, W, L, 1.0, 1.15)
    _arches(p, m, W, wb, R)
    H.join(p, "carroceria")
    _wheels(m, W, wb, R, width=0.24, inset=0.17)
    return {"L": L, "W": W, "wb": wb, "R": R}


def van(body_hex=0x2f7fa8):
    """Perua de passageiros dos anos 70: frente reta, duas cores, janelas em fileira."""
    H.reset()
    m = _mats(body_hex)
    L, W, wb, R = 4.3, 1.76, 2.4, 0.32
    p = []
    # parte de baixo na cor, parte de cima branca (saia e blusa)
    lower = H.box("lower", (W, L, 0.75), (0, 0, 0.72), m["body"], bevel=0.12)
    upper = H.box("upper", (W - 0.04, L - 0.06, 0.95), (0, 0.02, 1.55), m["white"], bevel=0.16)
    H.taper_top(upper, 0.92, 0.95, shift_y=0.02)
    p += [lower, upper]
    # "V" na frente, na cor da lataria
    for sx in (-1, 1):
        p.append(H.box("v_frente", (0.95, 0.03, 0.12), (sx * 0.42, -L / 2 - 0.005, 1.08), m["body"], rot=(0, sx * math.radians(18), 0)))
    p.append(H.cyl("logo", 0.12, 0.03, (0, -L / 2 - 0.02, 1.0), m["chrome"], rot=(math.pi / 2, 0, 0), verts=16))
    # para-brisa dividido e janelas laterais
    for sx in (-1, 1):
        p.append(H.box("parabrisa", (W / 2 - 0.18, 0.03, 0.5), (sx * (W / 4), -L / 2 + 0.005, 1.55), m["glass"]))
        for k in range(4):
            p.append(H.box("janela", (0.03, 0.62, 0.45), (sx * (W / 2 - 0.005), -1.15 + k * 0.78, 1.58), m["glass"]))
    p.append(H.box("janela_tras", (W - 0.5, 0.03, 0.4), (0, L / 2 + 0.005, 1.6), m["glass"]))
    p.append(H.box("bumperF", (W + 0.04, 0.12, 0.14), (0, -L / 2 - 0.06, 0.45), m["chrome"], bevel=0.04))
    p.append(H.box("bumperR", (W + 0.04, 0.12, 0.14), (0, L / 2 + 0.06, 0.45), m["chrome"], bevel=0.04))
    for sx in (-1, 1):
        p.append(H.cyl("farol", 0.13, 0.06, (sx * (W / 2 - 0.3), -L / 2 - 0.02, 0.82), m["head"], rot=(math.pi / 2, 0, 0), verts=16))
        p.append(H.box("taill", (0.12, 0.05, 0.22), (sx * (W / 2 - 0.15), L / 2 + 0.02, 0.9), m["tail"]))
        p.append(H.box("mirror", (0.06, 0.16, 0.12), (sx * (W / 2 + 0.12), -L / 2 + 0.4, 1.35), m["chrome"]))
    p.append(H.box("rack", (W - 0.4, L - 1.2, 0.04), (0, 0.2, 2.06), m["chrome"]))
    _arches(p, m, W, wb, R)
    H.join(p, "carroceria")
    _wheels(m, W, wb, R, width=0.19, inset=0.16, rim_mat=m["white"])
    return {"L": L, "W": W, "wb": wb, "R": R}


def classico(body_hex=0xe2c043):
    """Carrinho clássico arredondado (motor atrás), para o estilo das cidades do interior."""
    H.reset()
    m = _mats(body_hex)
    L, W, wb, R = 4.05, 1.55, 2.4, 0.31
    p = []

    def arred(o, seg=4):
        mod = o.modifiers.new("b", "BEVEL"); mod.width = 0.22; mod.segments = seg; mod.limit_method = 'NONE'
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier="b")
        bpy.ops.object.shade_smooth()

    corpo = H.box("corpo", (W - 0.2, L, 0.55), (0, 0, 0.66), m["body"])
    bm = bmesh.new(); bm.from_mesh(corpo.data)
    for v in bm.verts:
        if v.co.z > 0.8:
            v.co.x *= 0.85
            if abs(v.co.y) > 1.2: v.co.z -= 0.18  # capô e tampa traseira caindo
    bm.to_mesh(corpo.data); bm.free()
    arred(corpo)
    p.append(corpo)
    cab = H.box("cabine", (W - 0.3, 2.0, 0.55), (0, 0.15, 1.18), m["glass"])
    H.taper_top(cab, 0.8, 0.62, shift_y=0.15)
    arred(cab, 3)
    p.append(cab)
    teto = H.box("teto", (W - 0.55, 1.15, 0.08), (0, 0.27, 1.45), m["body"])
    arred(teto, 2)
    p.append(teto)
    # para-lamas salientes
    for sx in (-1, 1):
        for sy in (-1, 1):
            f = H.box("paralama", (0.3, 1.0, 0.45), (sx * (W / 2 - 0.12), sy * wb / 2, 0.6), m["body"])
            bm = bmesh.new(); bm.from_mesh(f.data)
            for v in bm.verts:
                if v.co.z > 0.7: v.co.y *= 0.7
            bm.to_mesh(f.data); bm.free()
            arred(f, 3)
            p.append(f)
        p.append(H.cyl("farol", 0.1, 0.08, (sx * (W / 2 - 0.13), -wb / 2 - 0.42, 0.82), m["head"], rot=(math.radians(75), 0, 0), verts=14))
        p.append(H.box("taill", (0.08, 0.05, 0.16), (sx * (W / 2 - 0.13), wb / 2 + 0.47, 0.75), m["tail"]))
        p.append(H.box("estribo", (0.14, wb - 0.95, 0.04), (sx * (W / 2 - 0.05), 0, 0.36), m["plastic"]))
    p.append(H.box("bumperF", (W - 0.1, 0.08, 0.08), (0, -L / 2 - 0.06, 0.48), m["chrome"], bevel=0.03))
    p.append(H.box("bumperR", (W - 0.1, 0.08, 0.08), (0, L / 2 + 0.06, 0.48), m["chrome"], bevel=0.03))
    p.append(H.box("grade_motor", (0.5, 0.03, 0.15), (0, L / 2 - 0.05, 0.8), m["plastic"], rot=(math.radians(35), 0, 0)))
    H.join(p, "carroceria")
    _wheels(m, W - 0.1, wb, R, width=0.17, inset=0.12)
    return {"L": L, "W": W, "wb": wb, "R": R}


ALL = {"picape": picape, "suv": suv, "van": van, "classico": classico}
