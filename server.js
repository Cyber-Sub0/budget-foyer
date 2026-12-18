require("dotenv").config();

const express = require("express");
const { Pool } = require("pg");
const path = require("node:path");

const app = express();
const pool = new Pool();
const foyerId = process.env.BUDGET_FOYER_ID;
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "127.0.0.1";
const allowedHosts = new Set(
  (process.env.ALLOWED_HOSTS || "localhost,127.0.0.1")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean),
);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

if (!foyerId || !/^[1-9]\d*$/.test(foyerId)) {
  throw new Error("BUDGET_FOYER_ID doit être défini dans le fichier .env.");
}

app.use(express.json({ limit: "2mb" }));
app.use((req, res, next) => {
  if (!allowedHosts.has(req.hostname.toLowerCase())) {
    return res.status(403).json({ error: "Accès local uniquement." });
  }
  next();
});

function requireText(value, field, maxLength = 1000) {
  if (typeof value !== "string" || value.length > maxLength) {
    throw new HttpError(400, `Valeur invalide pour ${field}.`);
  }
  return value;
}

function readBudget(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "Le corps de la requête doit être un objet JSON.");
  }

  const currency = requireText(body.cur, "devise", 6).trim() || "Ar";
  if (
    !body.cats ||
    !Array.isArray(body.cats.out) ||
    !Array.isArray(body.cats.in)
  ) {
    throw new HttpError(
      400,
      "Les catégories de recettes et de dépenses sont requises.",
    );
  }
  if (body.cats.out.length + body.cats.in.length > 1000) {
    throw new HttpError(400, "Le nombre de catégories est trop élevé.");
  }
  if (!Array.isArray(body.items) || body.items.length > 10000) {
    throw new HttpError(
      400,
      "La liste des écritures est invalide ou trop volumineuse.",
    );
  }
  if (
    !body.budgets ||
    typeof body.budgets !== "object" ||
    Array.isArray(body.budgets)
  ) {
    throw new HttpError(400, "La liste des budgets est invalide.");
  }

  const categories = { out: [], in: [] };
  for (const type of ["out", "in"]) {
    categories[type] = body.cats[type].map((name) =>
      requireText(name, "catégorie", 200).trim(),
    );
    if (categories[type].some((name) => !name)) {
      throw new HttpError(
        400,
        "Les noms de catégorie ne peuvent pas être vides.",
      );
    }
    if (new Set(categories[type]).size !== categories[type].length) {
      throw new HttpError(400, "Une catégorie apparaît plusieurs fois.");
    }
  }

  const budgets = Object.entries(body.budgets).map(([name, amount]) => {
    const value = Number(amount);
    if (!name.trim() || !Number.isFinite(value) || value <= 0) {
      throw new HttpError(400, "Un montant de budget est invalide.");
    }
    return [requireText(name, "catégorie de budget", 200).trim(), value];
  });

  const seenIds = new Set();
  const items = body.items.map((item) => {
    if (!item || !["in", "out"].includes(item.t)) {
      throw new HttpError(400, "Le type d’une écriture est invalide.");
    }
    const id = String(item.id);
    if (
      !/^[1-9]\d*$/.test(id) ||
      !Number.isSafeInteger(Number(id)) ||
      seenIds.has(id)
    ) {
      throw new HttpError(
        400,
        "L’identifiant d’une écriture est invalide ou dupliqué.",
      );
    }
    seenIds.add(id);

    const amount = Number(item.a);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new HttpError(
        400,
        "Le montant d’une écriture doit être supérieur à zéro.",
      );
    }

    const date = requireText(item.d, "date de mouvement", 10);
    const parsedDate = new Date(`${date}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== date
    ) {
      throw new HttpError(400, "La date d’une écriture est invalide.");
    }
    const category = requireText(item.c, "catégorie", 200).trim();
    if (!category)
      throw new HttpError(400, "Une écriture doit avoir une catégorie.");

    return {
      id,
      type: item.t,
      amount,
      label: requireText(item.l || "", "libellé"),
      note: requireText(item.n || "", "note"),
      category,
      date,
      recorded: /^\d{4}-\d{2}-\d{2}$/.test(item.r || "") ? item.r : date,
    };
  });

  return { currency, categories, budgets, items };
}

app.get("/api/health", async (req, res, next) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", database: "connected" });
  } catch (error) {
    next(error);
  }
});

app.get("/api/data", async (req, res, next) => {
  const client = await pool.connect();
  try {
    const household = await client.query(
      "SELECT devise FROM foyer WHERE id = $1",
      [foyerId],
    );
    if (!household.rowCount)
      throw new HttpError(404, "Le foyer configuré est introuvable.");

    await client.query(
      `SELECT creer_categories_defaut($1)
       WHERE NOT EXISTS (SELECT 1 FROM categorie WHERE foyer_id = $1)`,
      [foyerId],
    );

    const [categoryRows, entryRows] = await Promise.all([
      client.query(
        `SELECT c.type, c.nom, c.ordre, c.actif, b.montant_mensuel
         FROM categorie c
         LEFT JOIN budget_categorie b ON b.categorie_id = c.id
         WHERE c.foyer_id = $1
         ORDER BY c.type, c.ordre, c.nom`,
        [foyerId],
      ),
      client.query(
        `SELECT e.id, e.type, e.montant, e.libelle, e.note, c.nom AS categorie,
                e.date_mouvement, e.cree_le::date AS date_enregistrement
         FROM ecriture e
         JOIN categorie c ON c.id = e.categorie_id
         WHERE e.foyer_id = $1
         ORDER BY e.date_mouvement DESC, e.id DESC`,
        [foyerId],
      ),
    ]);

    const data = {
      cur: household.rows[0].devise,
      cats: { out: [], in: [] },
      budgets: {},
      items: entryRows.rows.map((row) => ({
        id: Number(row.id),
        t: row.type === "recette" ? "in" : "out",
        a: Number(row.montant),
        l: row.libelle,
        n: row.note || "",
        c: row.categorie,
        d: row.date_mouvement,
        r: row.date_enregistrement,
      })),
    };

    for (const row of categoryRows.rows) {
      const type = row.type === "recette" ? "in" : "out";
      if (row.actif !== false && !data.cats[type].includes(row.nom))
        data.cats[type].push(row.nom);
      if (row.montant_mensuel != null)
        data.budgets[row.nom] = Number(row.montant_mensuel);
    }

    res.json({ data, initialized: true });
  } catch (error) {
    next(error);
  } finally {
    client.release();
  }
});

app.put("/api/data", async (req, res, next) => {
  let client;
  try {
    const budget = readBudget(req.body);
    client = await pool.connect();
    await client.query("BEGIN");

    const updatedHousehold = await client.query(
      "UPDATE foyer SET devise = $2 WHERE id = $1",
      [foyerId, budget.currency],
    );
    if (!updatedHousehold.rowCount)
      throw new HttpError(404, "Le foyer configuré est introuvable.");

    await client.query(
      "UPDATE categorie SET actif = false WHERE foyer_id = $1",
      [foyerId],
    );
    const categoryIds = new Map();
    const activeCategories = new Set();
    const categoryInputs = [];

    for (const type of ["out", "in"]) {
      budget.categories[type].forEach((name, index) => {
        categoryInputs.push({ type, name, order: index + 1, active: true });
        activeCategories.add(`${type}:${name}`);
      });
    }
    for (const item of budget.items) {
      if (!activeCategories.has(`${item.type}:${item.category}`)) {
        categoryInputs.push({
          type: item.type,
          name: item.category,
          order: 0,
          active: false,
        });
        activeCategories.add(`${item.type}:${item.category}`);
      }
    }
    for (const [name] of budget.budgets) {
      if (!activeCategories.has(`out:${name}`)) {
        categoryInputs.push({ type: "out", name, order: 0, active: false });
        activeCategories.add(`out:${name}`);
      }
    }

    for (const category of categoryInputs) {
      const result = await client.query(
        `INSERT INTO categorie (foyer_id, type, nom, actif, ordre)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (foyer_id, type, nom)
         DO UPDATE SET actif = EXCLUDED.actif, ordre = EXCLUDED.ordre
         RETURNING id`,
        [
          foyerId,
          category.type === "in" ? "recette" : "depense",
          category.name,
          category.active,
          category.order,
        ],
      );
      categoryIds.set(`${category.type}:${category.name}`, result.rows[0].id);
    }

    await client.query(
      `DELETE FROM budget_categorie b
       USING categorie c
       WHERE b.categorie_id = c.id AND c.foyer_id = $1`,
      [foyerId],
    );
    for (const [name, amount] of budget.budgets) {
      const categoryId = categoryIds.get(`out:${name}`);
      if (categoryId) {
        await client.query(
          `INSERT INTO budget_categorie (categorie_id, montant_mensuel)
           VALUES ($1, $2)`,
          [categoryId, amount],
        );
      }
    }

    for (const item of budget.items) {
      const categoryId = categoryIds.get(`${item.type}:${item.category}`);
      const result = await client.query(
        `INSERT INTO ecriture
           (id, foyer_id, type, categorie_id, montant, libelle, note, date_mouvement, cree_le)
         OVERRIDING SYSTEM VALUE
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, ($9::date::timestamp AT TIME ZONE 'UTC'))
         ON CONFLICT (id) DO UPDATE SET
           type = EXCLUDED.type,
           categorie_id = EXCLUDED.categorie_id,
           montant = EXCLUDED.montant,
           libelle = EXCLUDED.libelle,
           note = EXCLUDED.note,
           date_mouvement = EXCLUDED.date_mouvement,
           cree_le = EXCLUDED.cree_le
         WHERE ecriture.foyer_id = EXCLUDED.foyer_id`,
        [
          item.id,
          foyerId,
          item.type === "in" ? "recette" : "depense",
          categoryId,
          item.amount,
          item.label,
          item.note || null,
          item.date,
          item.recorded,
        ],
      );
      if (!result.rowCount) {
        throw new HttpError(
          409,
          "Une écriture utilise un identifiant déjà attribué à un autre foyer.",
        );
      }
    }

    await client.query(
      `DELETE FROM ecriture
       WHERE foyer_id = $1 AND NOT (id = ANY($2::bigint[]))`,
      [foyerId, budget.items.map((item) => item.id)],
    );
    await client.query(
      `SELECT setval(
         pg_get_serial_sequence('ecriture', 'id'),
         COALESCE(MAX(id), 1),
         COUNT(*) > 0
       )
       FROM ecriture`,
    );
    await client.query("COMMIT");
    res.json({ status: "ok" });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally {
    if (client) client.release();
  }
});

app.use(express.static(path.join(__dirname, "public")));
app.use((error, req, res, next) => {
  console.error(error);
  const status =
    error instanceof HttpError
      ? error.status
      : Number.isInteger(error.status) &&
          error.status >= 400 &&
          error.status < 500
        ? error.status
        : 500;
  res.status(status).json({
    error:
      error instanceof HttpError
        ? error.message
        : status === 400
          ? "Corps JSON invalide."
          : "Erreur interne du serveur.",
  });
});

const server = app.listen(port, host, () => {
  console.log(`Application disponible sur http://${host}:${port}`);
});

async function shutdown() {
  server.close();
  await pool.end();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
