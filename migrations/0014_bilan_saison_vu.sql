-- Animation de fin de saison : dernière saison dont le joueur a vu le bilan (montré une seule fois par compte).
ALTER TABLE joueurs ADD COLUMN bilan_vu INTEGER;
