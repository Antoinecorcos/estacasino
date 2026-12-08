-- Compte masqué des classements (choix de l'équipe depuis l'admin) : il joue normalement, mais n'apparaît
-- dans aucun classement ni palmarès et ne prend la place de personne.
ALTER TABLE joueurs ADD COLUMN cache_classement INTEGER NOT NULL DEFAULT 0;
