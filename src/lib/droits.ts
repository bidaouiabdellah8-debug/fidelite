/**
 * Droits des employés d'un commerce : copie exacte du tableau « Le commerçant »
 * du document d'étude. Le serveur ne peut que scanner et servir.
 */
export type Role = "patron" | "serveur";

export const ACTIONS = {
  donnerPoints: ["patron", "serveur"],
  validerEchange: ["patron", "serveur"],
  annulerTransaction: ["patron"],
  gererRecompenses: ["patron"],
  reglerPoints: ["patron"],
  voirStatistiques: ["patron"],
  gererEmployes: ["patron"],
  envoyerMessages: ["patron"],
  gererOffres: ["patron"],
  gererApparence: ["patron"],
  gererAbonnement: ["patron"],
} as const satisfies Record<string, readonly Role[]>;

export type Action = keyof typeof ACTIONS;

export function peut(role: Role, action: Action): boolean {
  return (ACTIONS[action] as readonly Role[]).includes(role);
}
