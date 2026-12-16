
import bpy, bmesh, math
import np_helpers as H

def gable_roof(name, W, L, z0, rise, m, overhang=0.4, thick=0.15):
    """Telhado de duas águas com cumeeira ao longo de Y."""
    hw, hl = W / 2 + overhang, L / 2 + overhang
    verts = [(-hw, -hl, z0), (hw, -hl, z0), (hw, hl, z0), (-hw, hl, z0), (0, -hl, z0 + rise), (0, hl, z0 + rise)]
    faces = [(0, 1, 4), (3, 5, 2), (0, 4, 5, 3), (1, 2, 5, 4), (0, 3, 2, 1)]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(m)
    sol = o.modifiers.new("s", "SOLIDIFY"); sol.thickness = thick
    bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="s")
    return o

def gable_wall(name, W, y, z0, rise, m, thick=0.3):
    """Oitão triangular (parede da ponta do telhado)."""
    verts = [(-W / 2, y, z0), (W / 2, y, z0), (0, y, z0 + rise)]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], [(0, 1, 2)]); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(m)
    sol = o.modifiers.new("s", "SOLIDIFY"); sol.thickness = thick; sol.offset = 0
    bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="s")
    return o

def windows_on_wall(parts, axis, fixed, span, z_list, step, size, glass, frame, normal_sign, skip=lambda t: False):
    """Janelas numa parede: axis 'x' = parede paralela a X (em y=fixed)."""
    n = max(1, int(span // step))
    start = -(n - 1) * step / 2
    for z in z_list:
        for k in range(n):
            t = start + k * step
            if skip(t): continue
            w, h = size
            if axis == 'x':
                parts.append(H.box("fr", (w + 0.16, 0.06, h + 0.16), (t, fixed + normal_sign * 0.02, z), frame))
                parts.append(H.box("gl", (w, 0.06, h), (t, fixed + normal_sign * 0.05, z), glass))
            else:
                parts.append(H.box("fr", (0.06, w + 0.16, h + 0.16), (fixed + normal_sign * 0.02, t, z), frame))
                parts.append(H.box("gl", (0.06, w, h), (fixed + normal_sign * 0.05, t, z), glass))

# ------------------------------------------------------------------ igreja
def igreja():
    white = H.mat("Parede_Branca", (0.86, 0.85, 0.82), 0.85)
    roof = H.mat("Telhado_Escuro", H.hexc(0x5a2e22), 0.7)
    slate = H.mat("Torre_Ardosia", H.hexc(0x3c4148), 0.5, 0.2)
    glass = H.mat("Vitral", H.hexc(0x2c4466), 0.15, 0.1, emit=(0.05, 0.08, 0.15))
    wood = H.mat("Madeira_Porta", H.hexc(0x4a2c1a), 0.6)
    trim = H.mat("Friso", (0.7, 0.68, 0.64), 0.7)
    gold = H.mat("Cruz", (0.8, 0.65, 0.25), 0.3, 0.9)
    W, L, Hn = 12.0, 22.0, 9.0
    parts = [H.box("nave", (W, L, Hn), (0, 1.0, Hn / 2), white)]
    parts.append(H.box("base", (W + 0.3, L + 0.3, 0.6), (0, 1.0, 0.3), trim))
    parts.append(gable_roof("roof", W, L, Hn, 5.5, roof, overhang=0.5))
    for y in (1.0 - L / 2, 1.0 + L / 2): parts.append(gable_wall("oitao", W, y, Hn, 5.5, white))
    # janelas altas em arco (aproximadas por janela alta + "arco")
    for sx in (-1, 1):
        for k in range(5):
            y = 1.0 - L / 2 + 3.5 + k * 3.8
            parts.append(H.box("gl", (0.08, 1.3, 3.6), (sx * (W / 2 + 0.03), y, 4.6), glass))
            parts.append(H.cyl("arc", 0.65, 0.08, (sx * (W / 2 + 0.03), y, 6.4), glass, rot=(0, math.pi / 2, 0), verts=12))
            parts.append(H.box("sill", (0.2, 1.6, 0.15), (sx * (W / 2 + 0.08), y, 2.7), trim))
    # torre na frente (-Y)
    T = 5.0; ty = 1.0 - L / 2 - T / 2 + 0.5
    parts.append(H.box("torre", (T, T, 21.0), (0, ty, 10.5), white))
    parts.append(H.box("cornija", (T + 0.4, T + 0.4, 0.4), (0, ty, 21.0), trim))
    parts.append(H.cyl("pinaculo", T * 0.72, 10.0, (0, ty, 26.2), slate, verts=8, r2=0.05))
    parts.append(H.box("cruzV", (0.12, 0.12, 1.8), (0, ty, 32.0), gold))
    parts.append(H.box("cruzH", (0.9, 0.12, 0.12), (0, ty, 32.3), gold))
    # sinos (aberturas) e relógio
    for sx, sy, rx in ((0, -1, 0), (0, 1, 0), (-1, 0, 1), (1, 0, 1)):
        loc = (sx * (T / 2 + 0.03), ty + sy * (T / 2 + 0.03), 18.0)
        size = (0.08, 1.2, 2.2) if rx else (1.2, 0.08, 2.2)
        parts.append(H.box("sino", size, loc, glass))
    parts.append(H.cyl("relogio", 0.9, 0.1, (0, ty - T / 2 - 0.05, 14.5), trim, rot=(math.pi / 2, 0, 0), verts=20))
    # porta
    parts.append(H.box("porta", (1.8, 0.12, 3.2), (0, ty - T / 2 - 0.05, 1.6), wood))
    parts.append(H.cyl("portaArc", 0.9, 0.12, (0, ty - T / 2 - 0.05, 3.2), wood, rot=(math.pi / 2, 0, 0), verts=12))
    parts.append(H.box("degrau", (4.0, 1.2, 0.3), (0, ty - T / 2 - 0.6, 0.15), trim))
    H.join(parts, "igreja")
    return {"largura": W, "comprimento": L + T - 0.5}

# ------------------------------------------------------------------ prefeitura
def prefeitura():
    wall = H.mat("Parede_Creme", H.hexc(0xe9dcbc), 0.85)
    roof = H.mat("Telhado_Barro", H.hexc(0x9b4a2f), 0.7)
    trim = H.mat("Friso", (0.92, 0.91, 0.88), 0.7)
    glass = H.mat("Vidro", H.hexc(0x2f3e4c), 0.1, 0.2)
    wood = H.mat("Madeira_Porta", H.hexc(0x4a2c1a), 0.6)
    pole = H.mat("Mastro", (0.8, 0.8, 0.8), 0.3, 0.8)
    flagBR = H.mat("Bandeira_Verde", H.hexc(0x1f8a3a), 0.8)
    flagRS = H.mat("Bandeira_Vermelha", H.hexc(0xb3202a), 0.8)
    W, L, Hh = 26.0, 13.0, 8.0   # frente ao longo de X, fundo em Y; frente em -Y
    parts = [H.box("corpo", (W, L, Hh), (0, 0, Hh / 2), wall)]
    parts.append(H.box("base", (W + 0.3, L + 0.3, 0.7), (0, 0, 0.35), trim))
    parts.append(H.box("friso", (W + 0.4, L + 0.4, 0.35), (0, 0, Hh), trim))
    parts.append(H.box("cinta", (W + 0.1, L + 0.1, 0.2), (0, 0, 4.0), trim))
    # telhado de 4 águas (pirâmide alongada)
    r = parts.append(H.box("telhado", (W + 0.8, L + 0.8, 3.0), (0, 0, Hh + 1.6), roof))
    o = parts[-1]
    bm = bmesh.new(); bm.from_mesh(o.data)
    for v in bm.verts:
        if v.co.z > Hh + 1.5: v.co.x *= 0.62; v.co.y *= 0.05
    bm.to_mesh(o.data); bm.free()
    # bloco central avançado com frontão
    parts.append(H.box("central", (8.0, 2.0, Hh + 1.2), (0, -L / 2 - 0.9, (Hh + 1.2) / 2), wall))
    parts.append(gable_wall("frontao", 8.6, -L / 2 - 1.95, Hh + 1.2, 2.2, trim, thick=0.4))
    for x in (-3.0, -1.0, 1.0, 3.0):
        parts.append(H.cyl("coluna", 0.28, 4.0, (x, -L / 2 - 2.3, 2.0 + 0.7), trim, verts=12))
    parts.append(H.box("varanda", (8.0, 1.2, 0.3), (0, -L / 2 - 2.4, 4.85), trim))
    parts.append(H.box("porta", (2.2, 0.12, 3.0), (0, -L / 2 - 1.96, 2.2), wood))
    parts.append(H.box("escada", (7.0, 2.0, 0.7), (0, -L / 2 - 3.2, 0.35), trim))
    windows_on_wall(parts, 'x', -L / 2, W, (2.4, 6.0), 2.6, (1.1, 1.8), glass, trim, -1, skip=lambda t: abs(t) < 4.5)
    windows_on_wall(parts, 'x', L / 2, W, (2.4, 6.0), 2.6, (1.1, 1.8), glass, trim, 1)
    windows_on_wall(parts, 'y', W / 2, L, (2.4, 6.0), 2.6, (1.1, 1.8), glass, trim, 1)
    windows_on_wall(parts, 'y', -W / 2, L, (2.4, 6.0), 2.6, (1.1, 1.8), glass, trim, -1)
    # mastros com bandeiras (Brasil, RS, município)
    for i, (x, fm) in enumerate(((-7.0, flagBR), (-5.5, flagRS), (5.5, flagBR))):
        parts.append(H.cyl("mastro", 0.06, 9.0, (x, -L / 2 - 5.0, 4.5), pole, verts=8))
        parts.append(H.box("bandeira", (1.4, 0.03, 0.95), (x + 0.75, -L / 2 - 5.0, 8.4), fm))
    H.join(parts, "prefeitura")
    return {"largura": W, "comprimento": L + 4.5}

# ------------------------------------------------------------------ labirinto verde
def labirinto(diam=28.0):
    hedge = H.mat("Cerca_Viva", H.hexc(0x2f5a26), 0.95)
    path = H.mat("Saibro", H.hexc(0xb59a72), 1.0)
    wood = H.mat("Madeira_Clara", H.hexc(0x8a6a48), 0.7)
    roofm = H.mat("Telhado_Escuro", H.hexc(0x5a2e22), 0.7)
    parts = [H.cyl("chao", diam / 2 + 0.5, 0.1, (0, 0, 0.05), path, verts=48)]
    rings = [13.5, 11.0, 8.5, 6.0, 3.6]
    import random; rnd = random.Random(7)
    for i, rr in enumerate(rings):
        gap_a = rnd.uniform(0, 2 * math.pi)
        segs = max(16, int(rr * 3.2))
        for k in range(segs):
            a0 = 2 * math.pi * k / segs; a1 = 2 * math.pi * (k + 1) / segs
            am = (a0 + a1) / 2
            # abertura de ~1,6 m em cada anel, em posição diferente
            if abs(math.atan2(math.sin(am - gap_a), math.cos(am - gap_a))) < 1.6 / rr: continue
            # paredes radiais entre anéis criam o labirinto
            seg_len = 2 * rr * math.sin((a1 - a0) / 2) + 0.12
            parts.append(H.box("sebe", (seg_len, 0.8, 1.7), (rr * math.cos(am), rr * math.sin(am), 0.85), hedge, rot=(0, 0, am + math.pi / 2)))
        if i < len(rings) - 1:
            for k in range(3):
                a = gap_a + math.pi / 2 + k * 2.1
                r0, r1 = rings[i + 1], rr
                mid = (r0 + r1) / 2
                parts.append(H.box("sebeR", (0.8, r1 - r0, 1.7), (mid * math.cos(a), mid * math.sin(a), 0.85), hedge, rot=(0, 0, a - math.pi / 2)))
    # caramanchão no centro
    for k in range(6):
        a = k * math.pi / 3
        parts.append(H.cyl("pilar", 0.1, 2.6, (1.6 * math.cos(a), 1.6 * math.sin(a), 1.3), wood, verts=8))
    parts.append(H.cyl("telhadinho", 2.3, 1.4, (0, 0, 3.3), roofm, verts=6, r2=0.05))
    H.join(parts, "labirinto")
    return {"diametro": diam + 1.0}

# ------------------------------------------------------------------ casa enxaimel
def enxaimel(variant='a'):
    white = H.mat("Reboco_Branco", (0.88, 0.86, 0.80), 0.9)
    timber = H.mat("Enxaimel", H.hexc(0x3b2416), 0.7)
    roof = H.mat("Telhado_Barro", H.hexc(0x9b4a2f), 0.7)
    glass = H.mat("Vidro", H.hexc(0x2f3e4c), 0.1, 0.2)
    shutter = H.mat("Janela_Verde", H.hexc(0x2f5a3a), 0.6)
    stone = H.mat("Pedra", H.hexc(0x8a8478), 0.95)
    floors = 1 if variant == 'a' else 2
    W, L, FH = (7.0, 9.0, 3.0) if variant == 'a' else (8.0, 11.0, 2.9)
    Hw = floors * FH + 0.6
    parts = [H.box("embasamento", (W + 0.2, L + 0.2, 0.6), (0, 0, 0.3), stone)]
    parts.append(H.box("paredes", (W, L, Hw - 0.6), (0, 0, 0.6 + (Hw - 0.6) / 2), white))
    rise = W * 0.75  # telhado bem inclinado, típico alemão
    parts.append(gable_roof("telhado", W, L, Hw, rise, roof, overhang=0.6, thick=0.18))
    for y in (-L / 2, L / 2): parts.append(gable_wall("oitao", W, y, Hw, rise, white, thick=0.25))
    t = 0.18
    # vigas do enxaimel: cantos, horizontais por andar e diagonais
    def frame_wall(axis, fixed, span, sign):
        n = int(span // 1.5)
        xs = [-span / 2 + span * k / n for k in range(n + 1)]
        for x in xs:
            loc = (x, fixed + sign * 0.03, Hw / 2 + 0.3) if axis == 'x' else (fixed + sign * 0.03, x, Hw / 2 + 0.3)
            size = (t, 0.08, Hw - 0.6) if axis == 'x' else (0.08, t, Hw - 0.6)
            parts.append(H.box("viga", size, loc, timber))
        for f in range(floors + 1):
            z = 0.6 + f * FH if f < floors else Hw
            loc = (0, fixed + sign * 0.03, z) if axis == 'x' else (fixed + sign * 0.03, 0, z)
            size = (span, 0.08, t) if axis == 'x' else (0.08, span, t)
            parts.append(H.box("travessa", size, loc, timber))
        for f in range(floors):
            for k in range(0, n, 2):
                x0 = xs[k]; x1 = xs[min(k + 1, n)]
                cx = (x0 + x1) / 2; z0 = 0.6 + f * FH; cz = z0 + FH / 2
                ang = math.atan2(FH, x1 - x0)
                ln = math.hypot(FH, x1 - x0)
                if axis == 'x':
                    parts.append(H.box("diag", (ln, 0.08, t * 0.8), (cx, fixed + sign * 0.035, cz), timber, rot=(0, -ang * (1 if k % 4 == 0 else -1), 0)))
                else:
                    parts.append(H.box("diag", (0.08, ln, t * 0.8), (fixed + sign * 0.035, cx, cz), timber, rot=(ang * (1 if k % 4 == 0 else -1), 0, 0)))
    frame_wall('x', -L / 2, W, -1); frame_wall('x', L / 2, W, 1)
    frame_wall('y', -W / 2, L, -1); frame_wall('y', W / 2, L, 1)
    # janelas com venezianas verdes
    for f in range(floors):
        z = 0.6 + f * FH + 1.5
        for y in (-L / 4, L / 4):
            for sx in (-1, 1):
                parts.append(H.box("gl", (0.08, 0.9, 1.1), (sx * (W / 2 + 0.06), y, z), glass))
                for so in (-1, 1):
                    parts.append(H.box("vz", (0.06, 0.42, 1.15), (sx * (W / 2 + 0.07), y + so * 0.7, z), shutter))
    parts.append(H.box("porta", (1.1, 0.1, 2.1), (0, -L / 2 - 0.06, 1.65), timber))
    parts.append(H.box("janelaF", (0.9, 0.08, 1.0), (-W / 4 - 0.4, -L / 2 - 0.06, 2.0 if floors == 1 else 4.6), glass))
    parts.append(H.box("janelaF2", (0.9, 0.08, 1.0), (W / 4 + 0.4, -L / 2 - 0.06, 2.0 if floors == 1 else 4.6), glass))
    H.join(parts, "casa_enxaimel_" + variant)
    return {"largura": W + 1.2, "comprimento": L + 1.2}
