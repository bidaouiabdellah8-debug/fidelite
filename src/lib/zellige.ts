/**
 * Carte de base « Zellige », commune à tous les commerces : 12 carreaux (étoiles
 * à huit branches) se colorent à mesure que le client approche de sa prochaine
 * récompense. Chaque commerce choisit seulement son logo et une couleur de cette
 * liste ; le texte blanc reste lisible sur chaque fond (contraste d'au moins 4,5).
 */
export const COULEURS = {
  emeraude: { fond: "#0c5b45", accent: "#ffc23c" },
  ocean: { fond: "#14506e", accent: "#7fe0d2" },
  nuit: { fond: "#1f2f6b", accent: "#a9c1ff" },
  prune: { fond: "#5b2a86", accent: "#f5a8d0" },
  bordeaux: { fond: "#8c1c3c", accent: "#ffb59c" },
  terre: { fond: "#9a3412", accent: "#ffd08a" },
  cafe: { fond: "#5a3420", accent: "#f0c48a" },
  noir: { fond: "#26262a", accent: "#f2c94c" },
} as const;

export type Couleur = keyof typeof COULEURS;
export const NOMS_COULEURS = Object.keys(COULEURS) as Couleur[];
export const COULEUR_PAR_DEFAUT: Couleur = "emeraude";
export const estCouleur = (c: string): c is Couleur => Object.hasOwn(COULEURS, c);

export const NB_CARREAUX = 12;

/**
 * Carreaux colorés pour un solde. Le dernier n'est coloré que lorsque la
 * récompense est vraiment atteinte (119 points sur 120 : 11 carreaux).
 * Toutes les récompenses sont accessibles : la carte est pleine.
 */
export function carreauxColores(solde: number, prochaine: { prixPoints: number } | null, disponibles: number): number {
  if (!prochaine) return disponibles > 0 ? NB_CARREAUX : 0;
  return Math.max(0, Math.min(NB_CARREAUX - 1, Math.floor((solde * NB_CARREAUX) / prochaine.prixPoints)));
}

const RAYON = 25;
const point = (r: number, degres: number) => {
  const a = (degres * Math.PI) / 180;
  return `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`;
};
const huit = [0, 1, 2, 3, 4, 5, 6, 7];
const COIN = RAYON * 0.765;
/** Les huit pointes et l'octogone central d'un carreau centré sur 0,0. */
export const POINTES = huit.map((i) => `M${point(COIN, 45 * i - 22.5)}L${point(RAYON, 45 * i)}L${point(COIN, 45 * i + 22.5)}Z`).join("");
export const CENTRE = `M${huit.map((i) => point(COIN * 0.9, 45 * i + 22.5)).join("L")}Z`;

/** Position et couleurs de chaque carreau, dans une grille de `colonnes` cases de 52. */
export function carreaux(colores: number, accent: string, colonnes: number, droiteAGauche = false) {
  return Array.from({ length: NB_CARREAUX }, (_, i) => {
    const colonne = droiteAGauche ? colonnes - 1 - (i % colonnes) : i % colonnes;
    const plein = i < colores;
    const pair = i % 2 === 0;
    return {
      x: 26 + 52 * colonne, y: 26 + 52 * Math.floor(i / colonnes), plein,
      pointes: !plein || !pair ? "#ffffff" : accent,
      centre: plein && !pair ? accent : "#ffffff",
    };
  });
}

/** « Café Atlas » → « CA » : affiché tant que le commerce n'a pas mis son logo. */
export function initiales(nom: string): string {
  return nom.trim().split(/\s+/).slice(0, 2).map((m) => [...m][0] ?? "").join("").toUpperCase();
}
