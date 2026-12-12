import { useEffect, useRef, useState } from "react";
import { trouverTheme } from "../../shared/themes";
import { api } from "../api";
import { Lien, useChemin } from "../router";
import { useSession } from "../session";
import { ApercuTheme } from "./ApercuTheme";
import { Avatar } from "./Avatar";

// Mode Noël (activé depuis l'Admin) : neige légère, guirlande sous l'en-tête, carte du lobby,
// et une fenêtre « cadeau » à la première visite (thème de table, bonnet et pull offerts).
// Rien de tout cela n'apparaît quand le mode est éteint.

const CLE_NEIGE = "esta_neige";
const CLE_CADEAU = "esta_noel_cadeau_vu";
const PAGE_JEU = /^\/(blackjack|machine|roulette(\/solo)?|room\/[A-Za-z]{5}|poker\/table\/[a-z0-9-]+)$/;

function lire(cle: string): string | null {
  try {
    return localStorage.getItem(cle);
  } catch {
    return null;
  }
}
function ecrire(cle: string, v: string): void {
  try {
    localStorage.setItem(cle, v);
  } catch {
    // stockage indisponible : tant pis, le choix vaut pour cette visite
  }
}

let ecouteurs: (() => void)[] = [];
function useNeigeActive(): [boolean, (v: boolean) => void] {
  const [actif, setActif] = useState(() => lire(CLE_NEIGE) !== "0");
  useEffect(() => {
    const f = () => setActif(lire(CLE_NEIGE) !== "0");
    ecouteurs.push(f);
    return () => {
      ecouteurs = ecouteurs.filter((x) => x !== f);
    };
  }, []);
  return [
    actif,
    (v) => {
      ecrire(CLE_NEIGE, v ? "1" : "0");
      setActif(v);
      for (const f of ecouteurs) f();
    },
  ];
}

/** Flocons qui tombent doucement, derrière le contenu (aucun clic intercepté). */
function Neige() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let l = 0;
    let h = 0;
    const redim = () => {
      l = window.innerWidth;
      h = window.innerHeight;
      canvas.width = l * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    redim();
    window.addEventListener("resize", redim);
    const n = Math.round(Math.min(70, Math.max(28, l / 22)));
    const flocons = Array.from({ length: n }, () => ({
      x: Math.random() * l,
      y: Math.random() * h,
      r: 0.8 + Math.random() * 2.2,
      v: 0.25 + Math.random() * 0.6,
      phase: Math.random() * Math.PI * 2,
      a: 0.35 + Math.random() * 0.5,
    }));
    let raf = 0;
    let avant = performance.now();
    const image = (t: number) => {
      const dt = Math.min(50, t - avant) / 16.7;
      avant = t;
      ctx.clearRect(0, 0, l, h);
      for (const f of flocons) {
        f.y += f.v * dt;
        f.phase += 0.012 * dt;
        f.x += Math.sin(f.phase) * 0.35 * dt;
        if (f.y > h + 4) {
          f.y = -4;
          f.x = Math.random() * l;
        }
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${f.a})`;
        ctx.fill();
      }
      raf = requestAnimationFrame(image);
    };
    // Pas d'animation quand l'onglet est caché.
    const visibilite = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) {
        avant = performance.now();
        raf = requestAnimationFrame(image);
      }
    };
    document.addEventListener("visibilitychange", visibilite);
    raf = requestAnimationFrame(image);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", redim);
      document.removeEventListener("visibilitychange", visibilite);
    };
  }, []);
  return <canvas ref={ref} className="neige" aria-hidden="true" />;
}

/** Ambiance générale : classe « noel » sur la page, neige hors des tables de jeu. */
export function AmbianceNoel() {
  const { moi } = useSession();
  const chemin = useChemin();
  const [neige] = useNeigeActive();
  const actif = !!moi?.noel;
  useEffect(() => {
    document.body.classList.toggle("noel", actif);
    return () => document.body.classList.remove("noel");
  }, [actif]);
  if (!actif || !neige || PAGE_JEU.test(chemin)) return null;
  return <Neige />;
}

/** Jours avant Noël (heure locale), 0 le 24 et le 25 décembre, null après. */
function joursAvantNoel(): number | null {
  const d = new Date();
  if (d.getMonth() !== 11) return null;
  if (d.getDate() >= 24 && d.getDate() <= 25) return 0;
  if (d.getDate() > 25) return null;
  return 24 - d.getDate();
}

function messageDuJour(): { titre: string; texte: string } {
  const d = new Date();
  const j = joursAvantNoel();
  if (d.getMonth() === 0) return { titre: "Bonne année !", texte: "Que vos cartes soient hautes et vos tapis bien verts en 2027." };
  if (d.getMonth() === 11 && d.getDate() === 31) return { titre: "Réveillon au casino", texte: "Dernières mains de l'année : le croupier a mis son plus beau nœud papillon." };
  if (j === 0) return { titre: "Joyeux Noël !", texte: "Le croupier distribue les cartes en bonnet. Bonnes fêtes à toute la table." };
  if (j !== null) return { titre: `Plus que ${j} jour${j > 1 ? "s" : ""} avant Noël`, texte: "Le sapin est installé près de la roulette. Personne ne sait qui l'a décoré." };
  return { titre: "Joyeuses fêtes", texte: "Le casino a sorti les guirlandes. Les jetons, eux, restent fictifs." };
}

/** Carte du lobby pendant le mode Noël. */
export function CarteNoelLobby() {
  const { moi } = useSession();
  const [neige, setNeige] = useNeigeActive();
  if (!moi?.noel) return null;
  const m = messageDuJour();
  return (
    <section className="carte-ui carte-noel">
      <div className="carte-noel-deco" aria-hidden="true">
        <SapinSvg />
      </div>
      <div className="pile" style={{ gap: 6, minWidth: 0 }}>
        <span className="surtitre">
          Fêtes de fin d'année{moi.noel.test && <span className="badge" style={{ marginLeft: 8 }}>Aperçu admin</span>}
        </span>
        <h2 style={{ fontSize: 26 }}>{m.titre}</h2>
        <p className="muet" style={{ fontSize: 14 }}>{m.texte}</p>
        <div className="rangee" style={{ gap: 8, marginTop: 4 }}>
          <Lien href="/profil" className="btn btn-petit btn-principal">Mes cadeaux : thème, bonnet et pull</Lien>
          <button type="button" className="btn btn-petit" onClick={() => setNeige(!neige)} aria-pressed={neige}>
            {neige ? "Arrêter la neige" : "Faire neiger"}
          </button>
        </div>
      </div>
    </section>
  );
}

function SapinSvg() {
  return (
    <svg viewBox="0 0 80 96" width="80" height="96">
      <path d="M40 6 L62 40 H52 L70 66 H56 L76 90 H4 L24 66 H10 L28 40 H18 Z" fill="#1F6446" />
      <path d="M40 6 L62 40 H52 L70 66 H56 L76 90 H40 Z" fill="#123B2A" opacity="0.5" />
      <rect x="35" y="88" width="10" height="8" fill="#4A2A18" />
      <path d="M40 0 L42.4 5 L48 5.6 L43.8 9.2 L45 14.6 L40 11.8 L35 14.6 L36.2 9.2 L32 5.6 L37.6 5 Z" fill="#E2B65A" className="sapin-etoile" />
      {[
        [34, 30, "#E2B65A"], [47, 36, "#B3202C"], [28, 52, "#F4EEE2"], [44, 56, "#E2B65A"], [56, 62, "#B3202C"],
        [22, 80, "#B3202C"], [38, 76, "#F4EEE2"], [54, 82, "#E2B65A"], [64, 84, "#F4EEE2"],
      ].map(([x, y, c], i) => (
        <circle key={i} cx={x} cy={y} r="2.6" fill={c as string} className="sapin-boule" style={{ animationDelay: `${i * 0.37}s` }} />
      ))}
    </svg>
  );
}

/** Fenêtre « cadeau » : une seule fois par appareil, après le bilan de saison s'il y en a un. */
export function CadeauNoel() {
  const { moi, rafraichir, notifier } = useSession();
  const [ferme, setFerme] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const cle = moi?.noel ? `${CLE_CADEAU}_${new Date(moi.noel.fin).getFullYear()}` : "";
  if (!moi?.noel || ferme || moi.bilanSaison || lire(cle)) return null;
  if (!["theme:noel", "accessoire:bonnet_noel", "tenue:pull_noel"].every((p) => moi.inventaire.includes(p))) return null;

  const fermer = () => {
    ecrire(cle, "1");
    setFerme(true);
  };
  const essayer = async () => {
    setOccupe(true);
    try {
      await api("/moi/avatar", { methode: "PUT", corps: { avatar: { ...moi.avatar, accessoire: "bonnet_noel", tenue: "pull_noel" } } });
      await api("/moi/theme", { methode: "PUT", corps: { theme: "noel" } });
      await rafraichir();
      notifier("Tenue de fête enfilée. Le croupier approuve.");
      fermer();
    } catch (e) {
      notifier((e as Error).message, true);
    } finally {
      setOccupe(false);
    }
  };
  return (
    <div className="bilan-fond noel-fond" role="dialog" aria-modal="true" aria-label="Cadeau de Noël">
      <Neige />
      <div className="bilan-carte noel-cadeau">
        <span className="bilan-sur">Joyeuses fêtes</span>
        <h2 className="bilan-gros">Un cadeau sous le sapin</h2>
        <p className="muet" style={{ margin: 0 }}>Pour les fêtes, Estacasino vous offre une tenue et un thème de table. Ils restent dans votre collection.</p>
        <div className="noel-apercus">
          <Avatar config={{ ...moi.avatar, accessoire: "bonnet_noel", tenue: "pull_noel" }} taille={112} titre="Votre avatar en tenue de fête" />
          <div className="noel-theme">
            <ApercuTheme theme={trouverTheme("noel")} />
            <small className="muet">Thème « Noël »</small>
          </div>
        </div>
        <ul className="noel-liste">
          <li>Bonnet de Noël</li>
          <li>Pull de Noël</li>
          <li>Thème de table Noël</li>
        </ul>
        <div className="rangee" style={{ gap: 8, justifyContent: "center" }}>
          <button type="button" className="btn btn-principal" disabled={occupe} onClick={() => void essayer()}>Tout enfiler maintenant</button>
          <button type="button" className="btn" onClick={fermer}>Plus tard</button>
        </div>
        <small className="muet">Modifiable à tout moment dans votre profil.</small>
      </div>
    </div>
  );
}
