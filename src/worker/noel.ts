import { heureDeParis } from "../shared/foot";
import { CADEAUX_NOEL, type ConfigNoel, type EtatNoel, noelActif } from "../shared/noel";

const CLE = "mode_noel";

/** Par défaut : du 20 décembre 2026 à 00 h au 7 janvier 2027 à 00 h (heure de Paris), désactivé. */
export const NOEL_DEFAUT: ConfigNoel = { etat: "off", debut: heureDeParis("2026-12-20", 0), fin: heureDeParis("2027-01-07", 0) };

let cache: { valeur: ConfigNoel; expire: number } | null = null;

export async function lireNoel(db: D1Database): Promise<ConfigNoel> {
  const now = Date.now();
  if (cache && cache.expire > now) return cache.valeur;
  const l = await db.prepare("SELECT valeur FROM config WHERE cle = ?").bind(CLE).first<{ valeur: string }>();
  let valeur = NOEL_DEFAUT;
  try {
    const o = l ? (JSON.parse(l.valeur) as Partial<ConfigNoel>) : null;
    if (o && ["off", "admins", "tous"].includes(o.etat as string) && Number.isFinite(o.debut) && Number.isFinite(o.fin))
      valeur = { etat: o.etat as EtatNoel, debut: o.debut!, fin: o.fin! };
  } catch {
    // configuration illisible : valeurs par défaut
  }
  cache = { valeur, expire: now + 20_000 };
  return valeur;
}

export async function ecrireNoel(db: D1Database, c: ConfigNoel): Promise<void> {
  await db.prepare("INSERT INTO config (cle, valeur) VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur").bind(CLE, JSON.stringify(c)).run();
  cache = null;
}

export async function noelPour(db: D1Database, role: string): Promise<{ actif: boolean; test: boolean; fin: number }> {
  const c = await lireNoel(db);
  return { ...noelActif(c, role), fin: c.fin };
}

/** Offre les cadeaux de Noël qui manquent encore. Retourne vrai si quelque chose vient d'être offert. */
export async function offrirCadeauxNoel(db: D1Database, joueurId: string): Promise<boolean> {
  const now = Date.now();
  const r = await db.batch(
    CADEAUX_NOEL.map((piece) => db.prepare("INSERT OR IGNORE INTO inventaire (joueur_id, piece, origine, le) VALUES (?, ?, 'noel', ?)").bind(joueurId, piece, now)),
  );
  return r.some((x) => x.meta.changes > 0);
}
