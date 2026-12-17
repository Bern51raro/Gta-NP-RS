"""Mais armas: faca, revólver, submetralhadora e rifle de precisão.

Mesmas convenções das armas da fase 4: o cabo fica na origem, o cano aponta
para -Y (+Z no jogo) e o empty "boca" marca a ponta do cano.
"""
import bpy, math
import np_helpers as H
from np_fase4 import _metal, _poly, _madeira, ycyl, empty


def faca():
    H.reset()
    aco = H.mat("Aco_Lamina", H.hexc(0xc9ccd1), 0.2, 0.95)
    pol = _poly()
    lam = H.box("lamina", (0.006, 0.2, 0.032), (0, -0.15, 0.012), aco)
    H.taper_top(lam, 1.0, 1.0)
    p = [lam,
         H.box("ponta", (0.006, 0.04, 0.02), (0, -0.265, 0.018), aco, rot=(math.radians(30), 0, 0)),
         H.box("guarda", (0.03, 0.012, 0.05), (0, -0.045, 0.005), _metal()),
         H.box("cabo", (0.024, 0.11, 0.032), (0, 0.015, 0.0), pol, bevel=0.008)]
    H.join(p, "faca")
    empty("boca", (0, -0.28, 0.015))


def revolver():
    H.reset()
    met, mad = _metal(), _madeira()
    cromo = H.mat("Arma_Cromo", H.hexc(0xb7b9bd), 0.25, 0.95)
    p = [ycyl("cano", 0.011, 0.17, -0.15, 0.08, cromo, verts=10),
         H.box("trilho", (0.012, 0.17, 0.012), (0, -0.15, 0.094), cromo),
         ycyl("tambor", 0.024, 0.06, -0.035, 0.07, cromo, verts=6),
         H.box("armacao", (0.026, 0.09, 0.05), (0, -0.03, 0.06), cromo, bevel=0.005),
         H.box("cabo", (0.03, 0.05, 0.11), (0, 0.03, -0.005), mad, rot=(math.radians(-18), 0, 0), bevel=0.01),
         H.box("cao", (0.01, 0.02, 0.025), (0, 0.02, 0.095), met),
         H.box("guarda", (0.008, 0.045, 0.008), (0, -0.02, 0.022), cromo)]
    H.join(p, "revolver")
    empty("boca", (0, -0.24, 0.08))


def submetralhadora():
    H.reset()
    met, pol = _metal(), _poly()
    p = [H.box("corpo", (0.045, 0.24, 0.07), (0, -0.06, 0.06), pol, bevel=0.008),
         ycyl("cano", 0.01, 0.08, -0.22, 0.07, met),
         H.box("carregador", (0.028, 0.04, 0.2), (0, -0.02, -0.07), met),
         H.box("cabo", (0.03, 0.045, 0.1), (0, 0.06, -0.01), pol, rot=(math.radians(-14), 0, 0)),
         H.box("coronha_haste", (0.012, 0.2, 0.012), (0, 0.17, 0.07), met),
         H.box("coronha_apoio", (0.04, 0.012, 0.07), (0, 0.27, 0.05), met),
         H.box("mira", (0.02, 0.03, 0.02), (0, -0.12, 0.105), met)]
    H.join(p, "submetralhadora")
    empty("boca", (0, -0.26, 0.07))


def sniper():
    H.reset()
    met, pol = _metal(), _poly()
    verde = H.mat("Arma_Verde", H.hexc(0x4b5a3a), 0.7)
    lente = H.mat("Lente", H.hexc(0x1d3550), 0.05, 0.4)
    p = [H.box("caixa", (0.05, 0.3, 0.07), (0, -0.05, 0.06), met, bevel=0.006),
         ycyl("cano", 0.011, 0.62, -0.5, 0.07, met),
         ycyl("freio", 0.016, 0.06, -0.83, 0.07, met, verts=8),
         H.box("guarda_mao", (0.055, 0.32, 0.06), (0, -0.33, 0.055), verde, bevel=0.01),
         ycyl("luneta", 0.02, 0.3, -0.08, 0.135, met, verts=12),
         ycyl("lente_f", 0.027, 0.04, -0.24, 0.135, lente, verts=12),
         ycyl("lente_t", 0.024, 0.03, 0.08, 0.135, met, verts=12),
         H.box("base_luneta", (0.02, 0.12, 0.04), (0, -0.08, 0.105), met),
         H.box("ferrolho", (0.012, 0.05, 0.012), (0.035, 0.03, 0.08), met),
         H.box("carregador", (0.03, 0.07, 0.06), (0, -0.07, 0.0), met),
         H.box("cabo", (0.032, 0.045, 0.1), (0, 0.07, -0.01), verde, rot=(math.radians(-18), 0, 0)),
         H.box("coronha", (0.045, 0.3, 0.1), (0, 0.27, 0.035), verde, bevel=0.012),
         H.box("bipe_a", (0.008, 0.008, 0.16), (0.02, -0.55, -0.02), met, rot=(0, math.radians(12), 0)),
         H.box("bipe_b", (0.008, 0.008, 0.16), (-0.02, -0.55, -0.02), met, rot=(0, math.radians(-12), 0))]
    H.join(p, "sniper")
    empty("boca", (0, -0.86, 0.07))


ALL = {"faca": faca, "revolver": revolver, "submetralhadora": submetralhadora, "sniper": sniper}
