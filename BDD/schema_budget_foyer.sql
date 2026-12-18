-- =====================================================================
-- Budget du foyer : schéma PostgreSQL (14+)
-- Correspondance avec le JSON de l'appli :
--   t -> type, a -> montant, l -> libelle, n -> note, c -> categorie,
--   d -> date_mouvement, r -> cree_le (date d'enregistrement)
-- =====================================================================
BEGIN;

CREATE TYPE type_ecriture AS ENUM ('recette', 'depense');

-- Un foyer = un budget partagé par plusieurs membres
CREATE TABLE foyer (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nom       text        NOT NULL,
  devise    text        NOT NULL DEFAULT 'Ar',
  cree_le   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE utilisateur (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  foyer_id           bigint      NOT NULL REFERENCES foyer(id) ON DELETE CASCADE,
  nom                text        NOT NULL,
  email              text        NOT NULL,
  mot_de_passe_hash  text        NOT NULL,   -- hash (argon2/bcrypt), jamais en clair
  cree_le            timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX utilisateur_email_uk ON utilisateur (lower(email));
CREATE INDEX utilisateur_foyer_idx ON utilisateur (foyer_id);

-- Catégories propres à chaque foyer (modifiables dans les Réglages).
-- "actif" = false pour retirer une catégorie sans perdre l'historique.
CREATE TABLE categorie (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  foyer_id  bigint        NOT NULL REFERENCES foyer(id) ON DELETE CASCADE,
  type      type_ecriture NOT NULL,
  nom       text          NOT NULL,
  actif     boolean       NOT NULL DEFAULT true,
  ordre     smallint      NOT NULL DEFAULT 0,
  UNIQUE (foyer_id, type, nom),
  UNIQUE (id, foyer_id, type)      -- cible de la clé étrangère composite d'ecriture
);

-- Budget mensuel par catégorie (à renseigner pour les dépenses)
CREATE TABLE budget_categorie (
  categorie_id     bigint        PRIMARY KEY REFERENCES categorie(id) ON DELETE CASCADE,
  montant_mensuel  numeric(14,2) NOT NULL CHECK (montant_mensuel > 0)
);

-- Le journal : une ligne par recette ou dépense
CREATE TABLE ecriture (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  foyer_id        bigint        NOT NULL REFERENCES foyer(id) ON DELETE CASCADE,
  type            type_ecriture NOT NULL,
  categorie_id    bigint        NOT NULL,
  montant         numeric(14,2) NOT NULL CHECK (montant > 0),   -- toujours positif, le sens vient de "type"
  libelle         text          NOT NULL DEFAULT '',
  note            text,
  date_mouvement  date          NOT NULL,                       -- date réelle du mouvement
  cree_le         timestamptz   NOT NULL DEFAULT now(),         -- date d'enregistrement
  modifie_le      timestamptz   NOT NULL DEFAULT now(),
  cree_par        bigint        REFERENCES utilisateur(id) ON DELETE SET NULL,
  -- garantit que la catégorie appartient au même foyer ET au même type
  FOREIGN KEY (categorie_id, foyer_id, type) REFERENCES categorie (id, foyer_id, type)
);

-- Journal par mois / année / période : filtre sur foyer + date
CREATE INDEX ecriture_foyer_date_idx ON ecriture (foyer_id, date_mouvement DESC, id DESC);
CREATE INDEX ecriture_categorie_idx  ON ecriture (categorie_id);

-- Recherche par libellé/note (facultatif, utile si beaucoup d'écritures) :
-- CREATE EXTENSION IF NOT EXISTS pg_trgm;
-- CREATE INDEX ecriture_recherche_idx ON ecriture
--   USING gin ((libelle || ' ' || coalesce(note, '')) gin_trgm_ops);

-- Mise à jour automatique de modifie_le
CREATE FUNCTION maj_modifie_le() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.modifie_le := now();
  RETURN NEW;
END $$;

CREATE TRIGGER ecriture_modifie_le
  BEFORE UPDATE ON ecriture
  FOR EACH ROW EXECUTE FUNCTION maj_modifie_le();

-- Totaux par mois : solde, recettes, dépenses
CREATE VIEW v_resume_mensuel AS
SELECT foyer_id,
       date_trunc('month', date_mouvement)::date AS mois,
       COALESCE(sum(montant) FILTER (WHERE type = 'recette'), 0) AS recettes,
       COALESCE(sum(montant) FILTER (WHERE type = 'depense'), 0) AS depenses,
       COALESCE(sum(montant) FILTER (WHERE type = 'recette'), 0)
     - COALESCE(sum(montant) FILTER (WHERE type = 'depense'), 0) AS solde
FROM ecriture
GROUP BY foyer_id, date_trunc('month', date_mouvement);

-- Dépenses par catégorie et par mois, avec le budget associé
CREATE VIEW v_depenses_categorie_mensuel AS
SELECT e.foyer_id,
       date_trunc('month', e.date_mouvement)::date AS mois,
       c.id  AS categorie_id,
       c.nom AS categorie,
       sum(e.montant)      AS total,
       b.montant_mensuel   AS budget
FROM ecriture e
JOIN categorie c ON c.id = e.categorie_id
LEFT JOIN budget_categorie b ON b.categorie_id = c.id
WHERE e.type = 'depense'
GROUP BY e.foyer_id, date_trunc('month', e.date_mouvement), c.id, c.nom, b.montant_mensuel;

-- Catégories par défaut à la création d'un foyer : SELECT creer_categories_defaut(<foyer_id>);
CREATE FUNCTION creer_categories_defaut(p_foyer bigint) RETURNS void LANGUAGE sql AS $$
  INSERT INTO categorie (foyer_id, type, nom, ordre) VALUES
    (p_foyer, 'depense', 'Logement',  1),
    (p_foyer, 'depense', 'Courses',   2),
    (p_foyer, 'depense', 'Transport', 3),
    (p_foyer, 'depense', 'Factures',  4),
    (p_foyer, 'depense', 'Santé',     5),
    (p_foyer, 'depense', 'Loisirs',   6),
    (p_foyer, 'depense', 'Autre',     7),
    (p_foyer, 'recette', 'Salaire',        1),
    (p_foyer, 'recette', 'Autre revenu',   2);
$$;

COMMIT;

-- =====================================================================
-- Requêtes types pour l'API
-- =====================================================================

-- Écran Budget : totaux du mois ($1 = foyer, $2 = premier jour du mois)
-- SELECT * FROM v_resume_mensuel WHERE foyer_id = $1 AND mois = $2;

-- Comparaison mois actif / mois précédent, par catégorie
-- SELECT categorie,
--        sum(total) FILTER (WHERE mois = $2)                           AS ce_mois,
--        sum(total) FILTER (WHERE mois = ($2::date - interval '1 month')) AS mois_precedent
-- FROM v_depenses_categorie_mensuel
-- WHERE foyer_id = $1 AND mois IN ($2, ($2::date - interval '1 month')::date)
-- GROUP BY categorie ORDER BY categorie;

-- Journal sur une période, avec recherche ($2 = début, $3 = fin, $4 = texte ou NULL)
-- SELECT e.id, e.type, e.montant, e.libelle, e.note, c.nom AS categorie,
--        e.date_mouvement, e.cree_le::date AS date_enregistrement
-- FROM ecriture e JOIN categorie c ON c.id = e.categorie_id
-- WHERE e.foyer_id = $1
--   AND e.date_mouvement BETWEEN $2 AND $3
--   AND ($4::text IS NULL OR (e.libelle || ' ' || coalesce(e.note, '') || ' ' || c.nom) ILIKE '%' || $4 || '%')
-- ORDER BY e.date_mouvement DESC, e.id DESC;
