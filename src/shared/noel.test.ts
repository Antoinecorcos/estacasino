import { describe, expect, it } from "vitest";
import { noelActif } from "./noel";

describe("mode Noël", () => {
  const c = { debut: 1000, fin: 2000 };
  it("désactivé : personne", () => {
    expect(noelActif({ ...c, etat: "off" }, "admin", 1500).actif).toBe(false);
  });
  it("aperçu : admins seulement", () => {
    expect(noelActif({ ...c, etat: "admins" }, "admin", 500)).toEqual({ actif: true, test: true });
    expect(noelActif({ ...c, etat: "admins" }, "joueur", 1500).actif).toBe(false);
  });
  it("activé : tous pendant la période, admins en aperçu avant", () => {
    expect(noelActif({ ...c, etat: "tous" }, "joueur", 500).actif).toBe(false);
    expect(noelActif({ ...c, etat: "tous" }, "admin", 500)).toEqual({ actif: true, test: true });
    expect(noelActif({ ...c, etat: "tous" }, "joueur", 1500)).toEqual({ actif: true, test: false });
    expect(noelActif({ ...c, etat: "tous" }, "joueur", 2000).actif).toBe(false);
  });
});
