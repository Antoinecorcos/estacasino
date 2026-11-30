import { useEffect, useRef, useState } from "react";
import { formatJetons } from "../../shared/regles";
import { api } from "../api";
import { mouvementReduit } from "../fx/effets";
import { sons } from "../fx/sons";
import { BadgeChampion } from "../pages/Classement";
import { useSession } from "../session";

// Animation de fin de saison, à la première connexion de chaque compte dans la saison suivante :
//  1. rideau « Fin de la Saison 1 » ;
//  2. la saison du joueur (rang, gains) — confettis, badges et jetons s'il est champion ;
//  3. le palmarès ;
//  4. « La Saison 2 commence ».
// Vue une seule fois (enregistré côté serveur, donc aussi sur ses autres appareils).

const NOMS: Record<string, string> = { general: "Classement général", blackjack: "Blackjack", roulette: "Roulette", poker: "Poker", machine: "Machine à sous", paris: "Paris sportifs" };
const COULEURS = ["#e2b85a", "#fff3c4", "#c9a45c", "#b8433b", "#7fc8a0", "#f2ede4", "#c04fb0"];

/** Confettis sur toute la fenêtre (rectangles qui tournoient). */
function Confettis({ actif }: { actif: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!actif || mouvementReduit()) return;
    const c = ref.current!;
    const x = c.getContext("2d")!;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    c.width = innerWidth * dpr;
    c.height = innerHeight * dpr;
    x.scale(dpr, dpr);
    type P = { x: number; y: number; vx: number; vy: number; w: number; h: number; a: number; va: number; o: number; vo: number; c: string };
    const ps: P[] = [];
    const salve = (depuisX: number, sens: number, n: number) => {
      for (let i = 0; i < n; i++)
        ps.push({
          x: depuisX, y: innerHeight * 0.75,
          vx: sens * (3 + Math.random() * 9), vy: -(10 + Math.random() * 11),
          w: 6 + Math.random() * 6, h: 9 + Math.random() * 9, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.4,
          o: Math.random() * 6, vo: 0.08 + Math.random() * 0.12, c: COULEURS[i % COULEURS.length],
        });
    };
    salve(0, 1, 110);
    salve(innerWidth, -1, 110);
    const pluie = setInterval(() => {
      for (let i = 0; i < 6; i++)
        ps.push({ x: Math.random() * innerWidth, y: -20, vx: (Math.random() - 0.5) * 2, vy: 1 + Math.random() * 2, w: 6 + Math.random() * 5, h: 8 + Math.random() * 8, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.3, o: Math.random() * 6, vo: 0.08 + Math.random() * 0.1, c: COULEURS[Math.floor(Math.random() * COULEURS.length)] });
    }, 120);
    const arret = setTimeout(() => clearInterval(pluie), 6000);
    let raf = 0;
    const boucle = () => {
      x.clearRect(0, 0, innerWidth, innerHeight);
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i];
        p.vy = Math.min(p.vy + 0.32, 5 + p.w * 0.2);
        p.vx *= 0.985;
        p.x += p.vx + Math.sin(p.o) * 0.8;
        p.y += p.vy;
        p.a += p.va;
        p.o += p.vo;
        if (p.y > innerHeight + 30) {
          ps.splice(i, 1);
          continue;
        }
        x.save();
        x.translate(p.x, p.y);
        x.rotate(p.a);
        x.scale(1, Math.cos(p.o)); // effet de papier qui tourne
        x.fillStyle = p.c;
        x.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        x.restore();
      }
      raf = requestAnimationFrame(boucle);
    };
    raf = requestAnimationFrame(boucle);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(pluie);
      clearTimeout(arret);
    };
  }, [actif]);
  return <canvas ref={ref} className="bilan-confettis" aria-hidden="true" />;
}

/** Nombre qui défile jusqu'à sa valeur. */
function Compteur({ valeur, duree = 1400, signe = false }: { valeur: number; duree?: number; signe?: boolean }) {
  const [v, setV] = useState(mouvementReduit() ? valeur : 0);
  useEffect(() => {
    if (mouvementReduit()) return;
    const t0 = performance.now();
    let raf = 0;
    const pas = (t: number) => {
      const k = Math.min(1, (t - t0) / duree);
      setV(Math.round(valeur * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(pas);
    };
    raf = requestAnimationFrame(pas);
    return () => cancelAnimationFrame(raf);
  }, [valeur, duree]);
  return <>{signe && v > 0 ? "+" : ""}{formatJetons(v)}</>;
}

export function BilanSaison() {
  const { moi } = useSession();
  const b = moi?.bilanSaison;
  const [etape, setEtape] = useState(0);
  const [ferme, setFerme] = useState(false);
  const champion = !!b?.moi.titres.length;

  // Le rideau s'ouvre tout seul.
  useEffect(() => {
    if (!b || etape !== 0) return;
    const t = setTimeout(() => setEtape(1), mouvementReduit() ? 600 : 2600);
    return () => clearTimeout(t);
  }, [b, etape]);
  useEffect(() => {
    if (etape === 1 && champion) sons.gain(2);
  }, [etape, champion]);
  // Pas de défilement de la page derrière.
  useEffect(() => {
    if (!b || ferme) return;
    const avant = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = avant;
    };
  }, [b, ferme]);

  if (!b || ferme) return null;
  const fermer = () => {
    setFerme(true);
    void api("/saison/bilan-vu", { corps: { saison: b.saisonId } }).catch(() => undefined);
  };
  const suivante = b.suivante ?? "nouvelle saison";
  const m = b.moi;

  return (
    <div className="bilan-fond" role="dialog" aria-modal="true" aria-label={`Fin de la ${b.saison}`}>
      <Confettis actif={etape === 1 && champion} />
      {etape > 0 && etape < 3 && (
        <button type="button" className="bilan-passer" onClick={fermer}>Passer</button>
      )}

      {etape === 0 && (
        <div className="bilan-rideau" key="rideau">
          <span className="bilan-sur">Estacasino</span>
          <h2 className="bilan-titre">
            <span>Fin de la</span>
            <b>{b.saison}</b>
          </h2>
          <span className="bilan-ligne" />
          <p className="muet">Les jeux sont faits.</p>
        </div>
      )}

      {etape === 1 && (
        <div className={`bilan-carte${champion ? " champion" : ""}`} key="moi">
          <span className="bilan-sur">Votre {b.saison}</span>
          {champion ? (
            <>
              <h2 className="bilan-gros">{m.titres.includes("general") ? "Champion de la saison !" : "Vous êtes champion !"}</h2>
              <div className="bilan-badges">
                {m.titres.map((t, i) => (
                  <span key={t} className="bilan-badge" style={{ animationDelay: `${0.5 + i * 0.35}s` }}>
                    <BadgeChampion titre={t} saison={b.saison} />
                    <small className="muet">{NOMS[t] ?? t}</small>
                  </span>
                ))}
              </div>
              {m.jetons > 0 && (
                <div className="bilan-jetons">
                  <Compteur valeur={m.jetons} signe duree={1800} /> <small>jetons crédités</small>
                </div>
              )}
              <p className="muet" style={{ margin: 0 }}>Vos badges s'affichent à côté de votre pseudo pendant toute la {suivante}.</p>
            </>
          ) : m.rang ? (
            <>
              <div className="bilan-rang">
                <small>Classement général</small>
                <b>{m.rang}<sup>{m.rang === 1 ? "er" : "e"}</sup></b>
                <small className="muet">sur {m.classes} joueurs classés</small>
              </div>
              <p style={{ margin: 0, fontSize: 18 }}>{m.rang <= 3 ? "Sur le podium, quelle saison !" : m.rang <= 10 ? "Dans le top 10, bravo !" : m.gains > 0 ? "Une saison gagnante, bien joué." : "La revanche commence maintenant."}</p>
            </>
          ) : (
            <>
              <h2 className="bilan-gros">{m.parties ? "Merci d'avoir joué !" : "On vous attendait !"}</h2>
              <p className="muet" style={{ margin: 0 }}>
                {m.parties ? `Pas assez de parties pour être classé cette fois-ci. La ${suivante} est la vôtre.` : `Tout le monde repart de zéro au classement : c'est le moment idéal pour entrer dans la course.`}
              </p>
            </>
          )}
          <div className="bilan-chiffres">
            <div>
              <small className="muet">Gains de saison</small>
              <b className={m.gains >= 0 ? "accent" : "perte"}><Compteur valeur={m.gains} signe /></b>
            </div>
            <div>
              <small className="muet">Parties jouées</small>
              <b><Compteur valeur={m.parties} /></b>
            </div>
          </div>
          <button type="button" className="btn btn-principal" onClick={() => setEtape(b.champions.length ? 2 : 3)}>Voir le palmarès</button>
        </div>
      )}

      {etape === 2 && (
        <div className="bilan-carte" key="palmares">
          <span className="bilan-sur">Palmarès de la {b.saison}</span>
          <h2 className="bilan-gros" style={{ fontSize: 30 }}>Les champions</h2>
          <div className="bilan-palmares">
            {b.champions.map((c, i) => (
              <div key={c.titre} className={`palmares-champion bilan-entree${c.titre === "general" ? " general" : ""}${c.pseudo === moi?.pseudo ? " moi" : ""}`} style={{ animationDelay: `${0.15 + i * 0.22}s` }}>
                <span className="muet" style={{ minWidth: 0 }}>{NOMS[c.titre] ?? c.titre}</span>
                <span className="rangee" style={{ gap: 8, justifyContent: "flex-end" }}>
                  <strong>{c.pseudo}</strong>
                  <BadgeChampion titre={c.titre} saison={b.saison} />
                  {c.jetons > 0 && <span className="accent num">+{formatJetons(c.jetons)}</span>}
                </span>
              </div>
            ))}
          </div>
          <button type="button" className="btn btn-principal" onClick={() => setEtape(3)}>Continuer</button>
        </div>
      )}

      {etape === 3 && (
        <div className="bilan-rideau" key="suite">
          <span className="bilan-sur">C'est reparti</span>
          <h2 className="bilan-titre">
            <span>Bienvenue dans la</span>
            <b>{suivante}</b>
          </h2>
          <span className="bilan-ligne" />
          <p className="muet" style={{ maxWidth: 420, textAlign: "center" }}>
            Classements remis à zéro, solde conservé. Les champions de la {b.saison} portent leur badge : à vous de les détrôner.
          </p>
          <button type="button" className="btn btn-principal" onClick={fermer}>À vos jetons !</button>
        </div>
      )}
    </div>
  );
}
