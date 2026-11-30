import {
  type Candidat,
  choisir,
  COMPETITIONS,
  type CotesBookmaker,
  heureDeParis,
  interetDeBase,
  interetFinal,
  issueDuMatch,
  nomEquipe,
  nosCotes,
  type Probabilites,
  probabilitesMarche,
} from "../shared/foot";
import { jourParis, veille } from "./economie";
import type { Env } from "./env";
import { heureParis } from "./notifications";
import { annulerRencontre, reglerRencontre } from "./paris";

// Paris foot automatiques, avec API-Football (https://www.api-football.com, version 3) :
//  - vers 10 h, sélection des 2 matchs les plus intéressants du lendemain (compétition, équipes,
//    match serré), proposés à l'admin avec quelques remplaçants ;
//  - les paris s'ouvrent seuls la veille à 20 h, sauf si l'admin les retire ou les ouvre plus tôt ;
//  - le jour du match, les cotes sont recalculées (les paris déjà pris gardent la leur) ;
//  - après le match, le résultat est lu et les paris réglés (ou remboursés si le match est reporté).
// Quota : au plus 90 requêtes par jour (offre gratuite : 100), 8 par minute (offre gratuite : 10)
// et jamais deux requêtes à moins de 7 secondes d'intervalle (l'API refuse aussi les rafales).
// Si l'API refuse quand même, on attend une minute ; une sélection ratée est retentée automatiquement.

const URL_API = "https://v3.football.api-sports.io";
const QUOTA_JOUR = 90;
const PAR_MINUTE = 8;
const ESPACEMENT = 7_000;
const REESSAI_SELECTION = 14 * 60_000; // la tâche suivante (toutes les 15 minutes) retente
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class ErreurApiFoot extends Error {}

// ───────── Réglages gardés dans la table config ─────────

async function lireConfig(db: D1Database, cle: string): Promise<string | null> {
  return (await db.prepare("SELECT valeur FROM config WHERE cle = ?").bind(cle).first<{ valeur: string }>())?.valeur ?? null;
}
async function ecrireConfig(db: D1Database, cle: string, valeur: string): Promise<void> {
  await db.prepare("INSERT INTO config (cle, valeur) VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur").bind(cle, valeur).run();
}

/** Compte une requête dans le quota du jour. Retourne false si le quota est atteint. */
async function compterRequete(db: D1Database): Promise<boolean> {
  const jour = jourParis();
  const c = JSON.parse((await lireConfig(db, "api_football_compteur")) ?? "{}") as { jour?: string; n?: number };
  const n = c.jour === jour ? (c.n ?? 0) : 0;
  if (n >= QUOTA_JOUR) return false;
  await ecrireConfig(db, "api_football_compteur", JSON.stringify({ jour, n: n + 1 }));
  return true;
}

/**
 * Fenêtre glissante d'une minute, gardée en base (partagée entre la tâche planifiée et l'admin) :
 * attend qu'une place se libère, au plus `attenteMax` ms.
 */
async function attendreCreneau(db: D1Database, attenteMax: number): Promise<void> {
  const limite = Date.now() + attenteMax;
  for (;;) {
    const now = Date.now();
    const recentes = (JSON.parse((await lireConfig(db, "api_football_minute")) ?? "[]") as number[]).filter((t) => t > now - 60_000);
    const parFenetre = recentes.length < PAR_MINUTE ? 0 : Math.min(...recentes) + 60_000 - now + 300;
    const parEspacement = recentes.length ? Math.max(...recentes) + ESPACEMENT - now : 0;
    const attente = Math.max(parFenetre, parEspacement, 0);
    if (attente === 0) {
      await ecrireConfig(db, "api_football_minute", JSON.stringify([...recentes, now]));
      return;
    }
    if (now + attente > limite) {
      const b = JSON.parse((await lireConfig(db, "api_football_blocage")) ?? "null") as { le: number; motif: string } | null;
      const motif = b && b.le > now - 60_000 ? ` API-Football a demandé de ralentir à ${heureCourte(b.le)} (« ${b.motif} »).` : "";
      await noterJournal(db, { le: now, chemin: "(attente)", statut: 0, erreur: `encore ${Math.ceil(attente / 1000)} s à attendre${motif}` });
      throw new ErreurApiFoot(`Trop de requêtes vers API-Football en une minute : encore ${Math.ceil(attente / 1000)} s d'attente.${motif}`);
    }
    await dormir(attente);
  }
}

/** Limites lues dans les en-têtes de la dernière réponse (affichées par « Tester la connexion »). */
let dernieresLimites: { parMinute: number | null; restantMinute: number | null } = { parMinute: null, restantMinute: null };

/** Après un refus « trop de requêtes » de l'API : la minute en cours est considérée comme pleine. */
async function minutePleine(db: D1Database, motif: string): Promise<void> {
  await ecrireConfig(db, "api_football_minute", JSON.stringify(Array(PAR_MINUTE).fill(Date.now())));
  await ecrireConfig(db, "api_football_blocage", JSON.stringify({ le: Date.now(), motif }));
}

const heureCourte = (ms: number) => new Date(ms).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** Journal des 25 derniers appels (affiché dans l'Admin, pour comprendre un refus de l'API). */
export interface LigneJournalApi {
  le: number;
  chemin: string;
  statut: number;
  parMinute?: number | null;
  restant?: number | null;
  erreur?: string;
}
async function noterJournal(db: D1Database, l: LigneJournalApi): Promise<void> {
  const j = JSON.parse((await lireConfig(db, "api_football_journal")) ?? "[]") as LigneJournalApi[];
  await ecrireConfig(db, "api_football_journal", JSON.stringify([l, ...j].slice(0, 25)));
}
export async function journalApi(db: D1Database): Promise<LigneJournalApi[]> {
  return JSON.parse((await lireConfig(db, "api_football_journal")) ?? "[]") as LigneJournalApi[];
}

export async function requetesDuJour(db: D1Database): Promise<number> {
  const c = JSON.parse((await lireConfig(db, "api_football_compteur")) ?? "{}") as { jour?: string; n?: number };
  return c.jour === jourParis() ? (c.n ?? 0) : 0;
}

/**
 * Appel à l'API. Les erreurs (clé, quota, offre) arrivent avec un code 200 et un champ `errors`.
 * `attenteMax` : temps qu'on accepte d'attendre si la limite par minute est atteinte (court pour
 * un clic dans l'Admin, long pour la tâche planifiée). Un refus « trop de requêtes » est réessayé une fois.
 */
export async function appelApi<T = unknown>(env: Env, chemin: string, params: Record<string, string | number>, attenteMax = 20_000): Promise<T> {
  if (!env.API_FOOTBALL_KEY) throw new ErreurApiFoot("Clé API-Football absente (secret API_FOOTBALL_KEY).");
  const url = new URL(chemin, env.API_FOOTBALL_URL || URL_API);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  for (let essai = 0; ; essai++) {
    await attendreCreneau(env.DB, attenteMax);
    if (!(await compterRequete(env.DB))) throw new ErreurApiFoot(`Quota du jour atteint (${QUOTA_JOUR} requêtes).`);
    const rep = await fetch(url, { headers: { "x-apisports-key": env.API_FOOTBALL_KEY } });
    const json = (await rep.json().catch(() => null)) as { errors?: unknown; response?: unknown } | null;
    const e = json?.errors;
    const messages = Array.isArray(e) ? e.map(String) : e && typeof e === "object" ? Object.values(e).map(String) : [];
    const entete = (n: string) => (rep.headers.get(n) === null ? null : Number(rep.headers.get(n)));
    dernieresLimites = { parMinute: entete("x-ratelimit-limit"), restantMinute: entete("x-ratelimit-remaining") };
    await noterJournal(env.DB, {
      le: Date.now(), chemin: `${chemin}${url.search}`, statut: rep.status, parMinute: dernieresLimites.parMinute, restant: dernieresLimites.restantMinute,
      ...(messages.length ? { erreur: messages.join(" · ").slice(0, 200) } : !json ? { erreur: "réponse illisible" } : {}),
    });
    if (dernieresLimites.restantMinute !== null && dernieresLimites.restantMinute <= 0) await minutePleine(env.DB, "plus aucune requête restante pour cette minute");
    const tropVite = rep.status === 429 || messages.some((m) => /rate ?limit|too many|per minute/i.test(m));
    if (tropVite) {
      console.warn("API-Football refuse (limite) :", rep.status, messages.join(" · "));
      await minutePleine(env.DB, messages.join(" · ").slice(0, 160) || `code ${rep.status}`);
      if (essai === 0) continue;
      throw new ErreurApiFoot(`API-Football limite les requêtes (« ${messages.join(" · ") || `code ${rep.status}`} »). Nouvel essai automatique un peu plus tard.`);
    }
    if (!rep.ok || !json) throw new ErreurApiFoot(`API-Football a répondu ${rep.status}.`);
    if (messages.length) throw new ErreurApiFoot(messages.join(" · "));
    return json as T;
  }
}

// ───────── Formats de l'API (les champs utilisés seulement) ─────────

interface Score {
  home: number | null;
  away: number | null;
}
interface Fixture {
  fixture: { id: number; timestamp: number; status: { short: string } };
  league: { id: number; name: string };
  teams: { home: { name: string }; away: { name: string } };
  goals: Score;
  score?: { fulltime?: Score };
}
interface Cotes {
  bookmakers?: { name: string; bets?: { id: number; name: string; values?: { value: string; odd: string }[] }[] }[];
}

/** Cotes « vainqueur du match » de chaque bookmaker, puis probabilités du marché. */
async function probabilitesDuMatch(env: Env, fixtureId: number, attenteMax?: number): Promise<Probabilites | null> {
  const r = await appelApi<{ response?: Cotes[] }>(env, "/odds", { fixture: fixtureId, bet: 1 }, attenteMax);
  const lignes: CotesBookmaker[] = [];
  for (const b of r.response?.[0]?.bookmakers ?? []) {
    const pari = b.bets?.find((x) => x.id === 1 || /match winner/i.test(x.name));
    const v = (nom: string) => Number(pari?.values?.find((x) => x.value === nom)?.odd);
    if (pari) lignes.push({ home: v("Home"), draw: v("Draw"), away: v("Away") });
  }
  return probabilitesMarche(lignes);
}

// ───────── Sélection quotidienne ─────────

export interface BilanSelection {
  jour: string;
  le: number;
  matchsDuJour: number;
  candidats: number;
  retenus: string[];
  erreur?: string;
}

/** Choisit les 2 matchs d'un jour (AAAA-MM-JJ) et les propose. Remplace une proposition non entamée. */
export async function selectionnerJour(env: Env, jour: string, attenteMax = 20_000): Promise<BilanSelection> {
  const db = env.DB;
  const bilan: BilanSelection = { jour, le: Date.now(), matchsDuJour: 0, candidats: 0, retenus: [] };
  try {
    const r = await appelApi<{ response?: Fixture[] }>(env, "/fixtures", { date: jour, timezone: "Europe/Paris" }, attenteMax);
    const matchs = r.response ?? [];
    bilan.matchsDuJour = matchs.length;
    const candidats: Candidat[] = matchs
      .filter((m) => COMPETITIONS[m.league.id] && ["NS", "TBD"].includes(m.fixture.status.short))
      .map((m) => {
        const debut = m.fixture.timestamp * 1000;
        return { fixtureId: m.fixture.id, ligueId: m.league.id, equipe1: m.teams.home.name, equipe2: m.teams.away.name, debut, heureParis: heureParis(debut) };
      })
      .filter((c) => c.heureParis >= 12 && c.heureParis <= 23);
    // Les cotes coûtent une requête par match : seulement pour les 5 plus prometteurs.
    const prometteurs = [...candidats].sort((a, b) => interetDeBase(b) - interetDeBase(a)).filter((c) => interetDeBase(c) >= 45).slice(0, 4);
    const notes: (Candidat & { interet: number; p: Probabilites })[] = [];
    // Un match dont les cotes n'arrivent pas est simplement écarté ; on n'abandonne que si aucun n'a pu être noté.
    let derniereErreur: Error | null = null;
    for (const c of prometteurs) {
      try {
        const p = await probabilitesDuMatch(env, c.fixtureId, attenteMax);
        if (p) notes.push({ ...c, p, interet: interetFinal(c, p) });
      } catch (e) {
        derniereErreur = e as Error;
      }
    }
    if (!notes.length && derniereErreur) throw derniereErreur;
    bilan.candidats = notes.length;
    const retenus = choisir(notes, 2);

    // Une proposition déjà faite pour ce jour, sans pari, est remplacée.
    const debutJour = heureDeParis(jour, 0);
    const finJour = debutJour + 24 * 3600 * 1000;
    await db
      .prepare("DELETE FROM rencontres WHERE source = 'api' AND statut = 'brouillon' AND debut >= ? AND debut < ? AND id NOT IN (SELECT rencontre_id FROM paris)")
      .bind(debutJour, finJour)
      .run();
    const ouverture = heureDeParis(veille(jour), 20); // la veille à 20 h
    const now = Date.now();
    for (const c of notes) {
      const choisi = retenus.includes(c);
      const cotes = nosCotes(c.p);
      await db
        .prepare(
          `INSERT OR IGNORE INTO rencontres (sport, competition, equipe1, equipe2, debut, cote1, coteN, cote2, statut, cree_le,
             source, fixture_id, ligue_id, selection, interet, ouverture_auto, cotes_marche, cotes_maj)
           VALUES ('Football', ?, ?, ?, ?, ?, ?, ?, 'brouillon', ?, 'api', ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          COMPETITIONS[c.ligueId].nom, nomEquipe(c.equipe1), nomEquipe(c.equipe2), c.debut, cotes.cote1, cotes.coteN, cotes.cote2, now,
          c.fixtureId, c.ligueId, choisi ? 1 : 0, c.interet, choisi ? ouverture : null, JSON.stringify(c.p), now,
        )
        .run();
      if (choisi) bilan.retenus.push(`${nomEquipe(c.equipe1)} – ${nomEquipe(c.equipe2)}`);
    }
  } catch (e) {
    bilan.erreur = (e as Error).message;
  }
  // Sélection réussie : faite pour ce jour. Ratée : la tâche planifiée la retente un peu plus tard.
  if (bilan.erreur) {
    const quand = Date.now() + REESSAI_SELECTION;
    await ecrireConfig(db, "paris_selection_reessai", String(quand));
    bilan.erreur += ` Nouvel essai automatique vers ${new Date(quand).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" })}.`;
  }
  else await ecrireConfig(db, "paris_selection_jour", jour);
  await ecrireConfig(db, "paris_selection_bilan", JSON.stringify(bilan));
  return bilan;
}

export async function dernierBilan(db: D1Database): Promise<BilanSelection | null> {
  const v = await lireConfig(db, "paris_selection_bilan");
  return v ? (JSON.parse(v) as BilanSelection) : null;
}

/** Recalcule les cotes d'une rencontre importée (les paris déjà pris gardent leur cote). */
export async function rafraichirCotes(env: Env, id: number, fixtureId: number, attenteMax?: number): Promise<boolean> {
  const p = await probabilitesDuMatch(env, fixtureId, attenteMax);
  if (!p) return false;
  const c = nosCotes(p);
  await env.DB.prepare("UPDATE rencontres SET cote1 = ?, coteN = ?, cote2 = ?, cotes_marche = ?, cotes_maj = ? WHERE id = ? AND statut IN ('brouillon', 'ouverte')")
    .bind(c.cote1, c.coteN, c.cote2, JSON.stringify(p), Date.now(), id)
    .run();
  return true;
}

// ───────── Tâche planifiée (toutes les 15 minutes) ─────────

export async function tacheParisFoot(env: Env): Promise<{ ouvertes: number; reglees: number; erreur?: string }> {
  const bilan: { ouvertes: number; reglees: number; erreur?: string } = { ouvertes: 0, reglees: 0 };
  if (!env.API_FOOTBALL_KEY) return bilan;
  const db = env.DB;
  const now = Date.now();
  try {
    // 1) Ouverture automatique des matchs retenus (la veille à 20 h).
    const o = await db
      .prepare("UPDATE rencontres SET statut = 'ouverte' WHERE source = 'api' AND selection = 1 AND statut = 'brouillon' AND ouverture_auto IS NOT NULL AND ouverture_auto <= ?1 AND debut > ?1")
      .bind(now)
      .run();
    bilan.ouvertes = o.meta.changes ?? 0;

    // 2) Sélection du lendemain, une fois par jour, à partir de 10 h.
    const demain = jourParis(now + 24 * 3600 * 1000);
    const ATTENTE_TACHE = 70_000; // la tâche planifiée peut patienter
    const reessai = Number((await lireConfig(db, "paris_selection_reessai")) ?? 0);
    if (heureParis(now) >= 10 && now >= reessai && (await lireConfig(db, "paris_selection_jour")) !== demain) await selectionnerJour(env, demain, ATTENTE_TACHE);

    // 3) Le jour du match, à partir de 8 h : cotes recalculées une fois.
    if (heureParis(now) >= 8) {
      const huitHeures = heureDeParis(jourParis(now), 8);
      const aJour = await db
        .prepare(
          `SELECT id, fixture_id FROM rencontres WHERE source = 'api' AND selection = 1 AND statut IN ('brouillon', 'ouverte')
             AND debut > ?1 AND debut < ?2 AND (cotes_maj IS NULL OR cotes_maj < ?3) LIMIT 3`,
        )
        .bind(now, heureDeParis(jourParis(now), 0) + 24 * 3600 * 1000, huitHeures)
        .all<{ id: number; fixture_id: number }>();
      for (const r of aJour.results) await rafraichirCotes(env, r.id, r.fixture_id, ATTENTE_TACHE).catch(() => false);
    }

    // 4) Résultats : à partir de 1 h 55 après le coup d'envoi.
    const aRegler = await db
      .prepare("SELECT id, fixture_id, statut, selection, debut FROM rencontres WHERE source = 'api' AND statut IN ('brouillon', 'ouverte') AND debut < ? ORDER BY debut LIMIT 20")
      .bind(now - 115 * 60_000)
      .all<{ id: number; fixture_id: number; statut: string; selection: number; debut: number }>();
    const aLire: typeof aRegler.results = [];
    for (const r of aRegler.results) {
      // Remplaçante jamais retenue, ou match jamais ouvert : rien à régler, on range.
      if (r.selection === 0 || r.statut === "brouillon") {
        const paris = await db.prepare("SELECT COUNT(*) AS n FROM paris WHERE rencontre_id = ?").bind(r.id).first<{ n: number }>();
        if (!paris?.n) {
          await db.prepare("DELETE FROM rencontres WHERE id = ?").bind(r.id).run();
          continue;
        }
      }
      aLire.push(r);
    }
    // Une seule requête pour tous les matchs à lire (paramètre `ids`, jusqu'à 20).
    const lus = aLire.length
      ? ((await appelApi<{ response?: Fixture[] }>(env, "/fixtures", { ids: aLire.map((r) => r.fixture_id).join("-") }, ATTENTE_TACHE)).response ?? [])
      : [];
    for (const r of aLire) {
      const f = lus.find((x) => x.fixture.id === r.fixture_id);
      if (!f) continue;
      const issue = issueDuMatch(f.fixture.status.short, f.score?.fulltime ?? null, f.goals);
      if (issue === "annuler" || (issue === null && now - r.debut > 3 * 86_400_000)) {
        await annulerRencontre(db, r.id);
        bilan.reglees++;
      } else if (issue) {
        await reglerRencontre(db, r.id, issue);
        bilan.reglees++;
      }
    }
  } catch (e) {
    bilan.erreur = (e as Error).message;
    console.error("paris foot", e);
  }
  return bilan;
}

/** Bouton « Tester la connexion » : état du compte API-Football. */
export async function etatCompte(env: Env): Promise<{ plan: string; requetes: number; limite: number; parMinute: number | null }> {
  const r = await appelApi<{ response?: { subscription?: { plan?: string }; requests?: { current?: number; limit_day?: number } } }>(env, "/status", {});
  return { plan: r.response?.subscription?.plan ?? "?", requetes: r.response?.requests?.current ?? 0, limite: r.response?.requests?.limit_day ?? 0, parMinute: dernieresLimites.parMinute };
}
