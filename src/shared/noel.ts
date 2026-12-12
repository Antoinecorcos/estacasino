// Mode Noël : ambiance (neige, guirlande, thème), cadeaux cosmétiques offerts à la connexion.
// Interrupteur de l'Admin : off | admins (aperçu) | tous (entre le début et la fin programmés).
// Aucun effet sur le jeu : les cadeaux sont des pièces d'avatar et un thème de table.

export type EtatNoel = "off" | "admins" | "tous";

export interface ConfigNoel {
  etat: EtatNoel;
  debut: number; // ms
  fin: number; // ms
}

/** Cadeaux offerts une fois à chaque joueur qui se connecte pendant le mode Noël (gardés ensuite). */
export const CADEAUX_NOEL = ["theme:noel", "accessoire:bonnet_noel", "tenue:pull_noel"] as const;

/** Le mode Noël est-il actif pour ce rôle, à cet instant ? Les admins le voient dès « admins » ou avant le début. */
export function noelActif(c: ConfigNoel, role: string, now = Date.now()): { actif: boolean; test: boolean } {
  if (c.etat === "off" || now >= c.fin) return { actif: false, test: false };
  const pourTous = c.etat === "tous" && now >= c.debut;
  if (pourTous) return { actif: true, test: false };
  return role === "admin" ? { actif: true, test: true } : { actif: false, test: false };
}
