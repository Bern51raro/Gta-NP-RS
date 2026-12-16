"""Gera o kit de prédios genéricos e árvores de Nova Petrópolis.
Rodar com: blender --background --factory-startup --python gerar_kit.py -- <pasta_saida>
Convenções: metros, origem no centro da base (chão = z 0), frente da fachada para -Y
no Blender (= +Z no glTF), largura no eixo X.
"""
import bpy, bmesh, math, json, os, sys, random
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else os.path.dirname(os.path.abspath(__file__))
PRINTS = os.path.join(OUT, "prints")
os.makedirs(PRINTS, exist_ok=True)
random.seed(7)
# DETALHE False gera a versão leve (_lod) usada de média distância no jogo
DETALHE = True
SUFIXO = ""

# ------------------------------------------------------------------ materiais
MATS = {
    "Parede": ((0.93, 0.91, 0.86), 0.85, 0.0),
    "Base": ((0.40, 0.38, 0.36), 0.95, 0.0),
    "Tijolo": ((0.48, 0.22, 0.15), 0.9, 0.0),
    "Telhado": ((0.55, 0.21, 0.12), 0.7, 0.0),
    "TelhaMetal": ((0.58, 0.60, 0.62), 0.4, 0.7),
    "Vidro": ((0.04, 0.07, 0.09), 0.05, 0.3),
    "Moldura": ((0.95, 0.95, 0.93), 0.5, 0.0),
    "Madeira": ((0.34, 0.19, 0.09), 0.6, 0.0),
    "Porta": ((0.26, 0.14, 0.07), 0.5, 0.0),
    "Metal": ((0.12, 0.12, 0.13), 0.35, 0.8),
    "Aluminio": ((0.70, 0.71, 0.72), 0.3, 0.9),
    "Toldo": ((0.62, 0.10, 0.07), 0.8, 0.0),
    "Laje": ((0.52, 0.51, 0.49), 0.95, 0.0),
    "Letreiro": ((0.10, 0.22, 0.48), 0.5, 0.0),
    "Calha": ((0.78, 0.78, 0.78), 0.45, 0.5),
    "Tronco": ((0.24, 0.16, 0.10), 1.0, 0.0),
    "Folha": ((0.22, 0.40, 0.13), 0.9, 0.0),
    "FolhaClara": ((0.36, 0.52, 0.18), 0.9, 0.0),
    "FolhaEscura": ((0.07, 0.22, 0.09), 0.9, 0.0),
}


def mat(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    c, r, me = MATS[name]
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    b = m.node_tree.nodes.get("Principled BSDF")
    if b:
        b.inputs["Base Color"].default_value = (*c, 1)
        b.inputs["Roughness"].default_value = r
        b.inputs["Metallic"].default_value = me
    m.diffuse_color = (*c, 1)
    return m


# ------------------------------------------------------------------ construtor
class B:
    def __init__(s, name):
        s.name = name + SUFIXO
        s.planos = []
        s.bm = bmesh.new()
        s.bm.loops.layers.uv.new("UVMap")
        s.mats = []

    def mi(s, m):
        if m not in s.mats:
            s.mats.append(m)
        return s.mats.index(m)

    def _tag(s, verts, m):
        i = s.mi(m)
        fs = set()
        for v in verts:
            fs.update(v.link_faces)
        for f in fs:
            f.material_index = i

    def box(s, m, c, size, rot=None):
        M = Matrix.Translation(Vector(c))
        if rot is not None:
            M = M @ rot
        M = M @ Matrix.Diagonal((size[0], size[1], size[2], 1))
        r = bmesh.ops.create_cube(s.bm, size=1, matrix=M, calc_uvs=True)
        s._tag(r["verts"], m)

    def prism(s, m, pts, a0, a1, axis="x"):
        """Perfil 2D (pts) extrudado ao longo de X (pts = y,z) ou Y (pts = x,z)."""
        def P(a, p):
            return (a, p[0], p[1]) if axis == "x" else (p[0], a, p[1])
        v0 = [s.bm.verts.new(P(a0, p)) for p in pts]
        v1 = [s.bm.verts.new(P(a1, p)) for p in pts]
        n = len(pts)
        s.bm.faces.new(list(reversed(v0)))
        s.bm.faces.new(v1)
        for k in range(n):
            k2 = (k + 1) % n
            s.bm.faces.new((v0[k], v0[k2], v1[k2], v1[k]))
        s._tag(v0 + v1, m)

    def plano(s, m, vs, normal):
        """Retângulo de uma face só (4 cantos), virado para 'normal'."""
        f = s.bm.faces.new([s.bm.verts.new(v) for v in vs])
        f.material_index = s.mi(m)
        s.planos.append((f, Vector(normal)))

    def cyl(s, m, p0, p1, r0, r1, seg=8):
        p0, p1 = Vector(p0), Vector(p1)
        d = p1 - p0
        M = Matrix.Translation((p0 + p1) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
        r = bmesh.ops.create_cone(s.bm, cap_ends=True, cap_tris=False, segments=seg,
                                  radius1=r0, radius2=r1, depth=d.length, matrix=M, calc_uvs=True)
        s._tag(r["verts"], m)

    def blob(s, m, c, scale, subdiv=1, jitter=0.12):
        M = Matrix.Translation(Vector(c)) @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1))
        r = bmesh.ops.create_icosphere(s.bm, subdivisions=subdiv, radius=1, matrix=M, calc_uvs=True)
        for v in r["verts"]:
            v.co += Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1))) * jitter * min(scale)
        s._tag(r["verts"], m)

    def finish(s):
        planos = {f for f, _ in s.planos}
        bmesh.ops.recalc_face_normals(s.bm, faces=[f for f in s.bm.faces if f not in planos])
        for f, n in s.planos:
            f.normal_update()
            if f.normal.dot(n) < 0:
                f.normal_flip()
        me = bpy.data.meshes.new(s.name)
        s.bm.to_mesh(me)
        s.bm.free()
        for m in s.mats:
            me.materials.append(mat(m))
        ob = bpy.data.objects.new(s.name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


# ------------------------------------------------------------------ fachadas
def fac(W, D, side):
    """origem, direção ao longo da fachada, direção para fora."""
    if side == "F":
        return Vector((0, -D / 2, 0)), Vector((1, 0, 0)), Vector((0, -1, 0))
    if side == "T":
        return Vector((0, D / 2, 0)), Vector((-1, 0, 0)), Vector((0, 1, 0))
    if side == "E":
        return Vector((-W / 2, 0, 0)), Vector((0, -1, 0)), Vector((-1, 0, 0))
    return Vector((W / 2, 0, 0)), Vector((0, 1, 0)), Vector((1, 0, 0))


def fbox(b, m, W, D, side, u, n, z, su, sn, sz):
    o, a, out = fac(W, D, side)
    c = o + a * u + out * n
    c.z = z
    size = (su, sn, sz) if abs(a.x) > 0.5 else (sn, su, sz)
    b.box(m, c, size)


def fplano(b, m, W, D, side, u, n, z, su, sz):
    o, a, out = fac(W, D, side)
    c = o + a * u + out * n
    c.z = z
    up = Vector((0, 0, sz / 2))
    l = a * (su / 2)
    b.plano(m, [c - l - up, c + l - up, c + l + up, c - l + up], out)


def frame(b, W, D, side, u, z0, w, h, m="Moldura", t=0.09, sill=True):
    if not DETALHE:
        return
    fbox(b, m, W, D, side, u, 0.05, z0 + h + t / 2, w + 2 * t, 0.10, t)
    fbox(b, m, W, D, side, u - w / 2 - t / 2, 0.05, z0 + h / 2, t, 0.10, h)
    fbox(b, m, W, D, side, u + w / 2 + t / 2, 0.05, z0 + h / 2, t, 0.10, h)
    if sill:
        fbox(b, m, W, D, side, u, 0.09, z0 - 0.05, w + 0.25, 0.18, 0.10)


def window(b, W, D, side, u, z0, w=1.2, h=1.2, shutters=False, m="Moldura"):
    if not DETALHE:
        fplano(b, "Vidro", W, D, side, u, 0.03, z0 + h / 2, w, h)
        if shutters:
            for sg in (-1, 1):
                fplano(b, "Madeira", W, D, side, u + sg * (w / 2 + 0.09 + w / 4), 0.04, z0 + h / 2, w / 2, h)
        return
    fbox(b, "Vidro", W, D, side, u, 0.01, z0 + h / 2, w, 0.04, h)
    frame(b, W, D, side, u, z0, w, h, m)
    # travessa horizontal e montante central
    fbox(b, m, W, D, side, u, 0.04, z0 + h * 0.62, w, 0.06, 0.05)
    if w > 1.0:
        fbox(b, m, W, D, side, u, 0.04, z0 + h / 2, 0.05, 0.06, h)
    if shutters:
        for sg in (-1, 1):
            fbox(b, "Madeira", W, D, side, u + sg * (w / 2 + 0.09 + w / 4), 0.04, z0 + h / 2, w / 2, 0.05, h)
            for k in range(1, 6):  # ripas da veneziana
                fbox(b, "Madeira", W, D, side, u + sg * (w / 2 + 0.09 + w / 4), 0.075,
                     z0 + h * k / 6, w / 2 - 0.06, 0.02, 0.04)


def door(b, W, D, side, u, w=1.0, h=2.2, z0=0.3, m="Porta", glass=False, step=True):
    if not DETALHE:
        fplano(b, "Vidro" if glass else m, W, D, side, u, 0.04, z0 + h / 2, w, h)
        return
    fbox(b, "Vidro" if glass else m, W, D, side, u, 0.03, z0 + h / 2, w, 0.06, h)
    if not glass:  # almofadas e maçaneta
        for zz in (0.35, 0.75):
            fbox(b, m, W, D, side, u, 0.07, z0 + h * zz, w * 0.7, 0.03, h * 0.3)
        fbox(b, "Aluminio", W, D, side, u + w * 0.38, 0.1, z0 + h * 0.48, 0.05, 0.06, 0.18)
    else:
        fbox(b, "Metal", W, D, side, u, 0.05, z0 + h / 2, 0.06, 0.06, h)
    frame(b, W, D, side, u, z0, w, h, "Metal" if glass else "Moldura", sill=False)
    if step and z0 > 0.05:
        fbox(b, "Base", W, D, side, u, 0.35, z0 / 2, w + 0.6, 0.7, z0)


def body(b, W, D, H, plinth=0.45, m="Parede"):
    b.box(m, (0, 0, (H - 1) / 2), (W, D, H + 1))
    b.box("Base", (0, 0, (plinth - 1) / 2), (W + 0.04, D + 0.04, plinth + 1))


def band(b, W, D, z, h=0.16, out=0.06, m="Moldura"):
    b.box(m, (0, 0, z), (W + 2 * out, D + 2 * out, h))


def gable_roof(b, W, D, H, pitch, ov, ridge="x", m="Telhado", th=0.16, attic="Parede", gutters=True):
    span, length = (D, W) if ridge == "x" else (W, D)
    h2 = span / 2
    t = math.tan(math.radians(pitch))
    R = t * h2
    zE = H - t * ov
    a0, a1 = -length / 2 - ov, length / 2 + ov
    b.prism(m, [(-h2 - ov, zE), (0, H + R), (0, H + R + th), (-h2 - ov, zE + th)], a0, a1, ridge)
    b.prism(m, [(h2 + ov, zE), (h2 + ov, zE + th), (0, H + R + th), (0, H + R)], a0, a1, ridge)
    # cumeeira
    if DETALHE:
        b.prism(m, [(-0.18, H + R + th - 0.05), (0.18, H + R + th - 0.05), (0, H + R + th + 0.12)], a0, a1, ridge)
    b.prism(attic, [(-h2, H), (h2, H), (0, H + R)], -length / 2, length / 2, ridge)
    # testeiras brancas nas pontas e calhas
    for sg in ((-1, 1) if DETALHE else ()):
        a = sg * (length / 2 + ov + 0.03)
        for side in (-1, 1):
            p0 = (side * (h2 + ov), zE - 0.02)
            p1 = (0, H + R + th)
            mid = ((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2)
            ln = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
            ang = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
            if ridge == "x":
                rot = Matrix.Rotation(ang, 4, "X")
                b.box("Moldura", (a, mid[0], mid[1]), (0.06, ln, 0.22), rot)
            else:
                rot = Matrix.Rotation(-ang, 4, "Y")
                b.box("Moldura", (mid[0], a, mid[1]), (ln, 0.06, 0.22), rot)
        if gutters:
            g = sg * (h2 + ov + 0.05)
            if ridge == "x":
                b.box("Calha", (0, g, zE - 0.04), (length + 2 * ov, 0.14, 0.14))
            else:
                b.box("Calha", (g, 0, zE - 0.04), (0.14, length + 2 * ov, 0.14))
    return R


def flat_roof(b, W, D, H, parapet=0.9, m="Parede"):
    b.box("Laje", (0, 0, H + 0.05), (W - 0.3, D - 0.3, 0.1))
    t = 0.2
    zc = H + parapet / 2
    b.box(m, (0, -D / 2 + t / 2, zc), (W, t, parapet))
    b.box(m, (0, D / 2 - t / 2, zc), (W, t, parapet))
    b.box(m, (-W / 2 + t / 2, 0, zc), (t, D, parapet))
    b.box(m, (W / 2 - t / 2, 0, zc), (t, D, parapet))
    b.box("Moldura", (0, 0, H + parapet + 0.04), (W + 0.12, D + 0.12, 0.08))


def railing(b, W, D, side, u, z0, w, n0, n1, h=1.0, m="Metal"):
    """Guarda-corpo em U na frente de uma sacada (n0 = parede, n1 = beirada)."""
    if not DETALHE:
        fplano(b, m, W, D, side, u, n1, z0 + h / 2, w, h)
        return
    fbox(b, m, W, D, side, u, n1, z0 + h, w, 0.06, 0.06)
    nb = max(2, int(w / 0.14))
    for k in range(nb + 1):
        fbox(b, m, W, D, side, u - w / 2 + w * k / nb, n1, z0 + h / 2, 0.03, 0.03, h)
    dn = n1 - n0
    for sg in (-1, 1):
        fbox(b, m, W, D, side, u + sg * w / 2, n0 + dn / 2, z0 + h, 0.06, dn, 0.06)
        for k in range(1, max(2, int(dn / 0.14))):
            fbox(b, m, W, D, side, u + sg * w / 2, n0 + dn * k / max(2, int(dn / 0.14)), z0 + h / 2, 0.03, 0.03, h)


def balcony(b, W, D, side, u, z0, w, depth=1.2):
    fbox(b, "Laje", W, D, side, u, depth / 2, z0 - 0.08, w, depth, 0.16)
    if DETALHE:
        fbox(b, "Moldura", W, D, side, u, depth + 0.02, z0 - 0.08, w + 0.04, 0.04, 0.2)
    railing(b, W, D, side, u, z0, w - 0.06, 0.1, depth - 0.04)


def awning(b, W, D, u0, u1, z_top, depth=1.6, drop=0.6, m="Toldo"):
    y = -D / 2
    b.prism(m, [(y, z_top), (y, z_top - 0.08), (y - depth, z_top - drop - 0.08), (y - depth, z_top - drop)],
            u0, u1, "x")
    # babado
    b.box(m, ((u0 + u1) / 2, y - depth - 0.02, z_top - drop - 0.2), (u1 - u0, 0.04, 0.32))
    for x in (u0, u1):  # laterais
        b.prism(m, [(y, z_top), (y - depth, z_top - drop), (y - depth, z_top - drop - 0.08)], x - 0.02, x + 0.02, "x")


# ------------------------------------------------------------------ modelos
KIT = []


def reg(ob, tipos, w, d, h, andares, descricao):
    if not DETALHE:
        return
    KIT.append({"id": ob.name, "arquivo": ob.name + ".glb", "tipos": tipos, "largura": w, "profundidade": d,
                "altura": round(h, 2), "andares": andares, "descricao": descricao})


def casa_terrea():
    W, D, H = 10.0, 8.0, 3.4
    b = B("casa_terrea")
    body(b, W, D, H)
    R = gable_roof(b, W, D, H, 28, 0.6)
    door(b, W, D, "F", -2.8, 1.0, 2.2)
    # alpendre sobre a porta
    fbox(b, "Laje", W, D, "F", -2.8, 0.6, 2.75, 1.9, 1.2, 0.12)
    for u in (0.4, 3.0):
        window(b, W, D, "F", u, 1.15, 1.4, 1.2, shutters=True)
    for s in ("E", "D"):
        window(b, W, D, s, 1.5, 1.15, 1.2, 1.2, shutters=True)
        window(b, W, D, s, -1.8, 1.55, 0.8, 0.7)
    for u in (-2.5, 0.5, 3.2):
        window(b, W, D, "T", u, 1.4, 1.0, 1.0 if u != 0.5 else 0.6)
    door(b, W, D, "T", -0.9 + 2.6, 0.9, 2.1)
    b.box("Tijolo", (2.6, 1.0, H + R * 0.5 + 0.6), (0.6, 0.6, R + 1.2))
    b.box("Base", (2.6, 1.0, H + R * 0.5 + 1.25), (0.75, 0.75, 0.1))
    ob = b.finish()
    reg(ob, ["house", "residential", "yes"], W, D, H + R, 1, "Casa térrea com telhado de duas águas, venezianas e chaminé")
    return ob


def casa_sobrado():
    W, D, H = 9.0, 9.0, 6.4
    b = B("casa_sobrado")
    body(b, W, D, H)
    band(b, W, D, 3.3)
    R = gable_roof(b, W, D, H, 32, 0.6)
    door(b, W, D, "F", -2.6, 1.0, 2.2)
    window(b, W, D, "F", 1.6, 1.0, 2.2, 1.4)
    window(b, W, D, "F", -2.6, 4.2, 1.2, 1.2, shutters=True)
    # sacada com porta de correr
    fbox(b, "Vidro", W, D, "F", 1.6, 0.01, 3.45 + 1.1, 2.0, 0.04, 2.2)
    frame(b, W, D, "F", 1.6, 3.45, 2.0, 2.2, "Moldura", sill=False)
    fbox(b, "Moldura", W, D, "F", 1.6, 0.04, 3.45 + 1.1, 0.06, 0.06, 2.2)
    balcony(b, W, D, "F", 1.6, 3.45, 3.0, 1.2)
    for s in ("E", "D"):
        for z in (1.1, 4.3):
            window(b, W, D, s, -1.5, z, 1.2, 1.2, shutters=True)
            window(b, W, D, s, 2.2, z + 0.3, 0.7, 0.7)
    for u in (-2.3, 2.3):
        for z in (1.1, 4.3):
            window(b, W, D, "T", u, z, 1.2, 1.2)
    door(b, W, D, "T", 0.0, 0.9, 2.1)
    ob = b.finish()
    reg(ob, ["house", "residential", "detached", "yes"], W, D, H + R, 2, "Sobrado com sacada, faixa entre andares e telhado de duas águas")
    return ob


def predio_apartamentos():
    W, D, FH, N = 14.0, 12.0, 3.0, 4
    H = 0.4 + FH * N
    b = B("predio_apartamentos")
    body(b, W, D, H, plinth=1.1)
    flat_roof(b, W, D, H)
    for k in range(1, N):
        band(b, W, D, 0.4 + FH * k, 0.14, 0.05)
    # térreo: entrada com marquise
    door(b, W, D, "F", 0, 2.0, 2.5, z0=0.4, glass=True)
    fbox(b, "Laje", W, D, "F", 0, 0.9, 3.05, 3.4, 1.8, 0.15)
    fbox(b, "Letreiro", W, D, "F", 0, 1.81, 3.05, 3.0, 0.03, 0.12)
    for u in (-4.6, 4.6):
        window(b, W, D, "F", u, 1.2, 1.6, 1.3)
    for k in range(1, N):
        z = 0.4 + FH * k
        for u in (-4.0, 4.0):  # sacadas
            fbox(b, "Vidro", W, D, "F", u, 0.01, z + 0.15 + 1.1, 2.2, 0.04, 2.2)
            frame(b, W, D, "F", u, z + 0.15, 2.2, 2.2, "Aluminio", sill=False)
            fbox(b, "Aluminio", W, D, "F", u, 0.04, z + 1.25, 0.06, 0.06, 2.2)
            balcony(b, W, D, "F", u, z + 0.15, 3.4, 1.3)
        window(b, W, D, "F", 0, z + 1.0, 1.2, 1.2, m="Aluminio")
    for k in range(N):
        z = 0.4 + FH * k + 1.0
        for s in ("E", "D"):
            for u in (-3.0, 3.0):
                window(b, W, D, s, u, z, 1.2, 1.2, m="Aluminio")
        for u in (-4.5, 0, 4.5):
            window(b, W, D, "T", u, z + (0.4 if u == 0 else 0), 1.2, 0.8 if u == 0 else 1.2, m="Aluminio")
    # cobertura: caixa d'água, casa de máquinas e antena
    b.box("Parede", (0, 2.5, H + 1.3), (3.6, 3.0, 2.6))
    b.box("Laje", (0, 2.5, H + 2.65), (3.8, 3.2, 0.1))
    b.box("Metal", (4.5, 3.5, H + 1.6), (0.06, 0.06, 3.2))
    for x, y in ((-4.5, -3.0), (-3.2, -3.0)):
        b.box("Aluminio", (x, y, H + 0.45), (0.9, 0.6, 0.7))
    ob = b.finish()
    reg(ob, ["apartments", "residential", "yes"], W, D, H + 2.7, N, "Prédio residencial de 4 andares com sacadas e cobertura plana")
    return ob


def storefront(b, W, D, u0, u1, h, z0=0.15, door_u=None):
    """Vitrine de vidro com caixilhos de metal entre u0 e u1."""
    w = u1 - u0
    if not DETALHE:
        fplano(b, "Vidro", W, D, "F", (u0 + u1) / 2, 0.03, z0 + h / 2, w, h)
        return
    fbox(b, "Vidro", W, D, "F", (u0 + u1) / 2, 0.01, z0 + h / 2, w, 0.04, h)
    nb = max(1, round(w / 2.0))
    for k in range(nb + 1):
        fbox(b, "Metal", W, D, "F", u0 + w * k / nb, 0.05, z0 + h / 2, 0.08, 0.1, h)
    fbox(b, "Metal", W, D, "F", (u0 + u1) / 2, 0.05, z0 + h, w + 0.08, 0.1, 0.1)
    fbox(b, "Metal", W, D, "F", (u0 + u1) / 2, 0.05, z0 + 0.05, w + 0.08, 0.12, 0.12)
    fbox(b, "Metal", W, D, "F", (u0 + u1) / 2, 0.05, z0 + h * 0.8, w, 0.08, 0.06)
    if door_u is not None:
        fbox(b, "Aluminio", W, D, "F", door_u - 0.1, 0.12, z0 + 1.1, 0.04, 0.06, 0.6)
        fbox(b, "Aluminio", W, D, "F", door_u + 0.1, 0.12, z0 + 1.1, 0.04, 0.06, 0.6)


def predio_loja():
    W, D, H = 12.0, 14.0, 4.8
    b = B("predio_loja")
    body(b, W, D, H, plinth=0.15)
    flat_roof(b, W, D, H, parapet=1.3)
    storefront(b, W, D, -5.2, 5.2, 3.0, door_u=0.0)
    awning(b, W, D, -5.4, 5.4, 3.55, 1.7, 0.6)
    # letreiro (UV 0-1 para a textura da fachada no futuro)
    fbox(b, "Letreiro", W, D, "F", 0, 0.12, 4.75, 10.0, 0.14, 1.2)
    fbox(b, "Metal", W, D, "F", 0, 0.12, 4.75 + 0.64, 10.1, 0.16, 0.08)
    fbox(b, "Metal", W, D, "F", 0, 0.12, 4.75 - 0.64, 10.1, 0.16, 0.08)
    for s in ("E", "D"):
        for u in (-3.5, 3.5):
            window(b, W, D, s, u, 2.0, 1.4, 0.8, m="Aluminio")
    door(b, W, D, "T", 3.5, 1.0, 2.2, z0=0.15, m="Metal")
    window(b, W, D, "T", -2.5, 2.0, 1.2, 0.8, m="Aluminio")
    for x, y in ((-3, 3), (2, 4.5)):
        b.box("Aluminio", (x, y, H + 0.45), (1.1, 0.8, 0.8))
    for u in (-5.75, 5.75):  # pilastras de pedra nas pontas da fachada
        fbox(b, "Base", W, D, "F", u, 0.08, 2.0, 0.5, 0.16, 4.0)
    for s_ in ("E", "D"):
        b.box("Base", ((W / 2 + 0.03) * (1 if s_ == "D" else -1), 0, 0.6), (0.06, D, 1.2))
    ob = b.finish()
    reg(ob, ["commercial", "retail", "yes"], W, D, H + 1.3, 1, "Loja térrea com vitrine, toldo e letreiro (material Letreiro)")
    return ob


def predio_comercial():
    W, D = 10.0, 12.0
    G, FH, N = 4.0, 3.0, 2
    H = G + FH * N
    b = B("predio_comercial")
    body(b, W, D, H, plinth=0.15)
    flat_roof(b, W, D, H, parapet=0.8)
    band(b, W, D, G, 0.3, 0.12)
    band(b, W, D, H - 0.1, 0.25, 0.1)
    storefront(b, W, D, -4.3, 2.0, 2.9, door_u=-1.2)
    door(b, W, D, "F", 3.4, 1.1, 2.4, z0=0.15)  # porta dos apartamentos
    awning(b, W, D, -4.5, 2.2, 3.4, 1.4, 0.5)
    fbox(b, "Letreiro", W, D, "F", -1.15, 0.08, 3.68, 6.0, 0.08, 0.5)
    for k in range(N):
        z = G + FH * k + 0.6
        for u in (-3.2, 0, 3.2):
            # janela alta com balcãozinho francês
            fbox(b, "Vidro", W, D, "F", u, 0.01, z + 1.0, 1.1, 0.04, 2.0)
            frame(b, W, D, "F", u, z, 1.1, 2.0, sill=False)
            fbox(b, "Moldura", W, D, "F", u, 0.04, z + 1.0, 0.05, 0.06, 2.0)
            fbox(b, "Moldura", W, D, "F", u, 0.1, z + 2.25, 1.5, 0.2, 0.12)
            railing(b, W, D, "F", u, z, 1.3, 0.05, 0.25, 0.9)
        for s in ("E", "D"):
            for u in (-3.5, 0.5, 3.5):
                window(b, W, D, s, u, z + 0.4, 1.1, 1.3, shutters=True)
        for u in (-2.5, 2.5):
            window(b, W, D, "T", u, z + 0.4, 1.2, 1.3)
    for s in ("E", "D"):
        window(b, W, D, s, 3.5, 1.8, 1.0, 0.8, m="Aluminio")
    ob = b.finish()
    reg(ob, ["commercial", "retail", "apartments", "yes"], W, D, H + 0.8, 3, "Comércio no térreo com dois andares de moradia")
    return ob


def predio_galpao():
    W, D, H = 18.0, 28.0, 7.0
    b = B("predio_galpao")
    b.box("Parede", (0, 0, (H - 1) / 2), (W, D, H + 1))
    b.box("Base", (0, 0, 0.25), (W + 0.04, D + 0.04, 2.5))
    R = gable_roof(b, W, D, H, 12, 0.5, ridge="y", m="TelhaMetal", attic="Parede")
    # ondulações da telha metálica
    t = math.tan(math.radians(12))
    for k in (range(-40, 41) if DETALHE else ()):
        x = k * 0.22
        if abs(x) > W / 2 + 0.4:
            continue
        z = H + R - t * abs(x) + 0.17
        b.box("TelhaMetal", (x, 0, z), (0.05, D + 1.0, 0.04))
    # portão de enrolar com ripas
    fbox(b, "Metal", W, D, "F", 0, 0.02, 2.6, 6.2, 0.04, 5.2)
    for k in range(26 if DETALHE else 0):
        fbox(b, "Aluminio", W, D, "F", 0, 0.05, 0.1 + k * 0.2, 6.0, 0.04, 0.1)
    fbox(b, "Metal", W, D, "F", 0, 0.25, 5.45, 6.6, 0.5, 0.5)
    for sg in (-1, 1):
        fbox(b, "Base", W, D, "F", sg * 3.25, 0.1, 2.6, 0.25, 0.2, 5.2)
    door(b, W, D, "F", -6.0, 1.0, 2.2, z0=0.0, m="Metal")
    fbox(b, "Letreiro", W, D, "F", 0, 0.06, 6.4, 8.0, 0.08, 0.9)
    # faixa de janelas altas nas laterais
    for s in ("E", "D"):
        for k in range(6):
            u = -11.5 + k * 4.6
            fbox(b, "Vidro", W, D, s, u, 0.01, 5.5, 3.2, 0.04, 0.9)
            frame(b, W, D, s, u, 5.05, 3.2, 0.9, "Metal", sill=False)
            for kk in range(1, 4 if DETALHE else 1):
                fbox(b, "Metal", W, D, s, u - 1.6 + 0.8 * kk, 0.04, 5.5, 0.05, 0.06, 0.9)
    for k in range(-2, 3):  # pilares
        for s in ("E", "D"):
            fbox(b, "Base", W, D, s, k * 6.5, 0.12, H / 2, 0.4, 0.25, H)
    ob = b.finish()
    reg(ob, ["industrial", "warehouse", "commercial"], W, D, H + R, 1, "Galpão com telha metálica, portão de enrolar e janelas altas")
    return ob


# ------------------------------------------------------------------ árvores
def arvore_araucaria():
    random.seed(11)
    b = B("arvore_araucaria")
    Ht = 16.0
    b.cyl("Tronco", (0, 0, -0.3), (0, 0, Ht), 0.38, 0.14, 9)
    # galhos em candelabro: mais longos embaixo, copa achatada em forma de taça
    rings = [(12.2, 4.6, 7), (13.2, 4.4, 7), (14.1, 3.9, 6), (14.9, 3.0, 6), (15.6, 1.9, 5)]
    for ri, (z, L, nb) in enumerate(rings):
        off = random.uniform(0, math.pi)
        for k in range(nb):
            a = off + 2 * math.pi * k / nb + random.uniform(-0.2, 0.2)
            d = Vector((math.cos(a), math.sin(a), 0))
            mid = Vector((0, 0, z)) + d * (L * 0.6) + Vector((0, 0, 0.1))
            tip = Vector((0, 0, z)) + d * L + Vector((0, 0, 0.9 + 0.15 * ri))
            if DETALHE:
                b.cyl("Tronco", (0, 0, z), mid, 0.1, 0.07, 5)
                b.cyl("Tronco", mid, tip, 0.07, 0.04, 5)
                b.blob("FolhaEscura", tip + Vector((0, 0, 0.25)), (1.9, 1.9, 0.6), 1, 0.15)
                b.blob("FolhaEscura", mid + Vector((0, 0, 0.3)), (0.9, 0.9, 0.3), 1, 0.15)
            else:
                b.cyl("Tronco", (0, 0, z), tip, 0.09, 0.05, 3)
                b.blob("FolhaEscura", tip + Vector((0, 0, 0.25)), (2.0, 2.0, 0.6), 0, 0.1)
    b.blob("FolhaEscura", (0, 0, Ht + 0.2), (1.6, 1.6, 0.55), 1 if DETALHE else 0, 0.12)
    ob = b.finish()
    reg(ob, ["arvore"], 9.0, 9.0, 17.0, 0, "Araucária (pinheiro-do-paraná), típica da serra gaúcha")
    return ob


def arvore_comum():
    random.seed(23)
    b = B("arvore_comum")
    b.cyl("Tronco", (0, 0, -0.3), (0, 0, 3.4), 0.28, 0.2, 7)
    for a, L in ((0.3, 1.6), (2.4, 1.5), (4.3, 1.7)):
        b.cyl("Tronco", (0, 0, 2.8), (math.cos(a) * L, math.sin(a) * L, 4.4), 0.14, 0.08, 6)
    blobs = [((0, 0, 5.0), 2.6), ((1.4, 0.5, 4.5), 1.9), ((-1.3, 0.9, 4.6), 1.8),
             ((0.3, -1.4, 4.4), 1.8), ((-0.4, -0.2, 6.3), 1.8), ((0.9, 1.0, 5.9), 1.5)]
    for i, (c, r) in enumerate(blobs):
        b.blob("Folha" if i % 2 == 0 else "FolhaClara", c, (r, r, r * 0.85), 1 if DETALHE else 0, 0.14)
    ob = b.finish()
    reg(ob, ["arvore"], 6.5, 6.5, 8.0, 0, "Árvore de copa redonda para praças e ruas")
    return ob


def arvore_pinheiro():
    random.seed(31)
    b = B("arvore_pinheiro")
    b.cyl("Tronco", (0, 0, -0.3), (0, 0, 2.0), 0.24, 0.2, 7)
    tiers = [(1.6, 2.6, 3.0), (3.4, 2.1, 2.8), (5.0, 1.6, 2.6), (6.5, 1.1, 2.4), (7.8, 0.6, 2.0)]
    for z, r, h in tiers:
        b.cyl("FolhaEscura", (0, 0, z), (0, 0, z + h), r, 0.05, 9)
    ob = b.finish()
    reg(ob, ["arvore"], 5.2, 5.2, 9.8, 0, "Pinheiro cônico")
    return ob


# ------------------------------------------------------------------ execução
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)

FABRICAS = [casa_terrea, casa_sobrado, predio_apartamentos, predio_loja, predio_comercial,
            predio_galpao, arvore_araucaria, arvore_comum, arvore_pinheiro]
models = [f() for f in FABRICAS]
DETALHE, SUFIXO = False, "_lod"
leves = [f() for f in FABRICAS]
for ob in leves:
    ob.hide_render = True

stats = {}
for ob in models + leves:
    for o in bpy.context.scene.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    path = os.path.join(OUT, ob.name + ".glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_yup=True, export_materials="EXPORT")
    stats[ob.name] = {"tris": sum(len(p.vertices) - 2 for p in ob.data.polygons), "kb": round(os.path.getsize(path) / 1024)}

for e in KIT:
    e["triangulos"] = stats[e["id"]]["tris"]
    e["arquivoLeve"] = e["id"] + "_lod.glb"
    e["triangulosLeve"] = stats[e["id"] + "_lod"]["tris"]
with open(os.path.join(OUT, "kit.json"), "w", encoding="utf-8") as f:
    json.dump({"convencoes": "metros; origem no centro da base no chão; frente para +Z (glTF); largura em X",
               "modelos": KIT}, f, ensure_ascii=False, indent=2)

# ------------------------------------------------------------------ cena para as capturas
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x, scene.render.resolution_y = 1600, 1000
scene.render.film_transparent = False
try:
    scene.view_settings.view_transform = "Standard"
except Exception:
    pass
world = bpy.data.worlds.new("Ceu")
scene.world = world
try:
    world.use_nodes = True
except Exception:
    pass
bg = world.node_tree.nodes.get("Background")
if bg:
    bg.inputs["Color"].default_value = (0.55, 0.68, 0.85, 1)
    bg.inputs["Strength"].default_value = 0.55

sun_d = bpy.data.lights.new("Sol", "SUN")
sun_d.energy = 4.5
sun_d.angle = math.radians(2)
sun = bpy.data.objects.new("Sol", sun_d)
sun.rotation_euler = (math.radians(50), 0, math.radians(35))
scene.collection.objects.link(sun)

gm = bpy.data.materials.new("Chao")
try:
    gm.use_nodes = True
except Exception:
    pass
gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.25, 0.38, 0.17, 1)
bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, 0))
ground = bpy.context.active_object
ground.data.materials.append(gm)

cam_d = bpy.data.cameras.new("Cam")
cam = bpy.data.objects.new("Cam", cam_d)
scene.collection.objects.link(cam)
scene.camera = cam
target = bpy.data.objects.new("Alvo", None)
scene.collection.objects.link(target)
tc = cam.constraints.new("TRACK_TO")
tc.target = target
tc.track_axis = "TRACK_NEGATIVE_Z"
tc.up_axis = "UP_Y"


def shoot(path, center, dist, direction=(1.0, -1.5, 0.75), lens=45):
    target.location = center
    d = Vector(direction).normalized()
    cam.location = Vector(center) + d * dist
    cam_d.lens = lens
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


TINTS = [(0.93, 0.86, 0.70), (0.80, 0.86, 0.90), (0.95, 0.93, 0.88), (0.90, 0.80, 0.72), (0.84, 0.88, 0.78), (0.92, 0.91, 0.89)]
for i, ob in enumerate(models[:6]):  # só nas capturas: cores de parede como o jogo vai tingir
    for k, m in enumerate(ob.data.materials):
        if m.name == "Parede":
            m2 = m.copy()
            m2.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*TINTS[i], 1)
            ob.data.materials[k] = m2

for ob in models:
    for o in models:
        o.hide_render = o is not ob
    e = next(k for k in KIT if k["id"] == ob.name)
    size = max(e["largura"], e["profundidade"], e["altura"])
    shoot(os.path.join(PRINTS, ob.name + ".png"), (0, 0, e["altura"] * 0.45), size * 2.4, direction=(1.0, -1.4, 0.5))

# rua de exemplo com todos os modelos lado a lado
x = 0.0
for ob in models:
    ob.hide_render = False
    e = next(k for k in KIT if k["id"] == ob.name)
    w = e["largura"]
    ob.location = (x + w / 2, 0 if not ob.name.startswith("arvore") else -8, 0)
    x += w + 3.0
mid = x / 2
shoot(os.path.join(PRINTS, "kit_cidade.png"), (mid, 0, 5), x * 1.25, direction=(0.0, -1.0, 0.3), lens=40)
shoot(os.path.join(PRINTS, "kit_cidade_rua.png"), (mid * 0.55, 0, 5), 42, direction=(-0.9, -1.0, 0.25), lens=28)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "kit_cidade.blend"))
print("KIT_OK", json.dumps(stats))
