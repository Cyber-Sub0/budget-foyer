-- Crée un foyer et ses catégories par défaut dans la base "budget".
-- Notez l'identifiant retourné, puis renseignez BUDGET_FOYER_ID dans .env.
WITH nouveau_foyer AS (
  INSERT INTO foyer (nom)
  VALUES ('Budget du foyer')
  RETURNING id
)
SELECT id, creer_categories_defaut(id)
FROM nouveau_foyer;
