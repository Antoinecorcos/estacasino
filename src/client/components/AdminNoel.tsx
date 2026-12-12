import { useEffect, useState } from "react";
import type { ConfigNoel, EtatNoel } from "../../shared/noel";
import { api } from "../api";
import { useSession } from "../session";

// Mode Noël dans l'espace Admin : interrupteur et période (heure de Paris = heure locale de l'admin).

const ETATS: { id: EtatNoel; nom: string }[] = [
  { id: "off", nom: "Désactivé" },
  { id: "admins", nom: "Aperçu (admins)" },
  { id: "tous", nom: "Activé" },
];

const versChamp = (ms: number) => {
  const d = new Date(ms);
  const z = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
};
const date = (ms: number) => new Date(ms).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });

export function AdminNoel() {
  const { notifier, rafraichir } = useSession();
  const [config, setConfig] = useState<ConfigNoel | null>(null);
  const [debut, setDebut] = useState("");
  const [fin, setFin] = useState("");
  const charger = () =>
    void api<ConfigNoel>("/admin/noel").then((c) => {
      setConfig(c);
      setDebut(versChamp(c.debut));
      setFin(versChamp(c.fin));
    });
  useEffect(charger, []);
  if (!config) return null;

  const enregistrer = async (etat: EtatNoel) => {
    try {
      await api("/admin/noel", { corps: { etat, debut: new Date(debut).getTime(), fin: new Date(fin).getTime() } });
      notifier(etat === "off" ? "Mode Noël désactivé." : etat === "admins" ? "Mode Noël en aperçu pour les admins." : "Mode Noël programmé pour tous.");
      charger();
      await rafraichir();
    } catch (e) {
      notifier((e as Error).message, true);
    }
  };
  const now = Date.now();
  const modifie = versChamp(config.debut) !== debut || versChamp(config.fin) !== fin;

  return (
    <section className="carte-ui encart admin-evenements">
      <div className="rangee" style={{ justifyContent: "space-between", gap: 10 }}>
        <h2 className="surtitre">Mode Noël 🎄</h2>
        <div className="onglets petits" role="group" aria-label="Mode Noël">
          {ETATS.map((e) => (
            <button key={e.id} type="button" aria-pressed={config.etat === e.id} onClick={() => config.etat !== e.id && void enregistrer(e.id)}>{e.nom}</button>
          ))}
        </div>
      </div>
      <p className="muet" style={{ fontSize: 13, margin: 0 }}>
        {config.etat === "off"
          ? "Désactivé : rien ne change pour personne."
          : config.etat === "admins"
            ? "Aperçu : seuls les admins voient la neige, la guirlande, la carte du lobby et reçoivent les cadeaux."
            : now < config.debut
              ? `Programmé : les joueurs le verront à partir du ${date(config.debut)} (les admins le voient déjà).`
              : now < config.fin
                ? `En cours pour tous jusqu'au ${date(config.fin)}.`
                : "Période terminée : plus rien n'est affiché."}{" "}
        Neige légère (hors tables de jeu, désactivable par chaque joueur), guirlande sous l'en-tête, carte de fêtes dans le lobby. À sa première visite, chaque joueur reçoit le thème de table « Noël », un bonnet et un pull de Noël pour son avatar, qu'il garde ensuite. Aucun effet sur le jeu ni sur les jetons.
      </p>
      <div className="rangee" style={{ gap: 10, alignItems: "flex-end" }}>
        <div className="champ">
          <label htmlFor="noel-debut">Début</label>
          <input id="noel-debut" className="input" type="datetime-local" value={debut} onChange={(e) => setDebut(e.target.value)} />
        </div>
        <div className="champ">
          <label htmlFor="noel-fin">Fin</label>
          <input id="noel-fin" className="input" type="datetime-local" value={fin} onChange={(e) => setFin(e.target.value)} />
        </div>
        <button type="button" className="btn btn-petit" disabled={!modifie} onClick={() => void enregistrer(config.etat)}>Enregistrer les dates</button>
      </div>
    </section>
  );
}
