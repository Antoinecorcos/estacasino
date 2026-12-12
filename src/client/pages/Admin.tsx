import { useEffect, useState } from "react";
import type { ConfigAvatar } from "../../shared/avatar";
import { trouverProduit } from "../../shared/boutique";
import { formatJetons, formatPrix } from "../../shared/regles";
import { api } from "../api";
import { AdminEvenements } from "../components/AdminEvenements";
import { AdminNoel } from "../components/AdminNoel";
import { AdminParis } from "../components/AdminParis";
import { Avatar } from "../components/Avatar";
import { Page } from "../components/Elements";
import { useSession } from "../session";

interface Resume {
  joueurs: number;
  inscritsSemaine: number;
  actifsSemaine: number;
  achats: { n: number; total: number };
  jetonsEnCirculation: number;
}
interface LigneJoueur {
  id: string;
  pseudo: string;
  solde: number;
  role: string;
  suspendu: number;
  cache_classement: number;
  cree_le: number;
  supprime_le: number | null;
}
interface Fiche {
  joueur: LigneJoueur & { avatar: ConfigAvatar; theme: string; suspendu_motif: string | null; date_naissance: string; bonus_serie: number };
  saison: { nom: string; stats: { gains_nets: number; mains: number } | null } | null;
  transactions: { montant: number; type: string; jeu: string | null; room: string | null; le: number }[];
  achats: { produit: string; montant_centimes: number; stripe_session: string; le: number }[];
  inventaire: { piece: string; origine: string; le: number }[];
  sessionsActives: number;
  forfait: boolean;
  comptesLies: (LigneJoueur & { via: string })[];
}
interface Entree {
  action: string;
  details: string | null;
  le: number;
  admin: string;
  joueur: string | null;
}

const date = (ms: number) => new Date(ms).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
const LIBELLES_ACTION: Record<string, string> = {
  credit_jetons: "Jetons ajoutés",
  retrait_jetons: "Jetons retirés",
  mot_de_passe_provisoire: "Mot de passe provisoire",
  suspension: "Suspension",
  nouvelle_saison: "Nouvelle saison",
  evenement_cree: "Événement créé",
  evenement_modifie: "Événement modifié",
  evenement_visibilite: "Visibilité d'un événement",
  evenement_supprime: "Événement supprimé",
  evenement_cloture: "Classement clôturé",
  fin_saison_programmee: "Fin de saison programmée",
  paris_visibilite: "Option paris sportifs",
  rencontre_creee: "Rencontre créée",
  rencontre_reglee: "Rencontre réglée",
  rencontre_annulee: "Rencontre annulée",
  reactivation: "Réactivation",
  classement_masque: "Masqué des classements",
  classement_visible: "Remis dans les classements",
  mode_noel: "Mode Noël",
};

function statut(j: LigneJoueur): string {
  if (j.supprime_le) return "Supprimé";
  if (j.suspendu) return "Suspendu";
  const base = j.role === "admin" ? "Admin" : "Actif";
  return j.cache_classement ? `${base} · hors classement` : base;
}

export function Admin() {
  const { moi, notifier } = useSession();
  const [resume, setResume] = useState<Resume | null>(null);
  const [q, setQ] = useState("");
  const [liste, setListe] = useState<LigneJoueur[]>([]);
  const [fiche, setFiche] = useState<Fiche | null>(null);
  const [journal, setJournal] = useState<Entree[]>([]);
  const [provisoire, setProvisoire] = useState<string | null>(null);
  const [motif, setMotif] = useState("");
  const [montantJetons, setMontantJetons] = useState("");
  const [motifJetons, setMotifJetons] = useState("");

  const chercher = (texte: string) => void api<{ joueurs: LigneJoueur[] }>(`/admin/joueurs?q=${encodeURIComponent(texte)}`).then((r) => setListe(r.joueurs));
  const ouvrir = (id: string) => {
    setProvisoire(null);
    setMotif("");
    void api<Fiche>(`/admin/joueurs/${id}`).then(setFiche);
  };
  const recharger = () => {
    void api<Resume>("/admin/resume").then(setResume);
    void api<{ journal: Entree[] }>("/admin/journal").then((r) => setJournal(r.journal));
  };

  useEffect(() => {
    if (moi?.role !== "admin") return;
    recharger();
    chercher("");
  }, [moi?.role]);
  useEffect(() => {
    const t = setTimeout(() => chercher(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  if (moi?.role !== "admin") {
    return (
      <Page etroite>
        <h1 style={{ fontSize: 34 }}>Accès réservé</h1>
        <p className="muet">Cette page est réservée à l'équipe Estacasino.</p>
      </Page>
    );
  }

  const motDePasse = async () => {
    if (!fiche || !confirm(`Générer un mot de passe provisoire pour ${fiche.joueur.pseudo} ? Il sera déconnecté partout.`)) return;
    try {
      const r = await api<{ mdp: string }>(`/admin/joueurs/${fiche.joueur.id}/mdp`, { corps: {} });
      setProvisoire(r.mdp);
      recharger();
    } catch (e) {
      notifier((e as Error).message, true);
    }
  };
  const ajusterJetons = async (signe: 1 | -1) => {
    if (!fiche) return;
    const montant = signe * Math.abs(Math.trunc(Number(montantJetons)));
    if (!montant) return notifier("Indiquez un montant.", true);
    const verbe = signe > 0 ? "Ajouter" : "Retirer";
    if (!confirm(`${verbe} ${formatJetons(Math.abs(montant))} jetons à ${fiche.joueur.pseudo} ?`)) return;
    try {
      const r = await api<{ solde: number }>(`/admin/joueurs/${fiche.joueur.id}/jetons`, { corps: { montant, motif: motifJetons } });
      notifier(`${signe > 0 ? "Ajouté" : "Retiré"} : ${formatJetons(Math.abs(montant))} jetons. Nouveau solde : ${formatJetons(r.solde)}.`);
      setMontantJetons("");
      setMotifJetons("");
      ouvrir(fiche.joueur.id);
      chercher(q);
      recharger();
    } catch (e) {
      notifier((e as Error).message, true);
    }
  };

  const suspendre = async (suspendu: boolean) => {
    if (!fiche) return;
    try {
      await api(`/admin/joueurs/${fiche.joueur.id}/suspendre`, { corps: { suspendu, motif } });
      notifier(suspendu ? "Compte suspendu." : "Compte réactivé.");
      ouvrir(fiche.joueur.id);
      chercher(q);
      recharger();
    } catch (e) {
      notifier((e as Error).message, true);
    }
  };

  const masquerClassement = async (cache: boolean) => {
    if (!fiche) return;
    try {
      await api(`/admin/joueurs/${fiche.joueur.id}/classement`, { corps: { cache } });
      notifier(cache ? `${fiche.joueur.pseudo} n'apparaît plus dans les classements.` : `${fiche.joueur.pseudo} est de retour dans les classements.`);
      ouvrir(fiche.joueur.id);
      chercher(q);
    } catch (e) {
      notifier((e as Error).message, true);
    }
  };

  const tuiles: [string, string][] = resume
    ? [
        ["Joueurs", formatJetons(resume.joueurs)],
        ["Inscrits (7 j)", formatJetons(resume.inscritsSemaine)],
        ["Actifs (7 j)", formatJetons(resume.actifsSemaine)],
        ["Achats", `${resume.achats.n} · ${formatPrix(resume.achats.total)}`],
        ["Jetons en circulation", formatJetons(resume.jetonsEnCirculation)],
      ]
    : [];

  return (
    <Page>
      <div className="pile" style={{ gap: 24 }}>
        <div className="pile" style={{ gap: 6 }}>
          <div className="surtitre">Administration</div>
          <h1 style={{ fontSize: 40 }}>Coulisses</h1>
        </div>
        <div className="tuiles-admin">
          {tuiles.map(([l, v]) => (
            <div key={l} className="carte-ui tuile-admin">
              <span className="surtitre">{l}</span>
              <b className="num">{v}</b>
            </div>
          ))}
        </div>

        <div className="grille-admin">
          <section className="carte-ui encart">
            <label htmlFor="admin-q" style={{ fontWeight: 600 }}>Chercher un joueur</label>
            <input id="admin-q" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pseudo…" autoComplete="off" />
            <div style={{ overflowX: "auto" }}>
              <table className="tableau">
                <thead>
                  <tr>
                    <th scope="col">Pseudo</th>
                    <th scope="col" style={{ textAlign: "right" }}>Solde</th>
                    <th scope="col">Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {liste.map((j) => (
                    <tr key={j.id} className={fiche?.joueur.id === j.id ? "moi" : undefined}>
                      <td>
                        <button type="button" className="btn-lien" onClick={() => ouvrir(j.id)}>{j.pseudo}</button>
                      </td>
                      <td className="num" style={{ textAlign: "right" }}>{formatJetons(j.solde)}</td>
                      <td className={j.suspendu || j.supprime_le ? "muet" : undefined}>{statut(j)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {liste.length === 0 && <p className="muet" style={{ padding: 12 }}>Aucun joueur trouvé.</p>}
            </div>
          </section>

          <section className="carte-ui encart">
            {!fiche ? (
              <p className="muet">Choisissez un joueur pour voir sa fiche.</p>
            ) : (
              <div className="pile" style={{ gap: 16 }}>
                <div className="rangee" style={{ gap: 14, flexWrap: "nowrap" }}>
                  <Avatar config={fiche.joueur.avatar} taille={64} />
                  <div className="pile" style={{ gap: 2 }}>
                    <h2 style={{ fontSize: 26 }}>{fiche.joueur.pseudo}</h2>
                    <span className="muet" style={{ fontSize: 13 }}>
                      {statut(fiche.joueur)} · inscrit le {date(fiche.joueur.cree_le)} · né(e) le {fiche.joueur.date_naissance} · {fiche.sessionsActives} session(s) active(s)
                    </span>
                    {fiche.joueur.suspendu_motif && <span className="accent" style={{ fontSize: 13 }}>Motif : {fiche.joueur.suspendu_motif}</span>}
                  </div>
                </div>
                <div className="rangee" style={{ gap: 24 }}>
                  <div className="stat"><span className="surtitre">Solde</span><b>{formatJetons(fiche.joueur.solde)}</b></div>
                  {fiche.saison && (
                    <div className="stat">
                      <span className="surtitre">{fiche.saison.nom}</span>
                      <b>{fiche.saison.stats ? `${formatJetons(fiche.saison.stats.gains_nets)} · ${fiche.saison.stats.mains} partie${fiche.saison.stats.mains > 1 ? "s" : ""}` : "—"}</b>
                    </div>
                  )}
                  <div className="stat"><span className="surtitre">Série bonus</span><b>{fiche.joueur.bonus_serie} j</b></div>
                  <div className="stat"><span className="surtitre">Forfait saison</span><b>{fiche.forfait ? "Actif" : "—"}</b></div>
                </div>

                {fiche.comptesLies.length > 0 && (
                  <div className="pile comptes-lies" style={{ gap: 6 }}>
                    <h3 className="surtitre">Comptes liés ({fiche.comptesLies.length})</h3>
                    <span className="muet" style={{ fontSize: 12 }}>
                      Même appareil ou même connexion. Une même adresse IP peut être partagée (famille, bureau, réseau mobile) : à croiser avec le reste.
                    </span>
                    {fiche.comptesLies.map((l) => (
                      <button key={l.id} type="button" className="ligne-admin ligne-cliquable" onClick={() => ouvrir(l.id)}>
                        <span>{l.pseudo}</span>
                        <span className="badge">{l.via.split(",").map((v) => (v === "ip" ? "IP" : "Appareil")).join(" + ")}</span>
                        <span className="num">{formatJetons(l.solde)}</span>
                        <span className="muet">{statut(l)} · {date(l.cree_le)}</span>
                      </button>
                    ))}
                  </div>
                )}

                {!fiche.joueur.supprime_le && (
                  <div className="pile" style={{ gap: 10 }}>
                    <div className="rangee" style={{ gap: 8 }}>
                      <button type="button" className="btn btn-petit" onClick={() => void motDePasse()}>Mot de passe provisoire</button>
                      {fiche.joueur.role !== "admin" &&
                        (fiche.joueur.suspendu ? (
                          <button type="button" className="btn btn-petit btn-contour" onClick={() => void suspendre(false)}>Réactiver le compte</button>
                        ) : (
                          <>
                            <input className="input" style={{ height: 36, flex: 1, minWidth: 160 }} value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Motif de suspension (visible par le joueur)" aria-label="Motif de suspension" />
                            <button type="button" className="btn btn-petit" onClick={() => void suspendre(true)}>Suspendre</button>
                          </>
                        ))}
                    </div>
                    <div className="rangee" style={{ gap: 8, alignItems: "center" }}>
                      {fiche.joueur.cache_classement ? (
                        <button type="button" className="btn btn-petit btn-contour" onClick={() => void masquerClassement(false)}>Remettre dans les classements</button>
                      ) : (
                        <button type="button" className="btn btn-petit" onClick={() => void masquerClassement(true)}>Masquer des classements</button>
                      )}
                      <span className="muet" style={{ fontSize: 12, flex: 1, minWidth: 180 }}>
                        {fiche.joueur.cache_classement
                          ? "Masqué : il joue normalement mais n'apparaît dans aucun classement et ne peut pas remporter de titre."
                          : "Le compte joue normalement mais disparaît des classements (général, par jeu, événements) et des titres de fin de saison. Ses gains restent gardés."}
                      </span>
                    </div>
                    <div className="ajustement-jetons">
                      <span className="surtitre">Ajouter ou retirer des jetons</span>
                      <div className="rangee" style={{ gap: 8 }}>
                        <input
                          className="input" style={{ height: 36, width: 130 }} inputMode="numeric" placeholder="Montant" aria-label="Montant de jetons"
                          value={montantJetons} onChange={(e) => setMontantJetons(e.target.value.replace(/[^0-9]/g, ""))}
                        />
                        <input
                          className="input" style={{ height: 36, flex: 1, minWidth: 160 }} placeholder="Motif (gardé dans le journal)" aria-label="Motif"
                          value={motifJetons} onChange={(e) => setMotifJetons(e.target.value)}
                        />
                        <button type="button" className="btn btn-petit btn-principal" disabled={!montantJetons || !motifJetons.trim()} onClick={() => void ajusterJetons(1)}>Ajouter</button>
                        <button type="button" className="btn btn-petit" disabled={!montantJetons || !motifJetons.trim()} onClick={() => void ajusterJetons(-1)}>Retirer</button>
                      </div>
                      <span className="muet" style={{ fontSize: 12 }}>Jetons gratuits, sans effet sur les gains de saison ni le classement.</span>
                    </div>
                    {provisoire && (
                      <div className="succes">
                        Mot de passe provisoire : <strong className="num" style={{ userSelect: "all" }}>{provisoire}</strong>. Transmettez-le au joueur : il ne sera plus affiché.
                      </div>
                    )}
                  </div>
                )}

                <div className="pile" style={{ gap: 6 }}>
                  <h3 className="surtitre">Achats ({fiche.achats.length})</h3>
                  {fiche.achats.length === 0 ? (
                    <p className="muet" style={{ fontSize: 13 }}>Aucun achat.</p>
                  ) : (
                    fiche.achats.map((a) => (
                      <div key={a.stripe_session} className="ligne-admin">
                        <span>{trouverProduit(a.produit)?.nom ?? a.produit}</span>
                        <span className="num">{formatPrix(a.montant_centimes)}</span>
                        <span className="muet">{date(a.le)}</span>
                      </div>
                    ))
                  )}
                </div>
                <div className="pile" style={{ gap: 6 }}>
                  <h3 className="surtitre">Derniers mouvements de jetons</h3>
                  <div className="liste-defilante">
                    {fiche.transactions.map((t, i) => (
                      <div key={i} className="ligne-admin">
                        <span>{t.type}{t.jeu ? ` · ${t.jeu}` : ""}{t.room ? ` · ${t.room}` : ""}</span>
                        <span className="num" style={{ color: t.montant >= 0 ? "var(--accent)" : "var(--carmin-clair)" }}>
                          {t.montant > 0 ? "+" : ""}
                          {formatJetons(t.montant)}
                        </span>
                        <span className="muet">{date(t.le)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        <AdminEvenements apres={recharger} />

        <AdminNoel />

        <AdminParis />

        <CarteSaison apres={recharger} />

        <section className="carte-ui encart">
          <h2 className="surtitre">Journal des actions d'administration</h2>
          {journal.length === 0 ? (
            <p className="muet" style={{ fontSize: 13 }}>Aucune action pour l'instant.</p>
          ) : (
            journal.map((e, i) => (
              <div key={i} className="ligne-admin">
                <span>
                  <strong>{e.admin}</strong> · {LIBELLES_ACTION[e.action] ?? e.action}
                  {e.joueur ? ` · ${e.joueur}` : ""}
                  {e.details
                    ? (() => {
                        const d = JSON.parse(e.details) as { motif?: string; montant?: number };
                        return `${d.montant ? ` · ${d.montant > 0 ? "+" : ""}${formatJetons(d.montant)}` : ""}${d.motif ? ` · ${d.motif}` : ""}`;
                      })()
                    : ""}
                </span>
                <span className="muet">{date(e.le)}</span>
              </div>
            ))
          )}
        </section>
      </div>
    </Page>
  );
}

interface EtatSaison {
  courante: { id: number; nom: string; debut: number; fin: number } | null;
  recompenses: { general: number; parJeu: number } | null;
  suivante: { id: number; nom: string; debut: number; fin: number } | null;
  prochainId: number;
  joueurs: { n: number; total: number };
  classes: number;
  forfaits: number;
}

const champDate = (ms: number) => {
  const d = new Date(ms);
  const z = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
};
const dateLongue = (ms: number) => new Date(ms).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/** Saison : fin programmée avec récompenses des champions, ou passage immédiat. */
function CarteSaison({ apres }: { apres: () => void }) {
  const { notifier, rafraichir } = useSession();
  const [etat, setEtat] = useState<EtatSaison | null>(null);
  const [edition, setEdition] = useState(false);
  const [finProgrammee, setFinProgrammee] = useState("");
  const [nomSuivante, setNomSuivante] = useState("");
  const [general, setGeneral] = useState("25000");
  const [parJeu, setParJeu] = useState("10000");
  // Passage immédiat
  const [nom, setNom] = useState("");
  const [remettre, setRemettre] = useState(false);
  const [solde, setSolde] = useState("20000");
  const [recompenser, setRecompenser] = useState(true);
  const [fin, setFin] = useState("2027-12-31");
  const [confirmation, setConfirmation] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const charger = () =>
    void api<EtatSaison>("/admin/saison").then((e) => {
      setEtat(e);
      const suivant = e.suivante?.nom ?? `Saison ${e.prochainId - 1}`;
      setNom(suivant);
      setNomSuivante(suivant);
      if (e.recompenses) {
        setGeneral(String(e.recompenses.general));
        setParJeu(String(e.recompenses.parJeu));
      }
      setFinProgrammee(champDate(e.suivante?.debut ?? Date.now() + 7 * 24 * 3600 * 1000));
      setEdition(false);
    });
  useEffect(charger, []);
  if (!etat) return null;
  const recompenses = { general: Number(general), parJeu: Number(parJeu) };

  const programmer = async () => {
    setEnvoi(true);
    try {
      await api("/admin/saison/programmer", { corps: { fin: new Date(finProgrammee).getTime(), nom: nomSuivante, recompenses } });
      notifier(`Fin programmée : « ${nomSuivante} » commencera ${dateLongue(new Date(finProgrammee).getTime())}.`);
      charger();
      apres();
    } catch (e) {
      notifier((e as Error).message, true);
    } finally {
      setEnvoi(false);
    }
  };

  const lancer = async () => {
    setEnvoi(true);
    try {
      await api("/admin/saison/nouvelle", { corps: { nom, confirmation, solde: remettre ? Number(solde) : null, fin, recompenses: recompenser ? recompenses : null } });
      notifier(`« ${nom} » a commencé${recompenser ? " ; les champions ont été récompensés" : ""}${remettre ? ` ; tous les soldes sont à ${formatJetons(Number(solde))} jetons` : ""}.`);
      setConfirmation("");
      charger();
      apres();
      await rafraichir();
    } catch (e) {
      notifier((e as Error).message, true);
    } finally {
      setEnvoi(false);
    }
  };

  const champsRecompenses = (
    <div className="rangee" style={{ gap: 10 }}>
      <label className="champ" style={{ flex: "1 1 180px" }}>
        <span>Jetons pour le champion du classement général</span>
        <input className="input" inputMode="numeric" value={general} onChange={(e) => setGeneral(e.target.value.replace(/\D/g, ""))} />
      </label>
      <label className="champ" style={{ flex: "1 1 180px" }}>
        <span>Jetons pour le premier de chaque jeu (s'il n'est pas déjà champion)</span>
        <input className="input" inputMode="numeric" value={parJeu} onChange={(e) => setParJeu(e.target.value.replace(/\D/g, ""))} />
      </label>
    </div>
  );

  return (
    <section className="carte-ui encart carte-saison">
      <h2 className="surtitre">Saison</h2>
      <p style={{ margin: 0, fontSize: 14 }}>
        En cours : <strong>{etat.courante ? `« ${etat.courante.nom} »` : "aucune"}</strong>
        {etat.courante && <span className="muet"> · depuis le {date(etat.courante.debut)} · {etat.classes} joueur(s) au classement</span>}
      </p>

      {etat.suivante && !edition ? (
        <div className="fin-programmee">
          <strong>Fin programmée : {dateLongue(etat.suivante.debut)}</strong>
          <span>
            « {etat.courante?.nom} » se termine et « {etat.suivante.nom} » commence à la même minute.
            {etat.recompenses &&
              ` Récompenses : ${formatJetons(etat.recompenses.general)} jetons au champion du classement général, ${formatJetons(etat.recompenses.parJeu)} au premier de chaque jeu (blackjack, roulette, poker, machine) s'il est différent, et un badge de champion pour chacun pendant la saison suivante. Versées automatiquement dans le quart d'heure qui suit.`}
          </span>
          <button type="button" className="btn btn-petit" style={{ alignSelf: "flex-start" }} onClick={() => setEdition(true)}>Modifier</button>
        </div>
      ) : (
        <div className="form-evenement">
          <strong>Programmer la fin de la saison</strong>
          <div className="rangee" style={{ gap: 10 }}>
            <label className="champ" style={{ flex: "1 1 200px" }}>
              <span>Fin de « {etat.courante?.nom} »</span>
              <input className="input" type="datetime-local" value={finProgrammee} onChange={(e) => setFinProgrammee(e.target.value)} />
            </label>
            <label className="champ" style={{ flex: "1 1 180px" }}>
              <span>Saison suivante</span>
              <input className="input" value={nomSuivante} onChange={(e) => setNomSuivante(e.target.value)} maxLength={40} />
            </label>
          </div>
          {champsRecompenses}
          <div className="rangee" style={{ gap: 8 }}>
            <button type="button" className="btn btn-principal" disabled={envoi || !nomSuivante.trim() || !finProgrammee} onClick={() => void programmer()}>Programmer</button>
            {etat.suivante && <button type="button" className="btn" onClick={() => setEdition(false)}>Annuler</button>}
          </div>
        </div>
      )}

      <details className="passage-immediat">
        <summary>Passer à une nouvelle saison maintenant</summary>
        <div className="pile" style={{ gap: 12, marginTop: 12 }}>
          <div className="rangee" style={{ gap: 10, alignItems: "flex-end" }}>
            <label className="champ" style={{ flex: "1 1 180px" }}>
              <span>Nom de la nouvelle saison</span>
              <input className="input" value={nom} onChange={(e) => setNom(e.target.value)} maxLength={40} />
            </label>
            <label className="champ" style={{ flex: "1 1 160px" }}>
              <span>Fin prévue</span>
              <input className="input" type="date" value={fin} onChange={(e) => setFin(e.target.value)} />
            </label>
          </div>
          <label className="case">
            <input type="checkbox" checked={recompenser} onChange={(e) => setRecompenser(e.target.checked)} />
            <span>Récompenser les champions de la saison qui se termine (montants ci-dessus)</span>
          </label>
          {recompenser && champsRecompenses}
          <label className="case">
            <input type="checkbox" checked={remettre} onChange={(e) => setRemettre(e.target.checked)} />
            <span>
              Remettre tous les soldes à{" "}
              <input className="input" style={{ width: 110, height: 32, display: "inline-block" }} inputMode="numeric" value={solde} onChange={(e) => setSolde(e.target.value.replace(/[^0-9]/g, ""))} disabled={!remettre} />{" "}
              jetons ({etat.joueurs.n} joueurs, {formatJetons(etat.joueurs.total)} jetons aujourd'hui). Sinon, les soldes sont conservés.
            </span>
          </label>
          <p className="muet" style={{ fontSize: 13, margin: 0 }}>
            La saison en cours est clôturée maintenant et son classement archivé ; la nouvelle commence avec un classement vide.
            {etat.suivante && ` La fin programmée (« ${etat.suivante.nom} ») est remplacée.`}
            {etat.forfaits > 0 && ` ${etat.forfaits} forfait(s) saison de la saison en cours expireront.`} À faire quand personne n'est attablé.
          </p>
          <div className="rangee" style={{ gap: 10, alignItems: "flex-end" }}>
            <label className="champ" style={{ flex: "1 1 220px" }}>
              <span>Pour confirmer, retapez « {nom} »</span>
              <input className="input" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} autoComplete="off" />
            </label>
            <button type="button" className="btn btn-principal" disabled={envoi || !nom.trim() || confirmation.trim() !== nom.trim() || (remettre && !solde)} onClick={() => void lancer()}>
              {envoi ? "Passage en cours…" : `Passer à « ${nom} »`}
            </button>
          </div>
        </div>
      </details>
    </section>
  );
}
