
import bpy, bmesh, math
import np_helpers as H

def build_car(kind, body_hex):
    """Carro popular genérico. Frente = -Y no Blender (vira +Z no glTF)."""
    if kind == 'hatch':
        L, W, wb = 3.90, 1.66, 2.47
        cab_len, cab_y, top_sy, top_shift, roof_len = 2.15, 0.62, 0.74, 0.12, 1.45
    else:
        L, W, wb = 4.45, 1.72, 2.60
        cab_len, cab_y, top_sy, top_shift, roof_len = 2.20, 0.10, 0.60, 0.0, 1.25
    R = 0.30
    body = H.mat("Body_Color", H.hexc(body_hex), 0.32, 0.35)
    glass = H.mat("Glass", (0.02, 0.035, 0.05), 0.05, 0.2)
    plastic = H.mat("Plastic", (0.018, 0.018, 0.018), 0.75)
    chrome = H.mat("Chrome", (0.8, 0.8, 0.8), 0.15, 1.0)
    head = H.mat("Headlight", (0.9, 0.9, 0.85), 0.1, 0.0, emit=(1, 1, 0.9))
    tail = H.mat("Taillight", (0.5, 0.0, 0.0), 0.2, 0.0, emit=(0.6, 0, 0))
    tire = H.mat("Tire", (0.012, 0.012, 0.012), 0.92)
    rim = H.mat("Rim", (0.75, 0.76, 0.78), 0.35, 0.4)
    parts = []
    lower = H.box("lower", (W, L, 0.60), (0, 0, 0.63), body, bevel=0.09)
    bm = bmesh.new(); bm.from_mesh(lower.data)
    for v in bm.verts:
        if v.co.y < -L / 2 + 0.7 and v.co.z > 0.8: v.co.z -= 0.09     # capô caindo para a frente
        if v.co.z < 0.5: v.co.x *= 0.97                               # saia levemente para dentro
        if kind == 'sedan' and v.co.y > L / 2 - 0.55 and v.co.z > 0.8: v.co.z -= 0.04
    bm.to_mesh(lower.data); bm.free()
    parts.append(lower)
    # faixa na cor do carro sob as janelas (linha de cintura)
    parts.append(H.box("belt", (W - 0.02, cab_len + 0.1, 0.06), (0, cab_y, 0.95), body))
    cab = H.box("cabin", (W - 0.14, cab_len, 0.50), (0, cab_y, 1.20), glass)
    H.taper_top(cab, 0.86, top_sy, shift_y=top_shift)
    parts.append(cab)
    parts.append(H.box("roof", (W - 0.34, roof_len, 0.06), (0, cab_y + top_shift, 1.47), body, bevel=0.025))
    # colunas A, B e C (pintadas) dão forma às janelas
    for sx in (-1, 1):
        xx = sx * (W / 2 - 0.13)
        parts.append(H.box("pB", (0.05, 0.09, 0.30), (sx * (W / 2 - 0.12), cab_y - 0.05, 1.10), plastic))
    parts.append(H.box("bumperF", (W + 0.03, 0.16, 0.24), (0, -L / 2 - 0.02, 0.43), plastic, bevel=0.05))
    parts.append(H.box("bumperR", (W + 0.03, 0.16, 0.24), (0, L / 2 + 0.02, 0.43), plastic, bevel=0.05))
    parts.append(H.box("grille", (0.66, 0.04, 0.13), (0, -L / 2 - 0.025, 0.72), plastic))
    parts.append(H.box("plateF", (0.40, 0.02, 0.13), (0, -L / 2 - 0.10, 0.43), chrome))
    parts.append(H.box("plateR", (0.40, 0.02, 0.13), (0, L / 2 + 0.10, 0.62), chrome))
    for sx in (-1, 1):
        parts.append(H.box("headl", (0.36, 0.05, 0.13), (sx * (W / 2 - 0.30), -L / 2 - 0.02, 0.75), head))
        parts.append(H.box("taill", (0.26, 0.05, 0.20), (sx * (W / 2 - 0.20), L / 2 + 0.02, 0.80), tail))
        parts.append(H.box("mirror", (0.15, 0.08, 0.10), (sx * (W / 2 + 0.07), cab_y - cab_len / 2 + 0.28, 1.0), body, bevel=0.02))
        for hy in (-0.25, 0.45):
            parts.append(H.box("handle", (0.02, 0.13, 0.03), (sx * (W / 2 + 0.005), cab_y + hy, 0.86), chrome))
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(H.cyl("arch", R + 0.07, 0.05, (sx * (W / 2 - 0.005), sy * wb / 2, R + 0.02), plastic, rot=(0, math.pi / 2, 0), verts=16))
    H.join(parts, "carroceria")
    for name, sx, sy in (("wheel_fl", 1, -1), ("wheel_fr", -1, -1), ("wheel_rl", 1, 1), ("wheel_rr", -1, 1)):
        x, y = sx * (W / 2 - 0.15), sy * wb / 2
        t = H.cyl(name + "_t", R, 0.19, (x, y, R), tire, rot=(0, math.pi / 2, 0), verts=20)
        r = H.cyl(name + "_r", R * 0.64, 0.205, (x, y, R), rim, rot=(0, math.pi / 2, 0), verts=12)
        hub = H.cyl(name + "_h", R * 0.16, 0.215, (x, y, R), chrome, rot=(0, math.pi / 2, 0), verts=8)
        w = H.join([t, r, hub], name)
        H.set_origin(w, (x, y, R))
    return {"L": L, "W": W, "wb": wb, "R": R}
