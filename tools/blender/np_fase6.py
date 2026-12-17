"""Modelos da fase 6: loja de armas (interior), oficina e esconderijo.

Convenções: frente = -Y no Blender (+Z no jogo), metros, origem no chão.
Pontos usados pelo jogo são empties com nome.
"""
import bpy, math
import np_helpers as H
from np_fase4 import empty, text, room, ceiling_lights


def _rampa(name, x, w, y0, y1, z0, z1, m, esp=0.3):
    """Laje inclinada cuja face de cima vai de (y0, z0) a (y1, z1)."""
    L = math.hypot(y1 - y0, z1 - z0)
    ang = math.atan2(z1 - z0, y1 - y0)
    cy, cz = (y0 + y1) / 2, (z0 + z1) / 2
    # centro da laje fica "esp/2" abaixo da face de cima
    nx, nz = -math.sin(ang), math.cos(ang)
    o = H.box(name, (w, L, esp), (x, cy - nx * esp / 2, cz - nz * esp / 2), m, rot=(ang, 0, 0))
    return o


# ------------------------------------------------------------------ loja de armas
def _pistola_silhueta(p, x, y, z, m, s=1.0, rot=0.0):
    p.append(H.box("pist_corpo", (0.2 * s, 0.03, 0.05 * s), (x, y, z), m, rot=(0, rot, 0)))
    p.append(H.box("pist_cabo", (0.05 * s, 0.03, 0.11 * s), (x - 0.06 * s, y, z - 0.07 * s), m, rot=(0, rot + 0.25, 0)))


def _fuzil_silhueta(p, x, y, z, m, mad, s=1.0):
    p.append(H.box("fuz_corpo", (0.55 * s, 0.04, 0.07 * s), (x, y, z), m))
    p.append(H.box("fuz_cano", (0.35 * s, 0.03, 0.025 * s), (x + 0.42 * s, y, z + 0.01), m))
    p.append(H.box("fuz_coronha", (0.25 * s, 0.04, 0.1 * s), (x - 0.38 * s, y, z - 0.02), mad))
    p.append(H.box("fuz_pente", (0.05 * s, 0.035, 0.14 * s), (x + 0.05 * s, y, z - 0.09 * s), m, rot=(0, 0.2, 0)))


def armaria():
    H.reset()
    W, D, Hh = 10.0, 8.0, 3.2
    piso = H.mat("Piso_Armaria", H.hexc(0x4a4845), 0.7)
    parede = H.mat("Parede_Armaria", H.hexc(0x5d6450), 0.9)
    parede2 = H.mat("Parede_Tijolo", H.hexc(0x8a4b36), 0.95)
    teto = H.mat("Teto", H.hexc(0xe8e8e8), 0.9)
    vidro = H.mat("Vidro", H.hexc(0x8fb4c8), 0.05, 0.1, alpha=0.35)
    quadro = H.mat("Quadro", H.hexc(0x2b2d31), 0.5, 0.5)
    luz = H.mat("Luz_Teto", (1, 1, 1), 0.5, 0.0, emit=(1, 1, 0.95))
    madeira = H.mat("Madeira_Balcao", H.hexc(0x6b4426), 0.6)
    tampo = H.mat("Tampo_Vidro", H.hexc(0xbfe0ee), 0.05, 0.0, alpha=0.4)
    metal = H.mat("Metal_Arma", H.hexc(0x2a2c30), 0.35, 0.8)
    mad_arma = H.mat("Madeira_Arma", H.hexc(0x5a3418), 0.5)
    painel = H.mat("Painel_Perfurado", H.hexc(0xc9b48a), 0.8)
    caixa_m = [H.mat(f"Municao_{k}", H.hexc(c), 0.6) for k, c in enumerate([0x2f6b3a, 0xb8862b, 0x9c2b25, 0x274a8a])]
    neon = H.mat("Neon_Vermelho", H.hexc(0xff3030), 0.3, 0.0, emit=(1.0, 0.12, 0.1))
    branco = H.mat("Alvo_Branco", H.hexc(0xf4f4f0), 0.8)
    vermelho = H.mat("Alvo_Vermelho", H.hexc(0xc0261f), 0.7)
    tapete = H.mat("Tapete", H.hexc(0x6a1f1f), 1.0)

    p = room(W, D, Hh, piso, parede, teto, glass_front=True, glass=vidro, frame=quadro)
    # parede do fundo de tijolo aparente
    p.append(H.box("tijolo_fundo", (W, 0.05, Hh), (0, D / 2 - 0.02, Hh / 2), parede2))
    ceiling_lights(p, W, D, Hh, luz, 3, 2)
    # balcão de vidro atravessando a loja (cliente na frente, atendente atrás)
    yb = 1.0
    for x0, x1 in ((-4.0, -0.6), (0.6, 4.0)):
        cx, w = (x0 + x1) / 2, x1 - x0
        p.append(H.box("balcao_base", (w, 0.8, 0.6), (cx, yb, 0.3), madeira))
        p.append(H.box("balcao_vitrine", (w, 0.8, 0.4), (cx, yb, 0.8), tampo))
        p.append(H.box("balcao_tampo", (w + 0.05, 0.85, 0.04), (cx, yb, 1.02), quadro))
        for k in range(int(w / 0.6)):
            _pistola_silhueta(p, x0 + 0.35 + k * 0.6, yb, 0.75, metal, 1.1, rot=math.radians(90))
    # passagem do meio fechada por uma portinhola
    p.append(H.box("portinhola", (1.2, 0.06, 1.0), (0, yb + 0.37, 0.5), madeira))
    # painel perfurado com armas no fundo
    p.append(H.box("painel", (7.0, 0.05, 1.8), (0, D / 2 - 0.1, 1.9), painel))
    for i in range(5):
        _fuzil_silhueta(p, -2.6 + i * 1.3, D / 2 - 0.15, 2.45, metal, mad_arma, 1.0)
    for i in range(7):
        _pistola_silhueta(p, -3.0 + i * 1.0, D / 2 - 0.15, 1.6, metal, 1.3)
    # prateleiras de munição nas laterais
    for sx in (-1, 1):
        x = sx * (W / 2 - 0.3)
        p.append(H.box("estante", (0.5, 3.0, 2.2), (x, -0.8, 1.1), quadro))
        for z in (0.45, 0.95, 1.45, 1.95):
            for k in range(6):
                p.append(H.box("municao", (0.3, 0.32, 0.2), (x - sx * 0.12, -2.0 + k * 0.48, z), caixa_m[(k + int(z * 3)) % 4], bevel=0.01))
    # alvos de papel e letreiro de neon
    for i, x in enumerate((-3.6, 3.6)):
        p.append(H.box("alvo", (0.7, 0.02, 0.9), (x, D / 2 - 0.08, 2.2), branco))
        for r, m in ((0.28, vermelho), (0.2, branco), (0.12, vermelho), (0.05, branco)):
            p.append(H.cyl("alvo_anel", r, 0.01, (x, D / 2 - 0.1 - (0.3 - r) * 0.02, 2.2), m, rot=(math.radians(90), 0, 0), verts=24))
    p.append(text("neon", "ARMAS", (0, D / 2 - 0.12, 2.95), (math.radians(90), 0, 0), 0.38, neon, extrude=0.02))
    p.append(H.box("tapete", (2.4, 1.6, 0.01), (0, -2.6, 0.005), tapete))
    H.join(p, "armaria")
    empty("entrada", (0, -D / 2 + 1.0, 0), 180)
    empty("saida", (0, -D / 2 + 0.45, 0))
    empty("atendente", (0, yb + 1.0, 0), 0)
    empty("balcao", (0, yb - 0.9, 0))
    empty("luz_1", (-2.5, -1.0, 2.8)); empty("luz_2", (2.5, 1.5, 2.8)); empty("luz_3", (0, 2.5, 2.6))


# ------------------------------------------------------------------ oficina
def oficina():
    H.reset()
    W, D, Hh = 8.0, 12.0, 5.0
    FL = 0.3  # altura do piso
    concreto = H.mat("Concreto", H.hexc(0x9a9893), 0.9)
    parede = H.mat("Parede_Oficina", H.hexc(0xd9d2c0), 0.9)
    azul = H.mat("Azul_Oficina", H.hexc(0x1f4e8c), 0.6)
    amarelo = H.mat("Faixa_Amarela", H.hexc(0xf2c230), 0.6)
    metal = H.mat("Metal", H.hexc(0x7d8288), 0.4, 0.7)
    escuro = H.mat("Metal_Escuro", H.hexc(0x2e3136), 0.5, 0.5)
    pneu = H.mat("Pneu", H.hexc(0x1b1b1b), 0.9)
    luz = H.mat("Luz_Oficina", (1, 1, 1), 0.5, 0.0, emit=(1, 1, 0.92))
    branco = H.mat("Letreiro_Branco", H.hexc(0xffffff), 0.5, 0.0, emit=(0.9, 0.9, 0.9))
    vermelho = H.mat("Vermelho_Ferramenta", H.hexc(0xb3261e), 0.5)
    p = []
    # piso e rampa de entrada
    p.append(H.box("piso", (W, D, FL + 0.6), (0, 0, FL / 2 - 0.3), concreto))
    p.append(_rampa("rampa", 0, 5.2, -D / 2, -D / 2 - 2.6, FL, -0.3, concreto))
    # faixas amarelas da cabine de pintura
    for sx in (-1, 1):
        p.append(H.box("faixa", (0.15, 7.0, 0.01), (sx * 2.6, 0.5, FL + 0.005), amarelo))
    # paredes
    t = 0.25
    p.append(H.box("parede_fundo", (W, t, Hh), (0, D / 2 - t / 2, FL + Hh / 2), parede))
    for sx in (-1, 1):
        p.append(H.box("parede_lado", (t, D, Hh), (sx * (W / 2 - t / 2), 0, FL + Hh / 2), parede))
        p.append(H.box("faixa_lado", (t + 0.02, D, 0.6), (sx * (W / 2 - t / 2), 0, FL + 0.3), azul))
    # frente: pilares e verga; portão de enrolar recolhido
    porta_w, porta_h = 5.2, 3.8
    lado = (W - porta_w) / 2
    for sx in (-1, 1):
        p.append(H.box("pilar", (lado, t, Hh), (sx * (porta_w / 2 + lado / 2), -D / 2 + t / 2, FL + Hh / 2), parede))
        p.append(H.box("pilar_azul", (lado, t + 0.02, 0.6), (sx * (porta_w / 2 + lado / 2), -D / 2 + t / 2, FL + 0.3), azul))
    p.append(H.box("verga", (porta_w, t, Hh - porta_h), (0, -D / 2 + t / 2, FL + porta_h + (Hh - porta_h) / 2), azul))
    p.append(H.cyl("portao_rolo", 0.28, porta_w, (0, -D / 2 + 0.5, FL + porta_h + 0.3), metal, rot=(0, math.radians(90), 0), verts=16))
    # telhado com beiral
    p.append(H.box("telhado", (W + 0.6, D + 0.8, 0.25), (0, -0.2, FL + Hh + 0.12), escuro))
    # letreiro
    p.append(H.box("placa", (5.6, 0.12, 0.9), (0, -D / 2 - 0.08, FL + Hh - 0.6), azul))
    p.append(text("letreiro", "OFICINA", (0, -D / 2 - 0.16, FL + Hh - 0.52), (math.radians(90), 0, 0), 0.55, branco, extrude=0.02))
    p.append(text("letreiro2", "FUNILARIA E PINTURA", (0, -D / 2 - 0.16, FL + Hh - 0.92), (math.radians(90), 0, 0), 0.2, branco, extrude=0.01))
    # pistolas de pintura e luzes no teto
    for k in range(3):
        y = -2.0 + k * 2.5
        p.append(H.box("luz", (3.0, 0.3, 0.06), (0, y, FL + Hh - 0.05), luz))
        for sx in (-1, 1):
            p.append(H.cyl("bico", 0.08, 0.5, (sx * 2.2, y, FL + Hh - 0.3), metal, verts=8))
    # bancada, pneus e compressor no fundo
    p.append(H.box("bancada", (3.0, 0.7, 0.9), (-2.2, D / 2 - 0.6, FL + 0.45), escuro))
    p.append(H.box("bancada_tampo", (3.1, 0.75, 0.05), (-2.2, D / 2 - 0.6, FL + 0.92), metal))
    p.append(H.box("armario_ferramentas", (1.0, 0.5, 1.2), (-3.2, D / 2 - 1.4, FL + 0.6), vermelho, bevel=0.02))
    for k in range(4):
        p.append(H.cyl("pneu", 0.33, 0.22, (2.8, D / 2 - 0.7, FL + 0.11 + k * 0.23), pneu, verts=18))
    p.append(H.cyl("compressor", 0.3, 1.0, (1.6, D / 2 - 0.6, FL + 0.35), vermelho, rot=(0, math.radians(90), 0), verts=14))
    H.join(p, "oficina")
    empty("zona", (0, 1.0, FL))
    empty("frente", (0, -D / 2 - 5.0, 0))


# ------------------------------------------------------------------ esconderijo
def esconderijo():
    H.reset()
    parede = H.mat("Parede_Casa", H.hexc(0xe7dcc4), 0.9)
    base = H.mat("Base_Pedra", H.hexc(0x7b7368), 0.95)
    telha = H.mat("Telha", H.hexc(0x8e3b26), 0.8)
    vidro = H.mat("Janela", H.hexc(0x2c3f55), 0.1, 0.3)
    madeira = H.mat("Madeira_Porta", H.hexc(0x5a3a22), 0.6)
    branco = H.mat("Moldura_Branca", H.hexc(0xf6f6f2), 0.7)
    garagem = H.mat("Portao_Garagem", H.hexc(0xcfd2d4), 0.5, 0.3)
    concreto = H.mat("Concreto", H.hexc(0x9a9893), 0.9)
    grama = H.mat("Cerca_Viva", H.hexc(0x3f6b2c), 1.0)
    p = []
    # casa (x -6..2) e garagem (x 2..6), frente em -Y
    Wc, D, Hc = 8.0, 8.0, 3.0
    cx = -2.0
    p.append(H.box("base", (12.4, D + 0.4, 0.5), (0, 0, 0.0), base))
    p.append(H.box("casa", (Wc, D, Hc), (cx, 0, 0.25 + Hc / 2), parede))
    # telhado de duas águas (cumeeira no eixo X)
    tel = H.box("telhado", (Wc + 0.6, D + 0.8, 1.6), (cx, 0, 0.25 + Hc + 0.8), telha)
    H.taper_top(tel, 1.0, 0.02)
    p.append(tel)
    # porta e janelas da frente
    p.append(H.box("porta", (1.0, 0.08, 2.1), (cx - 1.5, -D / 2 - 0.02, 0.25 + 1.05), madeira))
    p.append(H.box("porta_moldura", (1.2, 0.06, 2.25), (cx - 1.5, -D / 2 - 0.0, 0.25 + 1.1), branco))
    for x in (cx - 3.2, cx + 1.4):
        p.append(H.box("janela_moldura", (1.5, 0.06, 1.3), (x, -D / 2 - 0.0, 0.25 + 1.6), branco))
        p.append(H.box("janela", (1.3, 0.08, 1.1), (x, -D / 2 - 0.02, 0.25 + 1.6), vidro))
    for y in (-1.5, 1.5):
        p.append(H.box("janela_lado", (0.08, 1.3, 1.1), (cx - Wc / 2 - 0.02, y, 0.25 + 1.6), vidro))
    # degrau da porta
    p.append(H.box("degrau", (1.6, 0.8, 0.25), (cx - 1.5, -D / 2 - 0.4, 0.12), concreto))
    # garagem
    Wg, Hg = 4.0, 2.8
    gx = 4.0
    p.append(H.box("garagem", (Wg, D, Hg), (gx, 0, 0.25 + Hg / 2), parede))
    p.append(H.box("garagem_teto", (Wg + 0.4, D + 0.6, 0.2), (gx, 0, 0.25 + Hg + 0.1), telha))
    p.append(H.box("portao", (3.0, 0.08, 2.3), (gx, -D / 2 - 0.02, 0.25 + 1.15), garagem))
    for k in range(5):
        p.append(H.box("portao_friso", (3.0, 0.1, 0.03), (gx, -D / 2 - 0.04, 0.25 + 0.3 + k * 0.45), branco))
    # entrada de carro e cerca viva
    p.append(H.box("entrada_carro", (3.4, 4.5, 0.1), (gx, -D / 2 - 2.25, 0.02), concreto))
    # canteiro de flores junto à casa, caixa de correio e luminária da porta
    p.append(H.box("canteiro_casa", (3.0, 0.6, 0.35), (cx - 4.0 + 1.5, -D / 2 - 0.4, 0.42), grama, bevel=0.08))
    flor = [H.mat(f"Flor_{k}", H.hexc(c), 0.7) for k, c in enumerate([0xd94a8c, 0xf2f2f2, 0x6a5acd])]
    for k in range(7):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.13, location=(cx - 3.8 + k * 0.4, -D / 2 - 0.4 + (0.12 if k % 2 else -0.12), 0.68))
        o = bpy.context.object; H._assign(o, flor[k % 3]); p.append(o)
    p.append(H.box("correio_poste", (0.08, 0.08, 1.0), (cx + 1.2, -D / 2 - 2.6, 0.5), madeira))
    p.append(H.box("correio", (0.3, 0.45, 0.28), (cx + 1.2, -D / 2 - 2.6, 1.1), base, bevel=0.03))
    p.append(H.box("luminaria", (0.2, 0.15, 0.3), (cx - 0.7, -D / 2 - 0.08, 0.25 + 2.3), H.mat("Luz_Porta", (1, 1, 1), 0.5, 0.0, emit=(1, 0.85, 0.6))))
    H.join(p, "esconderijo")
    empty("porta", (cx - 1.5, -D / 2 - 1.3, 0))
    empty("garagem", (gx, -D / 2 - 2.6, 0))


# ------------------------------------------------------------------ polimento: interiores
def _planta(p, x, y, vaso, folha, r=0.28, h=0.5):
    p.append(H.cyl("vaso", r, h, (x, y, h / 2), vaso, verts=12, r2=r * 0.75))
    for k, (dx, dy, dz, rr) in enumerate(((0, 0, h + 0.45, 0.42), (0.18, 0.1, h + 0.75, 0.3), (-0.15, -0.12, h + 0.8, 0.28))):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=rr, location=(x + dx, y + dy, dz))
        o = bpy.context.object; o.name = "folhas"; H._assign(o, folha); p.append(o)


def _relogio(p, loc, rot, m_aro, m_fundo, m_ponteiro):
    p.append(H.cyl("relogio", 0.25, 0.05, loc, m_aro, rot=rot, verts=24))
    # ponteiros (ligeiramente à frente do mostrador)
    import mathutils
    n = mathutils.Euler(rot).to_matrix() @ mathutils.Vector((0, 0, 1))
    c = mathutils.Vector(loc) + n * 0.035
    p.append(H.cyl("mostrador", 0.21, 0.01, tuple(c), m_fundo, rot=rot, verts=24))
    c2 = c + n * 0.01
    p.append(H.box("ponteiro_h", (0.03, 0.03, 0.12), tuple(c2 + mathutils.Vector((0, 0, 0.05))), m_ponteiro, rot=rot))


def loja_polida():
    import np_fase4 as F4
    F4.loja()
    W, D = 10.0, 8.0
    p = []
    vaso = H.mat("Vaso_Ceramica", H.hexc(0xa0522d), 0.7)
    folha = H.mat("Folhagem", H.hexc(0x2f7d3a), 0.8)
    branco = H.mat("Freezer", H.hexc(0xf4f4f4), 0.4)
    azul = H.mat("Freezer_Tampa", H.hexc(0x2a6fd6), 0.3)
    aro = H.mat("Relogio_Aro", H.hexc(0x222222), 0.4)
    fundo = H.mat("Relogio_Fundo", H.hexc(0xffffff), 0.6)
    tapete = H.mat("Tapete_Entrada", H.hexc(0x3a3a3a), 1.0)
    cartaz = [H.mat(f"Cartaz_{k}", H.hexc(c), 0.6, 0.0, emit=tuple(x * 0.25 for x in H.hexc(c)[:3])) for k, c in enumerate([0xe63946, 0xf4a261, 0x2a9d8f])]
    _planta(p, 4.3, -3.3, vaso, folha)
    # freezer de sorvete perto da porta
    p.append(H.box("freezer", (1.3, 0.7, 0.85), (3.6, -1.9, 0.43), branco, bevel=0.03))
    p.append(H.box("freezer_tampa", (1.25, 0.65, 0.05), (3.6, -1.9, 0.88), azul))
    # cartazes de promoção na parede da direita
    for k, y in enumerate((-1.5, 0.3, 2.0)):
        p.append(H.box("cartaz", (0.02, 0.9, 0.6), (W / 2 - 0.01, y, 2.2), cartaz[k]))
    _relogio(p, (-W / 2 + 0.03, 1.8, 2.6), (0, math.radians(90), 0), aro, fundo, aro)
    p.append(H.box("tapete", (1.8, 1.0, 0.01), (0, -D / 2 + 0.9, 0.005), tapete))
    H.join(p, "enfeites")


def banco_polido():
    import np_fase4 as F4
    F4.banco()
    W, D, Hh = 16.0, 12.0, 3.8
    p = []
    tapete = H.mat("Tapete_Vermelho", H.hexc(0x7a1c1c), 1.0)
    dourado = H.mat("Dourado", H.hexc(0xc9a227), 0.3, 0.9)
    corda = H.mat("Corda_Veludo", H.hexc(0x8a1010), 0.8)
    atm = H.mat("Caixa_Eletronico", H.hexc(0x2b3a4a), 0.4, 0.4)
    tela = H.mat("Tela_ATM", H.hexc(0x58b6ff), 0.2, 0.0, emit=(0.2, 0.5, 0.9))
    verde = H.mat("Logo_Banco", H.hexc(0x1f6b4a), 0.4, 0.0, emit=(0.05, 0.25, 0.15))
    molduras = [H.mat(f"Quadro_Pintura_{k}", H.hexc(c), 0.7) for k, c in enumerate([0x3d6e9e, 0xc98a3d, 0x5c8a4a])]
    aro = H.mat("Relogio_Aro", H.hexc(0x222222), 0.4)
    fundo = H.mat("Relogio_Fundo", H.hexc(0xffffff), 0.6)
    # tapete da porta até o balcão
    p.append(H.box("tapete", (2.2, 5.4, 0.01), (0, -2.9, 0.005), tapete))
    # fila com pedestais e corda
    for x in (-2.4, -0.8, 0.8, 2.4):
        p.append(H.cyl("pedestal", 0.05, 0.95, (x, -0.9, 0.475), dourado, verts=10))
        p.append(H.cyl("pedestal_base", 0.18, 0.04, (x, -0.9, 0.02), dourado, verts=14))
    for x in (-1.6, 0.0, 1.6):
        p.append(H.box("corda", (1.5, 0.05, 0.05), (x, -0.9, 0.85), corda))
    # caixas eletrônicos na parede da esquerda
    for y in (-1.8, -0.4):
        p.append(H.box("atm", (0.6, 0.8, 1.7), (-W / 2 + 0.35, y, 0.85), atm, bevel=0.03))
        p.append(H.box("atm_tela", (0.02, 0.4, 0.3), (-W / 2 + 0.66, y, 1.35), tela))
    # logotipo atrás do balcão e quadros na parede direita
    p.append(text("logo", "BANCO", (-4.5, D / 2 - 0.02, 2.4), (math.radians(90), 0, 0), 0.5, verde, extrude=0.02))
    for k, y in enumerate((-4.0, -1.5)):
        p.append(H.box("moldura", (0.04, 1.3, 0.9), (W / 2 - 0.02, y, 2.2), dourado))
        p.append(H.box("pintura", (0.05, 1.15, 0.75), (W / 2 - 0.03, y, 2.2), molduras[k]))
    _relogio(p, (0.0, D / 2 - 0.03, 3.1), (math.radians(90), 0, 0), aro, fundo, aro)
    H.join(p, "enfeites")


# ------------------------------------------------------------------ polimento: rua
def hidrante():
    H.reset()
    verm = H.mat("Hidrante", H.hexc(0xc8231d), 0.45)
    amar = H.mat("Hidrante_Tampa", H.hexc(0xf2c230), 0.45)
    p = [H.cyl("base", 0.16, 0.08, (0, 0, 0.04), verm, verts=14),
         H.cyl("corpo", 0.12, 0.6, (0, 0, 0.38), verm, verts=14),
         H.cyl("topo", 0.13, 0.12, (0, 0, 0.72), amar, verts=14, r2=0.06)]
    for ang in (0, 180):
        a = math.radians(ang)
        p.append(H.cyl("saida", 0.05, 0.12, (math.sin(a) * 0.15, 0, 0.5), amar, rot=(0, math.radians(90), 0), verts=10))
    p.append(H.cyl("saida_frente", 0.07, 0.12, (0, -0.15, 0.45), amar, rot=(math.radians(90), 0, 0), verts=10))
    H.join(p, "hidrante")


def abrigo_onibus():
    H.reset()
    metal = H.mat("Metal_Abrigo", H.hexc(0x3c4a57), 0.4, 0.6)
    vidro = H.mat("Vidro_Abrigo", H.hexc(0x9cc3d6), 0.05, 0.1, alpha=0.35)
    teto = H.mat("Teto_Abrigo", H.hexc(0x2e5e8c), 0.5)
    banco_m = H.mat("Banco_Abrigo", H.hexc(0x9a6b3d), 0.6)
    placa = H.mat("Placa_Onibus", H.hexc(0x1f4e8c), 0.5)
    branco = H.mat("Letreiro_Branco", H.hexc(0xffffff), 0.5, 0.0, emit=(0.9, 0.9, 0.9))
    W, D, Hh = 3.2, 1.3, 2.4
    p = []
    for x in (-W / 2, W / 2):
        for y in (-D / 2 + 0.05, D / 2 - 0.05):
            p.append(H.box("coluna", (0.08, 0.08, Hh), (x, y, Hh / 2), metal))
    p.append(H.box("teto", (W + 0.3, D + 0.4, 0.1), (0, -0.1, Hh + 0.05), teto))
    p.append(H.box("fundo", (W, 0.03, Hh - 0.4), (0, D / 2 - 0.05, 0.2 + (Hh - 0.4) / 2), vidro))
    p.append(H.box("lado", (0.03, D - 0.1, Hh - 0.4), (-W / 2, 0, 0.2 + (Hh - 0.4) / 2), vidro))
    p.append(H.box("banco", (W - 0.6, 0.4, 0.06), (0, D / 2 - 0.3, 0.48), banco_m))
    for x in (-W / 2 + 0.5, W / 2 - 0.5):
        p.append(H.box("pe_banco", (0.06, 0.3, 0.45), (x, D / 2 - 0.3, 0.23), metal))
    # placa do ponto
    p.append(H.box("placa", (0.7, 0.05, 0.5), (W / 2 + 0.25, -D / 2, Hh - 0.15), placa))
    p.append(text("placa_txt", "ÔNIBUS", (W / 2 + 0.25, -D / 2 - 0.035, Hh - 0.15), (math.radians(90), 0, 0), 0.14, branco, extrude=0.005))
    H.join(p, "abrigo_onibus")


def tudo():
    out = {}
    for f, nome in ((armaria, "armaria"), (oficina, "oficina"), (esconderijo, "esconderijo"),
                    (loja_polida, "loja"), (banco_polido, "banco"), (hidrante, "hidrante"), (abrigo_onibus, "abrigo_onibus")):
        f()
        out[nome] = {"tris": H.tri_count(), "path": H.export(nome)}
    return out
