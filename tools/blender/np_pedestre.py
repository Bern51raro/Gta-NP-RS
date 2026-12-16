"""Pedestre genérico com esqueleto e animações (Idle, Walk, Run).

Frente = -Y no Blender (vira +Z no glTF). Esquerda do personagem = +X.
Cada parte do corpo é rígida e segue um osso só (peso 1), o que basta para
um estilo low-poly e deixa o arquivo pequeno. As cores de pele, camisa, calça,
sapato e cabelo são trocadas no jogo, por pedestre.
"""
import bpy, bmesh, math, os
from mathutils import Vector
import np_helpers as H

FPS = 24

# (nome, cabeça, cauda, pai)
BONES = [
    ("hips", (0, 0, 0.90), (0, 0, 1.02), None),
    ("spine", (0, 0, 1.02), (0, 0, 1.42), "hips"),
    ("neck", (0, 0, 1.42), (0, 0, 1.55), "spine"),
    ("head", (0, 0, 1.55), (0, 0, 1.80), "neck"),
]
for s, x in (("L", 1), ("R", -1)):
    BONES += [
        (f"upperarm.{s}", (x * 0.205, 0, 1.40), (x * 0.225, 0, 1.13), "spine"),
        (f"forearm.{s}", (x * 0.225, 0, 1.13), (x * 0.235, 0, 0.88), f"upperarm.{s}"),
        (f"hand.{s}", (x * 0.235, 0, 0.88), (x * 0.24, 0, 0.77), f"forearm.{s}"),
        (f"thigh.{s}", (x * 0.10, 0, 0.92), (x * 0.10, 0, 0.50), "hips"),
        (f"shin.{s}", (x * 0.10, 0, 0.50), (x * 0.10, 0, 0.09), f"thigh.{s}"),
        (f"foot.{s}", (x * 0.10, 0, 0.09), (x * 0.10, -0.15, 0.03), f"shin.{s}"),
    ]


def limb(name, r0, r1, p0, p1, m, verts=8):
    """Cilindro afunilado de p0 (raio r0) a p1 (raio r1)."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    o = H.cyl(name, r0, d.length, (p0 + p1) / 2, m, verts=verts, r2=r1)
    # o cone nasce apontando para +Z; alinha com o segmento (raio r0 embaixo)
    o.rotation_euler = Vector((0, 0, 1)).rotation_difference(d).to_euler()
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    return o


def bind(o, bone):
    vg = o.vertex_groups.new(name=bone)
    vg.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
    return o


def build_protagonista():
    """O protagonista: jaqueta de couro aberta, camiseta branca, jeans e tênis.
    Mesmo esqueleto dos pedestres, com mais detalhe e cores fixas."""
    pele = H.mat("P_Pele", H.hexc(0xc08a68), 0.65)
    jaqueta = H.mat("P_Jaqueta", H.hexc(0x3b2418), 0.55)
    camiseta = H.mat("P_Camiseta", H.hexc(0xe9e6df), 0.9)
    jeans = H.mat("P_Jeans", H.hexc(0x2f4a6e), 0.85)
    tenis = H.mat("P_Tenis", H.hexc(0xf2f2f2), 0.6)
    sola = H.mat("P_Sola", H.hexc(0x222222), 0.8)
    cabelo = H.mat("P_Cabelo", H.hexc(0x1f1610), 0.85)
    metal = H.mat("P_Metal", H.hexc(0xb8b8b8), 0.3, 0.9)
    olho = H.mat("P_Olho", H.hexc(0x16110d), 0.4)
    parts = []
    for s, x in (("L", 1), ("R", -1)):
        # tênis: cabedal branco e sola escura
        parts.append(bind(H.box(f"tenis{s}", (0.112, 0.28, 0.075), (x * 0.10, -0.05, 0.058), tenis, bevel=0.03), f"foot.{s}"))
        parts.append(bind(H.box(f"sola{s}", (0.118, 0.29, 0.025), (x * 0.10, -0.05, 0.0125), sola, bevel=0.008), f"foot.{s}"))
        parts.append(bind(limb(f"shin{s}", 0.07, 0.056, (x * 0.10, 0, 0.50), (x * 0.10, 0, 0.09), jeans, 12), f"shin.{s}"))
        parts.append(bind(limb(f"barra{s}", 0.062, 0.064, (x * 0.10, 0, 0.16), (x * 0.10, 0, 0.10), jeans, 12), f"shin.{s}"))
        parts.append(bind(limb(f"thigh{s}", 0.092, 0.072, (x * 0.10, 0, 0.96), (x * 0.10, 0, 0.48), jeans, 12), f"thigh.{s}"))
        # manga comprida da jaqueta
        parts.append(bind(limb(f"sleeve{s}", 0.066, 0.056, (x * 0.205, 0, 1.40), (x * 0.226, 0, 1.11), jaqueta, 12), f"upperarm.{s}"))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.07, location=(x * 0.198, 0, 1.40))
        ombro = bpy.context.object; ombro.name = f"ombro{s}"; ombro.scale = (1, 1.05, 0.85)
        bpy.ops.object.transform_apply(scale=True); bpy.ops.object.shade_smooth(); H._assign(ombro, jaqueta)
        parts.append(bind(ombro, f"upperarm.{s}"))
        parts.append(bind(limb(f"fore{s}", 0.055, 0.047, (x * 0.226, 0, 1.14), (x * 0.235, 0, 0.92), jaqueta, 12), f"forearm.{s}"))
        parts.append(bind(limb(f"punho{s}", 0.04, 0.036, (x * 0.235, 0, 0.93), (x * 0.236, 0, 0.88), pele, 10), f"forearm.{s}"))
        hand = H.box(f"hand{s}", (0.052, 0.09, 0.11), (x * 0.238, -0.008, 0.83), pele, bevel=0.022)
        parts.append(bind(hand, f"hand.{s}"))
        parts.append(bind(H.box(f"polegar{s}", (0.022, 0.03, 0.05), (x * 0.232, -0.055, 0.85), pele, bevel=0.008), f"hand.{s}"))
    # quadril com cinto e fivela
    parts.append(bind(H.box("pelvis", (0.35, 0.215, 0.17), (0, 0, 0.955), jeans, bevel=0.045), "hips"))
    parts.append(bind(H.box("cinto", (0.355, 0.222, 0.04), (0, 0, 1.03), sola, bevel=0.01), "hips"))
    parts.append(bind(H.box("fivela", (0.05, 0.012, 0.035), (0, -0.113, 1.03), metal), "hips"))
    # camiseta (aparece na frente) e jaqueta aberta por cima
    shirt = H.box("camiseta", (0.36, 0.21, 0.44), (0, 0, 1.22), camiseta, bevel=0.05)
    jak = H.box("jaqueta", (0.405, 0.235, 0.47), (0, 0.004, 1.225), jaqueta, bevel=0.055)
    for o in (shirt, jak):
        bm = bmesh.new(); bm.from_mesh(o.data)
        for v in bm.verts:
            if v.co.z < 1.1: v.co.x *= 0.9
            if v.co.z > 1.35: v.co.x *= 1.05; v.co.y *= 0.93
        bm.to_mesh(o.data); bm.free()
    # abre a frente da jaqueta: tira a faixa central da face da frente
    bm = bmesh.new(); bm.from_mesh(jak.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0.05, 0, 0), plane_no=(1, 0, 0))
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(-0.05, 0, 0), plane_no=(1, 0, 0))
    bm.faces.ensure_lookup_table()
    kill = [f for f in bm.faces if abs(f.calc_center_median().x) < 0.05 and f.calc_center_median().y < -0.05 and f.normal.y < -0.5]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(jak.data); bm.free()
    parts.append(bind(shirt, "spine"))
    parts.append(bind(jak, "spine"))
    for x in (-1, 1):
        # gola virada e zíper
        parts.append(bind(H.box("gola", (0.1, 0.05, 0.11), (x * 0.085, -0.095, 1.41), jaqueta, rot=(math.radians(18), 0, math.radians(-x * 22)), bevel=0.015), "spine"))
        parts.append(bind(H.box("ziper", (0.008, 0.01, 0.4), (x * 0.052, -0.118, 1.21), metal), "spine"))
        parts.append(bind(H.box("bolso", (0.08, 0.012, 0.012), (x * 0.12, -0.12, 1.1), sola), "spine"))
    parts.append(bind(H.box("gola_costas", (0.24, 0.05, 0.07), (0, 0.09, 1.43), jaqueta, bevel=0.015), "spine"))
    parts.append(bind(limb("neckm", 0.054, 0.05, (0, 0, 1.43), (0, 0, 1.56), pele, 12), "neck"))
    # cabeça com queixo e orelhas
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=1, location=(0, -0.005, 1.655))
    head = bpy.context.object; head.name = "headm"; head.scale = (0.097, 0.11, 0.126)
    bpy.ops.object.transform_apply(scale=True)
    bm = bmesh.new(); bm.from_mesh(head.data)
    for v in bm.verts:
        if v.co.z < 1.62: v.co.x *= 0.88  # queixo mais estreito
    bm.to_mesh(head.data); bm.free()
    bpy.ops.object.shade_smooth()
    H._assign(head, pele)
    parts.append(bind(head, "head"))
    for x in (-1, 1):
        parts.append(bind(H.box("orelha", (0.02, 0.035, 0.055), (x * 0.097, 0.0, 1.66), pele, bevel=0.008), "head"))
        parts.append(bind(H.box("olho", (0.024, 0.008, 0.014), (x * 0.037, -0.105, 1.675), olho), "head"))
        parts.append(bind(H.box("sobrancelha", (0.034, 0.01, 0.009), (x * 0.037, -0.106, 1.697), cabelo), "head"))
    parts.append(bind(H.box("nariz", (0.026, 0.04, 0.045), (0, -0.112, 1.645), pele, bevel=0.008), "head"))
    parts.append(bind(H.box("boca", (0.04, 0.008, 0.008), (0, -0.104, 1.607), H.mat("P_Labio", H.hexc(0x8a5040), 0.6)), "head"))
    # barba curta
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=1, location=(0, -0.01, 1.645))
    barba = bpy.context.object; barba.name = "barba"; barba.scale = (0.1, 0.112, 0.128)
    bpy.ops.object.transform_apply(scale=True)
    bm = bmesh.new(); bm.from_mesh(barba.data)
    kill = [v for v in bm.verts if v.co.z > 1.635 or v.co.y > 0.02 or (v.co.y < -0.06 and v.co.z > 1.615 and abs(v.co.x) < 0.03)]
    bmesh.ops.delete(bm, geom=kill, context='VERTS'); bm.to_mesh(barba.data); bm.free()
    bpy.ops.object.shade_smooth()
    H._assign(barba, H.mat("P_Barba", H.hexc(0x2b1f17), 0.95))
    parts.append(bind(barba, "head"))
    # cabelo com topete
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=1, location=(0, 0.006, 1.68))
    hair = bpy.context.object; hair.name = "hair"; hair.scale = (0.105, 0.12, 0.125)
    bpy.ops.object.transform_apply(scale=True)
    bm = bmesh.new(); bm.from_mesh(hair.data)
    for v in bm.verts:
        if v.co.y < -0.04 and v.co.z > 1.72: v.co.z += 0.025  # topete
    kill = [v for v in bm.verts if v.co.z < 1.625 or (v.co.y < -0.07 and v.co.z < 1.71) or (abs(v.co.x) > 0.085 and v.co.z < 1.66 and v.co.y < 0.02)]
    bmesh.ops.delete(bm, geom=kill, context='VERTS'); bm.to_mesh(hair.data); bm.free()
    bpy.ops.object.shade_smooth()
    H._assign(hair, cabelo)
    parts.append(bind(hair, "head"))
    # relógio no pulso esquerdo
    parts.append(bind(H.box("relogio", (0.05, 0.05, 0.03), (0.236, -0.01, 0.905), metal, bevel=0.008), "forearm.L"))
    return H.join(parts, "protagonista")


def build_body(variant='civil'):
    if variant == 'protagonista':
        return build_protagonista()
    pele = H.mat("Pele", H.hexc(0xc89a7a), 0.7)
    camisa = H.mat("Camisa", H.hexc(0x3f6fa8), 0.85)
    calca = H.mat("Calca", H.hexc(0x2d3442), 0.85)
    sapato = H.mat("Sapato", H.hexc(0x2a211c), 0.6)
    cabelo = H.mat("Cabelo", H.hexc(0x3a2a1e), 0.9)
    parts = []
    for s, x in (("L", 1), ("R", -1)):
        sh = H.box(f"shoe{s}", (0.11, 0.27, 0.085), (x * 0.10, -0.045, 0.045), sapato, bevel=0.025)
        parts.append(bind(sh, f"foot.{s}"))
        parts.append(bind(limb(f"shin{s}", 0.068, 0.052, (x * 0.10, 0, 0.50), (x * 0.10, 0, 0.08), calca), f"shin.{s}"))
        parts.append(bind(limb(f"thigh{s}", 0.088, 0.07, (x * 0.10, 0, 0.95), (x * 0.10, 0, 0.48), calca), f"thigh.{s}"))
        # manga curta na cor da camisa, antebraço e mão de pele
        parts.append(bind(limb(f"sleeve{s}", 0.062, 0.052, (x * 0.205, 0, 1.43), (x * 0.218, 0, 1.22), camisa), f"upperarm.{s}"))
        parts.append(bind(limb(f"arm{s}", 0.046, 0.042, (x * 0.218, 0, 1.24), (x * 0.225, 0, 1.12), pele), f"upperarm.{s}"))
        parts.append(bind(limb(f"fore{s}", 0.043, 0.034, (x * 0.225, 0, 1.13), (x * 0.235, 0, 0.89), pele), f"forearm.{s}"))
        parts.append(bind(H.box(f"hand{s}", (0.05, 0.085, 0.12), (x * 0.238, -0.005, 0.83), pele, bevel=0.02), f"hand.{s}"))
    parts.append(bind(H.box("pelvis", (0.34, 0.21, 0.17), (0, 0, 0.955), calca, bevel=0.04), "hips"))
    torso = H.box("torso", (0.38, 0.22, 0.46), (0, 0, 1.22), camisa, bevel=0.05)
    bm = bmesh.new(); bm.from_mesh(torso.data)
    for v in bm.verts:
        if v.co.z < 1.1: v.co.x *= 0.88                  # cintura mais fina
        if v.co.z > 1.35: v.co.x *= 1.04; v.co.y *= 0.92  # ombros
    bm.to_mesh(torso.data); bm.free()
    parts.append(bind(torso, "spine"))
    parts.append(bind(limb("neckm", 0.052, 0.048, (0, 0, 1.43), (0, 0, 1.56), pele), "neck"))
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1, location=(0, -0.005, 1.655))
    head = bpy.context.object; head.name = "headm"; head.scale = (0.098, 0.112, 0.125)
    bpy.ops.object.transform_apply(scale=True); H._assign(head, pele)
    parts.append(bind(head, "head"))
    # cabelo: calota um pouco maior, cortada na frente e embaixo
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1, location=(0, 0.008, 1.672))
    hair = bpy.context.object; hair.name = "hair"; hair.scale = (0.106, 0.12, 0.125)
    bpy.ops.object.transform_apply(scale=True)
    bm = bmesh.new(); bm.from_mesh(hair.data)
    kill = [v for v in bm.verts if v.co.z < 1.635 or (v.co.y < -0.06 and v.co.z < 1.70)]
    bmesh.ops.delete(bm, geom=kill, context='VERTS'); bm.to_mesh(hair.data); bm.free()
    H._assign(hair, cabelo)
    parts.append(bind(hair, "head"))
    parts.append(bind(H.box("nose", (0.03, 0.04, 0.045), (0, -0.112, 1.645), pele), "head"))
    for x in (-0.038, 0.038):
        parts.append(bind(H.box("eye", (0.022, 0.01, 0.016), (x, -0.104, 1.675), cabelo), "head"))
    if variant == 'policial':
        quepe = H.mat("Quepe", H.hexc(0x1d2a44), 0.7)
        cinto = H.mat("Cinto", H.hexc(0x151515), 0.5)
        dist = H.mat("Distintivo", H.hexc(0xd8b040), 0.3, 0.8)
        cap = H.cyl("cap", 0.118, 0.07, (0, 0.005, 1.765), quepe, verts=12, r2=0.125)
        parts.append(bind(cap, "head"))
        parts.append(bind(H.cyl("capband", 0.112, 0.04, (0, 0.005, 1.72), cinto, verts=12), "head"))
        visor = H.box("visor", (0.17, 0.09, 0.015), (0, -0.115, 1.715), cinto, rot=(math.radians(-12), 0, 0))
        parts.append(bind(visor, "head"))
        parts.append(bind(H.box("belt", (0.36, 0.225, 0.06), (0, 0, 1.03), cinto), "hips"))
        parts.append(bind(H.box("holster", (0.06, 0.1, 0.16), (-0.2, 0.02, 0.97), cinto), "hips"))
        parts.append(bind(H.box("badge", (0.05, 0.01, 0.06), (0.09, -0.115, 1.36), dist), "spine"))
        for x in (-1, 1):
            parts.append(bind(H.box("epaulet", (0.09, 0.12, 0.012), (x * 0.17, 0, 1.455), quepe), "spine"))
    body = H.join(parts, "pedestre")
    return body


def build_armature():
    bpy.ops.object.armature_add(location=(0, 0, 0))
    arm = bpy.context.object; arm.name = "rig"; arm.data.name = "rig"
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.data.edit_bones
    for b in list(eb): eb.remove(b)
    for name, head, tail, parent in BONES:
        b = eb.new(name); b.head = head; b.tail = tail; b.roll = 0
        if parent: b.parent = eb[parent]; b.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in arm.pose.bones: pb.rotation_mode = 'XYZ'
    return arm


def key_action(arm, name, frames, poses):
    """poses: {frame: {osso: (rx, ry, rz) em graus | ('loc', (x,y,z))}}"""
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data_create()
    arm.animation_data.action = act
    for pb in arm.pose.bones:
        pb.rotation_euler = (0, 0, 0); pb.location = (0, 0, 0)
    for f, pose in sorted(poses.items()):
        for pb in arm.pose.bones:
            r = pose.get(pb.name, (0, 0, 0))
            pb.rotation_euler = tuple(math.radians(a) for a in r)
            pb.keyframe_insert("rotation_euler", frame=f)
            pb.location = pose.get(pb.name + "@loc", (0, 0, 0))
            pb.keyframe_insert("location", frame=f)
    track = arm.animation_data.nla_tracks.new(); track.name = name
    track.strips.new(name, 0, act)
    arm.animation_data.action = None
    return act


def cycle(n, fn):
    """n chaves igualmente espaçadas em um ciclo; fn(t em 0..1) -> pose."""
    return {round(i * FPS_CYCLE[0] / n): fn(i / n) for i in range(n + 1)}


FPS_CYCLE = [24]
# sinal da rotação em X que leva o braço para a frente (conferido na renderização)
AIM_SIGN = -1


def gait(t, amp_thigh, knee_swing, knee_base, amp_arm, elbow, lean, bob):
    """Ciclo de passada. Rotação +X leva o membro para trás (conferido na renderização)."""
    s = math.sin(2 * math.pi * t)
    c = math.cos(2 * math.pi * t)
    # o joelho dobra quando a perna volta de trás para a frente (fase de balanço)
    kneeL = knee_base + knee_swing * max(0.0, -c)
    kneeR = knee_base + knee_swing * max(0.0, c)
    return {
        "thigh.L": (amp_thigh * s, 0, 0), "thigh.R": (-amp_thigh * s, 0, 0),
        "shin.L": (kneeL, 0, 0), "shin.R": (kneeR, 0, 0),
        "foot.L": (-kneeL * 0.3, 0, 0), "foot.R": (-kneeR * 0.3, 0, 0),
        "upperarm.L": (-amp_arm * s, 0, 4), "upperarm.R": (amp_arm * s, 0, -4),
        "forearm.L": (-elbow, 0, 0), "forearm.R": (-elbow, 0, 0),
        "spine": (-lean, 3 * s, 0), "neck": (lean * 0.6, 0, 0),
        "hips@loc": (0, bob * abs(c), 0),
    }


def build_animations(arm):
    FPS_CYCLE[0] = 24      # passo de caminhada: 1 s por ciclo
    key_action(arm, "Walk", 24, cycle(8, lambda t: gait(t, 24, 40, 4, 18, 14, 3, 0.025)))
    FPS_CYCLE[0] = 16      # corrida: 0,66 s por ciclo
    key_action(arm, "Run", 16, cycle(8, lambda t: gait(t, 46, 85, 12, 42, 80, 12, 0.05)))
    FPS_CYCLE[0] = 48      # parado, respirando
    key_action(arm, "Idle", 48, cycle(4, lambda t: {
        "spine": (1.5 * math.sin(2 * math.pi * t), 0, 0),
        "upperarm.L": (0, 0, 5 + 1.2 * math.sin(2 * math.pi * t)), "upperarm.R": (0, 0, -5 - 1.2 * math.sin(2 * math.pi * t)),
        "forearm.L": (-8, 0, 0), "forearm.R": (-8, 0, 0), "head": (2 * math.sin(2 * math.pi * t + 1), 0, 0),
    }))
    # mirando com a pistola (braço direito esticado à frente, esquerdo apoiando)
    FPS_CYCLE[0] = 24
    key_action(arm, "Aim", 24, cycle(2, lambda t: {
        "upperarm.R": (AIM_SIGN * 85, 0, -12), "forearm.R": (0, 0, 0), "hand.R": (0, 0, 0),
        "upperarm.L": (AIM_SIGN * 75, 0, 28), "forearm.L": (AIM_SIGN * 25, 0, 0),
        "spine": (0, -8, 0), "head": (0, 8, 0),
        "thigh.L": (-8, 0, 0), "thigh.R": (6, 0, 0), "shin.R": (6, 0, 0),
    }))
    # rendido: mãos para o alto
    key_action(arm, "Rendido", 24, cycle(2, lambda t: {
        "upperarm.L": (AIM_SIGN * 160, 0, 15), "upperarm.R": (AIM_SIGN * 160, 0, -15),
        "forearm.L": (AIM_SIGN * 20, 0, 0), "forearm.R": (AIM_SIGN * 20, 0, 0),
        "head": (-5, 0, 0),
    }))


def build(variant='civil'):
    H.reset()
    for a in list(bpy.data.actions): bpy.data.actions.remove(a)
    for a in list(bpy.data.armatures):
        if a.users == 0: bpy.data.armatures.remove(a)
    sc = bpy.context.scene
    sc.render.fps = FPS
    body = build_body(variant)
    arm = build_armature()
    body.parent = arm
    mod = body.modifiers.new("rig", 'ARMATURE'); mod.object = arm
    build_animations(arm)
    return body, arm


def export(name="pedestre"):
    """Exporta corpo + esqueleto + animações."""
    path = os.path.join(H.OUT, name + ".glb")
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects:
        if o.type in ('MESH', 'ARMATURE'): o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, use_active_scene=True,
                              export_yup=True, export_animations=True, export_animation_mode='ACTIONS',
                              export_force_sampling=True, export_skins=True, export_def_bones=False)
    return path
