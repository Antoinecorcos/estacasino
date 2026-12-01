import { useState } from "react";
import { imageSymbole } from "../machine/symboles";

// Petites vignettes des jeux (lobby et page d'accueil).

export function MiniRoue() {
  return (
    <svg width="112" height="112" viewBox="0 0 112 112" aria-hidden="true">
      <circle cx="56" cy="56" r="54" fill="#1a1d1f" />
      {Array.from({ length: 18 }, (_, i) => {
        const a1 = (i * 20 * Math.PI) / 180;
        const a2 = ((i + 1) * 20 * Math.PI) / 180;
        const p = (a: number, r: number) => `${56 + r * Math.sin(a)} ${56 - r * Math.cos(a)}`;
        return <path key={i} d={`M56 56 L${p(a1, 48)} A48 48 0 0 1 ${p(a2, 48)} Z`} fill={i === 0 ? "#1f7a52" : i % 2 ? "#b8433b" : "#141618"} />;
      })}
      <circle cx="56" cy="56" r="26" fill="#0b0d0e" style={{ stroke: "var(--accent)" }} strokeWidth="2" />
      <circle cx="56" cy="56" r="7" style={{ fill: "var(--accent)" }} />
    </svg>
  );
}

/** Trois symboles de la machine à sous. */
export function MiniMachine() {
  const [images] = useState(() => [imageSymbole({ s: "diamant" }, 120), imageSymbole({ s: "wild" }, 120), imageSymbole({ s: "bonus" }, 120)]);
  return (
    <div className="mini-machine">
      {images.map((src, i) => <img key={i} src={src} alt="" width={64} height={64} />)}
    </div>
  );
}

/** Vignette des paris sportifs : un terrain vu de haut, un ballon et un ticket de cotes. */
export function MiniParis() {
  return (
    <div className="mini-paris" aria-hidden="true">
      <svg className="mini-terrain" viewBox="0 0 240 150" preserveAspectRatio="xMidYMid slice">
        {[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={i * 40} y="0" width="40" height="150" fill={i % 2 ? "#14523f" : "#176048"} />)}
        <g fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="2">
          <rect x="10" y="10" width="220" height="130" />
          <line x1="120" y1="10" x2="120" y2="140" />
          <circle cx="120" cy="75" r="20" />
          <rect x="10" y="45" width="30" height="60" />
          <rect x="200" y="45" width="30" height="60" />
        </g>
        <circle cx="120" cy="75" r="2.5" fill="rgba(255,255,255,0.7)" />
      </svg>
      <div className="mini-ballon">
        <svg viewBox="0 0 40 40" width="38" height="38">
          <circle cx="20" cy="20" r="18" fill="#f7f3ea" stroke="#1a1d1f" strokeWidth="1.5" />
          <path d="M20 11l7 5-2.7 8.3h-8.6L13 16z" fill="#1a1d1f" />
          <path d="M20 11V3M27 16l7-3M24.3 24.3l4.5 6.7M15.7 24.3l-4.5 6.7M13 16l-7-3" stroke="#1a1d1f" strokeWidth="1.5" />
        </svg>
      </div>
      <div className="mini-ticket">
        {[["1", "1,67"], ["N", "3,96"], ["2", "4,88"]].map(([c, v]) => (
          <span key={c}><small>{c}</small><b>{v}</b></span>
        ))}
      </div>
    </div>
  );
}
