/**
 * Semaine 8 : file d'attente de la caisse hors connexion (côté téléphone).
 *
 * Quand le réseau tombe (3G faible dans un café), le gain scanné est gardé dans
 * le stockage du navigateur avec sa clé unique et l'heure du scan, puis envoyé
 * dès que le réseau revient. La même clé est renvoyée à chaque essai : si le
 * premier envoi était en fait arrivé, le serveur répond « déjà enregistré ».
 *
 * Module sans React ni DOM, pour être testé avec un faux stockage.
 */

export type OperationEnAttente = {
  cle: string;
  qr?: string;
  telephone?: string;
  montantDh: number;
  /** Heure du scan (ISO), envoyée au serveur pour vérifier le QR à ce moment-là. */
  scanneLe: string;
};
export type OperationRefusee = OperationEnAttente & { erreur: string };

export type Stockage = Pick<Storage, "getItem" | "setItem">;
/** Réponse du serveur, ou `null` si le réseau ne répond pas. */
export type Envoyeur = (op: OperationEnAttente) => Promise<{ statut: number; json: { erreur?: string } | null } | null>;

const CLE_FILE = "fid_caisse_file";
const CLE_REFUS = "fid_caisse_refus";
/** Au-delà, le téléphone est sans doute hors ligne depuis trop longtemps : on refuse d'en garder plus. */
export const FILE_MAX = 200;

function lireListe<T>(stockage: Stockage, cle: string): T[] {
  try {
    const v = JSON.parse(stockage.getItem(cle) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export const operationsEnAttente = (stockage: Stockage) => lireListe<OperationEnAttente>(stockage, CLE_FILE);
export const operationsRefusees = (stockage: Stockage) => lireListe<OperationRefusee>(stockage, CLE_REFUS);

/** Garde une opération ; `false` si la file est pleine. Une même clé n'est gardée qu'une fois. */
export function garder(stockage: Stockage, op: OperationEnAttente): boolean {
  const file = operationsEnAttente(stockage);
  if (file.some((x) => x.cle === op.cle)) return true;
  if (file.length >= FILE_MAX) return false;
  stockage.setItem(CLE_FILE, JSON.stringify([...file, op]));
  return true;
}

export function oublierRefus(stockage: Stockage) {
  stockage.setItem(CLE_REFUS, "[]");
}

/**
 * Envoie les opérations dans l'ordre des scans. S'arrête au premier échec réseau
 * (ou session expirée) en gardant le reste ; une opération refusée par le serveur
 * (QR déjà servi, plafond…) passe dans la liste des refus, affichée au patron.
 */
export async function envoyerFile(stockage: Stockage, envoyer: Envoyeur) {
  const bilan = { envoyees: 0, refusees: 0, restantes: 0 };
  let file = operationsEnAttente(stockage);
  while (file.length) {
    const op = file[0];
    const r = await envoyer(op).catch(() => null);
    if (!r || r.statut === 401 || r.statut >= 500) break;
    if (r.statut >= 400) {
      stockage.setItem(CLE_REFUS, JSON.stringify([...operationsRefusees(stockage), { ...op, erreur: r.json?.erreur ?? `http_${r.statut}` }]));
      bilan.refusees++;
    } else {
      bilan.envoyees++;
    }
    // Relire la file : un autre onglet a pu en ajouter pendant l'envoi.
    file = operationsEnAttente(stockage).filter((x) => x.cle !== op.cle);
    stockage.setItem(CLE_FILE, JSON.stringify(file));
  }
  bilan.restantes = file.length;
  return bilan;
}
