import type { ConfigAvatar } from "../shared/avatar";

export class ErreurApi extends Error {
  constructor(message: string, public statut: number) {
    super(message);
  }
}

export async function api<T>(chemin: string, options: { methode?: string; corps?: unknown } = {}): Promise<T> {
  const rep = await fetch(`/api${chemin}`, {
    method: options.methode ?? (options.corps === undefined ? "GET" : "POST"),
    headers: options.corps === undefined ? undefined : { "Content-Type": "application/json" },
    body: options.corps === undefined ? undefined : JSON.stringify(options.corps),
    credentials: "same-origin",
  });
  const json = (await rep.json().catch(() => ({}))) as T & { erreur?: string };
  if (!rep.ok) throw new ErreurApi(json.erreur ?? "Une erreur est survenue.", rep.status);
  return json;
}

export interface Moi {
  id: string;
  pseudo: string;
  solde: number;
  avatar: ConfigAvatar;
  role: string;
  theme: string;
  inventaire: string[];
  saison: { nom: string; fin: number; gains: number; parties: number; rang: number | null; minParties: number } | null;
  ligue: { id: string; nom: string; suivante: { id: string; nom: string; seuil: number } | null };
  bonus: { disponible: boolean; montant: number; serie: number };
  filet: { seuil: number; montant: number; disponible: boolean; prochain: number };
  /** Forfait saison actif : recharge automatique à zéro. */
  forfait: boolean;
  /** Événements publiés et visibles par ce joueur (vide la plupart du temps). */
  evenements?: { id: number; type: string; titre: string; debut: number; fin: number; test: boolean }[];
  /** Palmarès de la saison qui vient de se terminer (jusqu'au surlendemain 20 h). */
  palmares?: { saison: string; champions: { titre: string; pseudo: string; jetons: number }[] } | null;
  /** Bilan de la saison terminée, tant que le joueur ne l'a pas vu (animation de première connexion). */
  bilanSaison?: {
    saisonId: number;
    saison: string;
    suivante: string | null;
    champions: { titre: string; pseudo: string; jetons: number }[];
    moi: { gains: number; parties: number; rang: number | null; classes: number; titres: string[]; jetons: number };
  };
  /** Présent seulement quand l'option « paris sportifs » est activée pour ce joueur. */
  paris?: boolean;
  /** Mode Noël en cours (test : aperçu réservé aux admins ; cadeau : cadeaux offerts à l'instant). */
  noel?: { test: boolean; fin: number; cadeau: boolean };
}
