const Store = {
  load() {
    try {
      const s = localStorage.getItem("budget2");
      if (s) return JSON.parse(s);
      const o = localStorage.getItem("budget");
      return o ? { items: JSON.parse(o) } : null;
    } catch (e) {
      return null;
    }
  },
  async loadRemote() {
    if (location.protocol === "file:")
      return { data: this.load() || mk(), initialized: true };
    const response = await fetch("/api/data");
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  },
  async save(db) {
    if (location.protocol === "file:") {
      localStorage.setItem("budget2", JSON.stringify(db));
      return;
    }
    const response = await fetch("/api/data", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(db),
    });
    if (!response.ok) throw new Error(await response.text());
  },
};
const mk = () => ({
  items: [],
  cur: "Ar",
  cats: {
    out: [
      "Logement",
      "Courses",
      "Transport",
      "Factures",
      "Santé",
      "Loisirs",
      "Autre",
    ],
    in: ["Salaire", "Autre revenu"],
  },
  budgets: {},
});
const $ = (id) => document.getElementById(id);
const el = (t, c, x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (x != null) e.textContent = x;
  return e;
};
const pad = (n) => String(n).padStart(2, "0");
const key = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1);
const ymd = (d) => key(d) + "-" + pad(d.getDate());
const today = () => ymd(new Date());
const dd = (s) => s.slice(8) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4);
let db = mk(),
  type = "out",
  eid = null,
  tm,
  writeQueue = Promise.resolve();
let cur = new Date();
cur = new Date(cur.getFullYear(), cur.getMonth(), 1);
const fix = () =>
  db.items.forEach((x) => {
    if (!x.r) x.r = ymd(new Date(x.id));
  });
fix();
const save = () => {
  const snapshot = JSON.parse(JSON.stringify(db));
  writeQueue = writeQueue
    .then(async () => {
      await Store.save(snapshot);
      return true;
    })
    .catch((error) => {
      console.error("Échec de l’enregistrement des données", error);
      toast("Erreur d’enregistrement dans PostgreSQL");
      return false;
    });
  return writeQueue;
};
const fmt = (n) =>
  new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(n) +
  " " +
  db.cur;
const sg = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + fmt(Math.abs(n));
const sum = (m, t) =>
  db.items
    .filter((i) => i.d.startsWith(m) && i.t === t)
    .reduce((s, i) => s + i.a, 0);
const bycat = (m) => {
  const r = {};
  db.items
    .filter((i) => i.d.startsWith(m) && i.t === "out")
    .forEach((i) => (r[i.c] = (r[i.c] || 0) + i.a));
  return r;
};

function toast(msg, undo) {
  $("tmsg").textContent = msg;
  $("tu").hidden = !undo;
  $("tu").onclick = () => {
    if (undo) undo();
    $("toast").hidden = true;
  };
  $("toast").hidden = false;
  clearTimeout(tm);
  tm = setTimeout(() => ($("toast").hidden = true), 5000);
}
function setType(t) {
  type = t;
  $("bout").className = t === "out" ? "on" : "";
  $("bin").className = t === "in" ? "on" : "";
  $("c").innerHTML = "";
  db.cats[t].forEach((c) => $("c").append(new Option(c)));
}
const tab = (n) => {
  [1, 2, 3].forEach((i) => {
    $("v" + i).hidden = i !== n;
    $("t" + i).className = i === n ? "on" : "";
  });
  scrollTo(0, 0);
};

function ent(x, full) {
  const w = el("div", "jr"),
    r = el("div", "row"),
    a = el("div", "grow");
  a.append(
    el("div", "l", x.l || x.c),
    el(
      "div",
      "mu",
      x.c +
        " · " +
        (full
          ? "Mouvement " + dd(x.d) + " · Enregistré " + dd(x.r)
          : dd(x.d).slice(0, 5)),
    ),
  );
  if (x.n) a.append(el("div", "nt", x.n));
  const v = el("b", x.t, (x.t === "in" ? "+ " : "− ") + fmt(x.a)),
    e = el("button", "x", "✎"),
    b = el("button", "x", "×");
  e.setAttribute("aria-label", "Modifier");
  b.setAttribute("aria-label", "Supprimer");
  e.onclick = () => edit(x.id);
  b.onclick = () => del(x.id);
  r.append(a, v, e, b);
  w.append(r);
  return w;
}

function edit(id) {
  const x = db.items.find((z) => z.id === id);
  if (!x) return;
  eid = id;
  tab(1);
  setType(x.t);
  if (![...$("c").options].some((o) => o.value === x.c))
    $("c").append(new Option(x.c));
  $("a").value = x.a;
  $("l").value = x.l || "";
  $("n").value = x.n || "";
  $("c").value = x.c;
  $("d").value = x.d;
  $("ok").textContent = "Enregistrer";
  $("cancel").hidden = false;
  $("form").scrollIntoView({ behavior: "smooth" });
}
function reset() {
  eid = null;
  $("a").value = $("l").value = $("n").value = "";
  $("ok").textContent = "Ajouter";
  $("cancel").hidden = true;
}
function del(id) {
  const i = db.items.findIndex((z) => z.id === id);
  if (i < 0) return;
  const x = db.items.splice(i, 1)[0];
  if (eid === id) reset();
  save();
  render();
  toast("Écriture supprimée", () => {
    db.items.push(x);
    save();
    render();
  });
}

function render() {
  const pd = new Date(cur.getFullYear(), cur.getMonth() - 1, 1),
    m = key(cur),
    p = key(pd);
  $("mois").textContent = cur.toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
  });
  $("pm").textContent = pd.toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
  });
  const i = sum(m, "in"),
    o = sum(m, "out"),
    s = i - o,
    pi = sum(p, "in"),
    po = sum(p, "out");
  $("solde").textContent = sg(s);
  $("solde").className = "big " + (s < 0 ? "out" : "in");
  $("tin").textContent = "+ " + fmt(i);
  $("tout").textContent = "− " + fmt(o);
  const days =
    m === key(new Date())
      ? new Date().getDate()
      : new Date(cur.getFullYear(), cur.getMonth() + 1, 0).getDate();
  $("taux").textContent = [
    i > 0 ? "Épargne : " + Math.round((s / i) * 100) + " % des entrées" : "",
    o > 0 ? "Moyenne : " + fmt(o / days) + " de dépenses par jour" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const c1 = bycat(m),
    c0 = bycat(p),
    CB = $("cats");
  CB.innerHTML = "";
  const names = db.cats.out.filter((c) => c1[c] || db.budgets[c]);
  Object.keys(c1).forEach((c) => {
    if (!names.includes(c)) names.push(c);
  });
  if (!names.length) CB.append(el("div", "empty", "Aucune dépense ce mois-ci"));
  names.forEach((c) => {
    const s2 = c1[c] || 0,
      b = db.budgets[c] || 0,
      w = el("div", "cat"),
      r = el("div", "row");
    r.append(
      el("span", null, c),
      el("span", "mu", fmt(s2) + (b ? " / " + fmt(b) : "")),
    );
    w.append(r);
    if (b) {
      const bar = el("div", "bar" + (s2 > b ? " ov" : "")),
        f = el("i");
      f.style.width = Math.min(100, (s2 / b) * 100) + "%";
      bar.append(f);
      w.append(bar);
    }
    CB.append(w);
  });
  const dl = (a, b, bad) => {
    const d = a - b;
    if (!d) return '<td class="mu">=</td>';
    const pc = b
      ? " (" + (d > 0 ? "+" : "−") + Math.round((Math.abs(d) / b) * 100) + " %)"
      : "";
    return (
      '<td class="' +
      (d > 0 === bad ? "out" : "in") +
      '">' +
      sg(d) +
      pc +
      "</td>"
    );
  };
  const row = (n, a, b, bad) =>
    "<tr><td></td><td>" + fmt(a) + "</td>" + dl(a, b, bad) + "</tr>";
  const tr = (n, a, b, bad) =>
    row(n, a, b, bad).replace(
      "<td></td>",
      "<td>" + n.replace(/[&<]/g, "") + "</td>",
    );
  let h =
    "<tr><th></th><th>Ce mois</th><th>Écart</th></tr>" +
    tr("Entrées", i, pi, false) +
    tr("Sorties", o, po, true) +
    tr("Solde", s, pi - po, false);
  [...new Set([...Object.keys(c1), ...Object.keys(c0)])].forEach((c) => {
    h += tr(c, c1[c] || 0, c0[c] || 0, true);
  });
  $("cmp").innerHTML = h;
  const L = $("list");
  L.innerHTML = "";
  const rows = db.items
    .filter((x) => x.d.startsWith(m))
    .sort((a, b) => b.d.localeCompare(a.d) || b.id - a.id);
  if (!rows.length) L.append(el("div", "empty", "Aucune opération ce mois-ci"));
  rows.forEach((x) => L.append(ent(x, false)));
  jr();
}

function jr() {
  const md = $("jm").value,
    t = today();
  let a, b;
  if (md === "m") {
    const v = $("jv").value || t.slice(0, 7);
    a = v + "-01";
    b = v + "-31";
  } else if (md === "y") {
    const v = $("jy").value || t.slice(0, 4);
    a = v + "-01-01";
    b = v + "-12-31";
  } else {
    a = $("ja").value || "0000-01-01";
    b = $("jb").value || "9999-12-31";
  }
  $("jmw").hidden = md !== "m";
  $("jyw").hidden = md !== "y";
  $("jpw").hidden = md !== "p";
  const q = $("js").value.trim().toLowerCase(),
    ty = $("jt").value;
  const rows = db.items
    .filter(
      (x) =>
        x.d >= a &&
        x.d <= b &&
        (!ty || x.t === ty) &&
        (!q ||
          ((x.l || "") + " " + (x.n || "") + " " + x.c)
            .toLowerCase()
            .includes(q)),
    )
    .sort((p, q2) => q2.d.localeCompare(p.d) || q2.id - p.id);
  const i = rows.filter((x) => x.t === "in").reduce((s, x) => s + x.a, 0),
    o = rows.filter((x) => x.t === "out").reduce((s, x) => s + x.a, 0);
  $("jsum").textContent =
    "Recettes " +
    fmt(i) +
    " · Dépenses " +
    fmt(o) +
    " · Solde " +
    sg(i - o) +
    " · " +
    rows.length +
    " écriture" +
    (rows.length > 1 ? "s" : "");
  const L = $("jl");
  L.innerHTML = "";
  if (!rows.length)
    L.append(el("div", "empty", "Aucune écriture sur cette période"));
  rows.forEach((x) => L.append(ent(x, true)));
}

function sets() {
  $("cu").value = db.cur;
  $("co").value = db.cats.out.join(", ");
  $("ci").value = db.cats.in.join(", ");
  const B = $("bud");
  B.innerHTML = "";
  db.cats.out.forEach((c) => {
    const r = el("div", "row"),
      i = el("input");
    i.type = "number";
    i.inputMode = "decimal";
    i.min = 0;
    i.placeholder = "Aucun";
    i.value = db.budgets[c] || "";
    i.style.cssText = "width:140px;margin:0 0 8px";
    i.setAttribute("aria-label", "Budget " + c);
    i.onchange = () => {
      const v = parseFloat(i.value);
      if (v > 0) db.budgets[c] = v;
      else delete db.budgets[c];
      save();
      render();
    };
    r.append(el("span", null, c), i);
    B.append(r);
  });
}
function init() {
  fix();
  setType("out");
  sets();
  render();
}

async function start() {
  try {
    const result = await Store.loadRemote();
    db = Object.assign(mk(), result.data || {});
    fix();
    init();
    $("status").hidden = true;
    document.querySelector("main").hidden = false;
  } catch (error) {
    console.error("Impossible de charger le budget", error);
    $("status").textContent =
      "Connexion impossible. Lancez le serveur (npm start), vérifiez la configuration PostgreSQL puis rechargez la page.";
  }
}

const list = (s) => [
  ...new Set(
    s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
  ),
];
$("cu").oninput = () => {
  db.cur = $("cu").value.trim() || "Ar";
  save();
  render();
};
$("co").onchange = () => {
  const l = list($("co").value);
  if (l.length) {
    db.cats.out = l;
    save();
    setType(type);
  }
  sets();
  render();
};
$("ci").onchange = () => {
  const l = list($("ci").value);
  if (l.length) {
    db.cats.in = l;
    save();
    setType(type);
  }
  sets();
};
const csv = () => {
  const q = (s) => '"' + String(s == null ? "" : s).replace(/"/g, '""') + '"';
  return [
    "date_mouvement;date_enregistrement;type;categorie;libelle;montant;note",
  ]
    .concat(
      [...db.items]
        .sort((p, r) => p.d.localeCompare(r.d))
        .map((x) =>
          [
            x.d,
            x.r,
            x.t === "in" ? "recette" : "depense",
            q(x.c),
            q(x.l),
            x.a,
            q(x.n),
          ].join(";"),
        ),
    )
    .join("\n");
};
const out = (s) => {
  $("dat").value = s;
  $("dat").select();
  try {
    navigator.clipboard.writeText(s).then(
      () => toast("Copié dans le presse-papiers"),
      () => {},
    );
  } catch (e) {}
};
$("ej").onclick = () => out(JSON.stringify(db, null, 1));
$("ec").onclick = () => out(csv());
$("im").onclick = () => {
  try {
    const o = JSON.parse($("dat").value);
    if (!Array.isArray(o.items)) throw 0;
    db = Object.assign(mk(), o);
    save().then((saved) => {
      if (saved) toast("Données importées");
    });
    init();
  } catch (e) {
    toast("Sauvegarde JSON invalide");
  }
};

[1, 2, 3].forEach((i) => ($("t" + i).onclick = () => tab(i)));
$("prev").onclick = () => {
  cur = new Date(cur.getFullYear(), cur.getMonth() - 1, 1);
  render();
};
$("next").onclick = () => {
  cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
  render();
};
$("bout").onclick = () => setType("out");
$("bin").onclick = () => setType("in");
["jm", "jv", "jy", "ja", "jb", "js", "jt"].forEach((id) => {
  $(id).onchange = jr;
  $(id).oninput = jr;
});
$("cancel").onclick = reset;
$("ok").onclick = () => {
  const a = parseFloat($("a").value);
  if (!(a > 0)) {
    $("a").focus();
    return;
  }
  const d = $("d").value || today(),
    o = {
      t: type,
      a: a,
      l: $("l").value.trim(),
      n: $("n").value.trim(),
      c: $("c").value,
      d: d,
    };
  if (eid)
    Object.assign(
      db.items.find((z) => z.id === eid),
      o,
    );
  else db.items.push(Object.assign(o, { id: Date.now(), r: today() }));
  save();
  reset();
  cur = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, 1);
  render();
};
["a", "l", "n"].forEach((id) =>
  $(id).addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("ok").click();
  }),
);
$("d").value = today();
$("jv").value = today().slice(0, 7);
$("jy").value = today().slice(0, 4);
start();
