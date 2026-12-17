import type { WeaponId } from '../combat/weapons';

/** O que fica salvo no navegador (localStorage). */
export interface SaveData {
  versao: 1;
  dinheiro: number;
  vida: number;
  colete: number;
  armas: { id: WeaponId; pente: number; reserva: number }[];
  arma: WeaponId;
  pos: { x: number; y: number; z: number; yaw: number };
  /** Locais assaltados: nome -> segundos de jogo até reabrir */
  fechados: Record<string, number>;
  tempoDeJogo: number;
  quando: number;
  /** Carro guardado na garagem do esconderijo */
  garagem?: { id: string; cor: number };
}

const CHAVE = 'gta-np-save-v1';

export function loadGame(): SaveData | null {
  try {
    const raw = localStorage.getItem(CHAVE);
    if (!raw) return null;
    const d = JSON.parse(raw) as SaveData;
    if (d.versao !== 1 || !Number.isFinite(d.dinheiro) || !d.pos) return null;
    return d;
  } catch {
    return null;
  }
}

export function saveGame(d: SaveData): boolean {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(d));
    return true;
  } catch {
    return false;
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(CHAVE);
  } catch {
    /* sem armazenamento: nada a apagar */
  }
}
