-- Ouverture des paris sportifs à tous : les paris de test des admins sont retirés des classements
-- de la saison en cours (onglet « Paris sportifs » et classement général), sans toucher aux soldes
-- ni aux autres jeux. Les paris réglés comptent au classement à leur règlement : on retire exactement
-- leur part (gains_paris des gains nets, paris_joues des parties).
UPDATE stats_saison
SET gains_nets = gains_nets - gains_paris, mains = mains - paris_joues, gains_paris = 0, paris_joues = 0
WHERE paris_joues > 0
  AND saison_id = (SELECT MAX(id) FROM saisons WHERE debut <= CAST(strftime('%s', 'now') AS INTEGER) * 1000)
  AND joueur_id IN (SELECT id FROM joueurs WHERE role = 'admin');

-- Les paris n'étaient pas ouverts pendant la Saison 1 : un titre « paris sportifs » y vient des tests.
DELETE FROM palmares WHERE titre = 'paris' AND saison_id IN (SELECT id FROM saisons WHERE nom = 'Saison 1');
