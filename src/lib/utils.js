// Date "YYYY-MM-DD" en heure LOCALE. Surtout pas toISOString() (UTC) : en France,
// minuit local tombe encore la veille en UTC, ce qui décalait d'un jour le
// calendrier (et datait de la veille une séance postée entre 0h et 2h).
export const todayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const fmtDate = (key) => {
  const d = new Date(key + "T00:00:00");
  return d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
};

// Heure de création (session.createdAt, un timestamp ms) au format "14:32".
export const fmtTime = (ms) => new Date(ms).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

// Durée d'une séance (minutes) au format "1h30" (ou juste "45min" sous l'heure) —
// plus lisible d'un coup d'œil qu'un nombre brut de minutes.
export function fmtDuration(min) {
  const m = Number(min) || 0;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return h === 0 ? `${rest}min` : `${h}h${String(rest).padStart(2, "0")}`;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export const norm = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// Convertit les exercices d'un preset (nom + nombre de series + eventuel temps de
// repos/objectif de reps par defaut) en exercices prets pour ExercisesEditor (series
// vides a remplir, mais deja pre-remplies de repos/objectif si le preset en a).
// Sert aussi bien a demarrer une seance depuis un preset qu'a laisser un participant
// remplir ses propres stats a partir d'un preset.
export const presetToExercises = (preset) =>
  preset.exercises.map((ex) => ({
    name: ex.name,
    supersetGroup: ex.supersetGroup ?? null,
    sets: Array.from({ length: ex.setCount }, () => ({
      reps: "", weight: "", weightType: "external", mode: ex.mode === "time" ? "time" : "reps", seconds: "",
      restSeconds: ex.restSeconds != null ? String(ex.restSeconds) : "",
      targetMin: ex.targetMin != null ? String(ex.targetMin) : "",
      targetMax: ex.targetMax != null ? String(ex.targetMax) : "",
    })),
  }));

// Supersets : les exercices consécutifs qui partagent le même supersetGroup sont
// enchaînés. Renvoie des blocs [{ group, items: [{ ex, index }] }] dans l'ordre ; un
// exercice classique forme un bloc à lui seul (group null).
export function groupSupersets(exercises) {
  const blocks = [];
  exercises.forEach((ex, index) => {
    const last = blocks[blocks.length - 1];
    if (ex.supersetGroup != null && last && last.group === ex.supersetGroup) last.items.push({ ex, index });
    else blocks.push({ group: ex.supersetGroup ?? null, items: [{ ex, index }] });
  });
  return blocks;
}

// Un superset réduit à un seul exercice redevient un exercice classique, et les
// groupes sont renumérotés 1, 2, 3... (ce qui est stocké en base).
export function normalizeSupersets(exercises) {
  let n = 0;
  return groupSupersets(exercises).flatMap((b) => {
    const group = b.group != null && b.items.length > 1 ? ++n : null;
    return b.items.map(({ ex }) => ({ ...ex, supersetGroup: group }));
  });
}

// Enchaîne `newItems` après l'exercice i pour former (ou agrandir) un superset :
// - exercice i pas encore choisi (name vide) : il est remplacé par newItems ;
// - exercice i déjà dans un superset : newItems s'ajoutent à la fin de ce superset ;
// - sinon : l'exercice i et newItems forment un nouveau superset.
export function chainExercises(list, i, newItems) {
  const cur = list[i];
  const group = cur.supersetGroup ?? Date.now();
  const tagged = newItems.map((x) => ({ ...x, supersetGroup: group }));
  if (!cur.name) return normalizeSupersets([...list.slice(0, i), ...tagged, ...list.slice(i + 1)]);
  let end = i;
  while (end + 1 < list.length && cur.supersetGroup != null && list[end + 1].supersetGroup === cur.supersetGroup) end++;
  const next = [...list];
  next[i] = { ...cur, supersetGroup: group };
  next.splice(end + 1, 0, ...tagged);
  return normalizeSupersets(next);
}

// Monte (dir -1) ou descend (dir 1) l'exercice i sans casser les supersets : dans un
// superset, il permute avec son voisin du même superset ; sinon son bloc entier
// (exercice seul ou superset complet) passe devant/derrière le bloc voisin.
export function moveExercise(list, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  if (list[i].supersetGroup != null && list[i].supersetGroup === list[j].supersetGroup) {
    const arr = [...list];
    [arr[i], arr[j]] = [arr[j], arr[i]];
    return arr;
  }
  const blocks = groupSupersets(list);
  const b = blocks.findIndex((bl) => bl.items.some((it) => it.index === i));
  const c = b + dir;
  if (c < 0 || c >= blocks.length) return list;
  [blocks[b], blocks[c]] = [blocks[c], blocks[b]];
  return blocks.flatMap((bl) => bl.items.map((it) => it.ex));
}

// Dropsets : chaque série (isDrop false) suivie de ses paliers (isDrop true).
// Renvoie [{ set, number, index, drops: [{ set, index }] }] ; number = numéro de série
// affiché (les drops ne comptent pas), index = position dans le tableau d'origine.
// Un drop sans série devant lui (en tête) est traité comme une série normale.
export function groupDrops(sets) {
  const groups = [];
  sets.forEach((set, index) => {
    const last = groups[groups.length - 1];
    if (set.isDrop && last) last.drops.push({ set, index });
    else groups.push({ set, number: groups.length + 1, index, drops: [] });
  });
  return groups;
}

// Résumé compact d'une série et de ses drops : "10×60kg → 8×45kg → 6×30kg".
export const formatSetWithDrops = (group) => [group.set, ...group.drops.map((d) => d.set)].map(formatSet).join(" → ");

// Vue perso d'une séance : un participant peut donner son propre titre/photo à une
// séance créée par un autre (ex: "Legs" dans une séance "Fullbody"). Ils ne
// remplacent ceux de la séance que pour lui ; sharedTitle/sharedPhoto gardent les
// vrais (formulaire "Modifier la séance", rappel du titre d'origine).
// Le créateur n'a pas de version perso : il modifie directement la séance.
export function personalizeSession(session, userId) {
  const mine = userId !== session.creator ? session.entries?.[userId] : null;
  return {
    ...session,
    title: mine?.title || session.title,
    photo: mine?.photo || session.photo,
    sharedTitle: session.title,
    sharedPhoto: session.photo,
  };
}

// Ordre du fil : date décroissante, puis heure de publication décroissante.
const sessionOrder = (a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1);

// Fusionne des séances rechargées individuellement (temps réel) dans la liste
// paginée déjà affichée :
// - une séance demandée mais non renvoyée a été supprimée → retirée ;
// - une séance existante est remplacée par sa nouvelle version ;
// - une nouvelle séance est ajoutée à sa place, sauf si elle est plus ancienne que
//   la page chargée alors qu'il reste des pages (elle arrivera avec "charger plus",
//   et l'ajouter maintenant fausserait le curseur de pagination).
export function mergeSessions(prev, fetched, requestedIds, { hasMore }) {
  const byId = new Map(fetched.map((s) => [s.id, s]));
  const requested = new Set(requestedIds);
  const oldest = prev[prev.length - 1];
  const next = prev.filter((s) => !requested.has(s.id) || byId.has(s.id)).map((s) => byId.get(s.id) || s);
  const known = new Set(prev.map((s) => s.id));
  fetched.forEach((s) => {
    if (known.has(s.id)) return;
    if (hasMore && oldest && sessionOrder(s, oldest) > 0) return;
    next.push(s);
  });
  return next.sort(sessionOrder);
}

// Charge effective d'une série selon son type (voir ExercisesEditor pour l'UI) :
// - external : la charge saisie telle quelle
// - bodyweight : le poids du corps figé sur l'entrée (snapshot au moment de la saisie)
// - bodyweight_plus : poids du corps + lest ajouté
// - assisted : poids du corps - assistance de la machine
export function effectiveSetLoad(set, bodyweightKg) {
  const bw = Number(bodyweightKg) || 0;
  const w = Number(set.weight) || 0;
  switch (set.weightType) {
    case "bodyweight": return bw;
    case "bodyweight_plus": return bw + w;
    case "assisted": return Math.max(0, bw - w);
    default: return w;
  }
}

// bodyweightKg : snapshot du poids figé sur l'entrée (session_entries.bodyweight_kg).
// Les séries en mode "temps" (mode === "time") ne comptent pas dans le tonnage.
export function volumeOf(exercises, bodyweightKg) {
  if (!exercises) return 0;
  return exercises.reduce(
    (tot, ex) =>
      tot +
      ex.sets.reduce((s, set) => {
        if (set.mode === "time") return s;
        return s + (Number(set.reps) || 0) * effectiveSetLoad(set, bodyweightKg);
      }, 0),
    0
  );
}

// Redimensionne et compresse une image côté client avant upload (limite la taille
// des fichiers envoyés à Supabase Storage). Retourne un Blob prêt à uploader.
export function compressImageToBlob(file, maxW = 480, quality = 0.6) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Échec de compression"))), "image/jpeg", quality);
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Entrées d'un user + exercice où sa charge a le plus progressé (1re séance -> meilleure séance)
export function computeProfileInsights(userId, entries, sessions) {
  const myEntries = entries
    .filter((e) => e.userId === userId)
    .map((e) => ({ ...e, session: sessions.find((s) => s.id === e.sessionId) }))
    .filter((e) => e.session)
    .sort((a, b) => (a.session.date < b.session.date ? 1 : -1));

  const byExo = {};
  [...myEntries].sort((a, b) => (a.session.date > b.session.date ? 1 : -1)).forEach((e) => {
    e.exercises.forEach((ex) => {
      const best = Math.max(0, ...ex.sets.filter((s) => s.weightType === "external" && isSetFilled(s)).map((s) => Number(s.weight) || 0));
      if (!best) return;
      if (!byExo[ex.name]) byExo[ex.name] = { first: best, best };
      else if (best > byExo[ex.name].best) byExo[ex.name].best = best;
    });
  });
  let bestProgress = null;
  Object.entries(byExo).forEach(([name, v]) => {
    const delta = v.best - v.first;
    if (delta > 0 && (!bestProgress || delta > bestProgress.delta)) bestProgress = { name, delta, first: v.first, best: v.best };
  });

  return { myEntries, bestProgress };
}

// Records perso calculés depuis l'historique (plus de saisie manuelle). Pour chaque
// exercice, la meilleure série réellement faite (drops exclus) :
// - avec une charge (externe, lestée...) : la plus lourde (charge effective, donc
//   lest + poids du corps), à égalité celle avec le plus de reps ;
// - au poids du corps uniquement : le plus de reps ;
// - en temps uniquement (gainage, isométrie...) : le plus long, à égalité le plus lourd.
// entries : [{ sessionId, bodyweightKg, exercises }] ; sessions : [{ id, date }].
// Renvoie { [nom]: { set, kind: "load"|"reps"|"time", date, sessionId, sessionCount } }.
export function computePersonalRecords(entries, sessions) {
  const dateOf = new Map(sessions.map((s) => [s.id, s.date]));
  const byName = {};
  entries.forEach((e) => {
    const date = dateOf.get(e.sessionId);
    if (!date) return;
    e.exercises.forEach((ex) => {
      const sets = ex.sets.filter((s) => !s.isDrop && isSetFilled(s) && (s.mode === "time" ? Number(s.seconds) > 0 : Number(s.reps) > 0));
      if (!sets.length) return;
      const rec = (byName[ex.name] = byName[ex.name] || { candidates: [], sessions: new Set() });
      rec.sessions.add(e.sessionId);
      sets.forEach((set) => rec.candidates.push({ set, date, sessionId: e.sessionId, load: effectiveSetLoad(set, e.bodyweightKg) }));
    });
  });

  const records = {};
  Object.entries(byName).forEach(([name, { candidates, sessions: done }]) => {
    const reps = candidates.filter((c) => c.set.mode !== "time");
    const weighted = reps.filter((c) => c.set.weightType !== "bodyweight");
    let kind, pool, score;
    if (weighted.length) { kind = "load"; pool = weighted; score = (c) => [c.load, Number(c.set.reps)]; }
    else if (reps.length) { kind = "reps"; pool = reps; score = (c) => [Number(c.set.reps), 0]; }
    else { kind = "time"; pool = candidates; score = (c) => [Number(c.set.seconds), c.load]; }
    // À score égal, la plus ancienne garde le record (c'est là qu'il a été établi).
    const best = pool.reduce((a, c) => {
      const [a1, a2] = score(a), [c1, c2] = score(c);
      if (c1 !== a1) return c1 > a1 ? c : a;
      if (c2 !== a2) return c2 > a2 ? c : a;
      return c.date < a.date ? c : a;
    });
    records[name] = { set: best.set, kind, date: best.date, sessionId: best.sessionId, sessionCount: done.size };
  });
  return records;
}

// Exercices affichés en PR : ceux choisis par le user (dans son ordre) s'il en a
// choisi, sinon ses `limit` exercices les plus pratiqués.
export function pickRecordNames(records, chosen, limit = 6) {
  if (chosen?.length) return chosen.filter((name) => records[name]);
  return Object.keys(records)
    .sort((a, b) => records[b].sessionCount - records[a].sessionCount || a.localeCompare(b))
    .slice(0, limit);
}

// Une série est "faite" dès que sa valeur principale est saisie (reps, ou secondes en
// mode temps). Sinon elle est "à remplir" (exercice prévu mais pas encore renseigné).
export const isSetFilled = (s) => {
  const v = s.mode === "time" ? s.seconds : s.reps;
  return v !== "" && v != null;
};

// Formate une série pour un affichage compact ("10×50kg", "8 PDC+5kg", "45s"...).
// Utilisé pour la comparaison avec une séance passée (pas besoin des infos
// contextuelles complètes, juste une lecture rapide).
export function formatSet(s) {
  if (!isSetFilled(s)) return "à remplir";
  const load = setLoadLabel(s);
  if (s.mode === "time") return load ? `${s.seconds}s×${load}` : `${s.seconds}s`;
  if (!load) return `${s.reps} reps`;
  return s.weightType === "external" ? `${s.reps}×${load}` : `${s.reps} ${load}`;
}

// Charge d'une série en texte ("30kg", "PDC", "PDC+10kg", "PDC-15kg"), ou null s'il
// n'y a rien à afficher : charge externe vide, ou série en temps au poids du corps
// (une planche "PDC" n'apprend rien). Vaut pour les séries en reps comme en temps
// (isométrie lestée : "15s×30kg").
export function setLoadLabel(s) {
  const w = s.weight === "" || s.weight == null ? null : Number(s.weight);
  if (s.weightType === "bodyweight") return s.mode === "time" ? null : "PDC";
  if (s.weightType === "bodyweight_plus") return w ? `PDC+${w}kg` : s.mode === "time" ? null : "PDC";
  if (s.weightType === "assisted") return w ? `PDC-${w}kg` : s.mode === "time" ? null : "PDC";
  return w != null ? `${w}kg` : null;
}

// Historique par exercice d'un user : { [nomExercice]: [{date, sessionId, setIndex, reps, weight}, ...] }
// UNE ENTREE PAR SERIE (pas juste la meilleure), triée chronologiquement (date de la
// séance puis position dans la séance). Sert à l'onglet "Suivi" (graphique par exercice).
// Ne couvre que les séries en mode "reps" (les séries en temps n'ont pas de charge/reps
// comparables).
export function exerciseSetHistoryByName(entries, sessions, userId) {
  const byName = {};
  entries
    .filter((e) => e.userId === userId)
    .forEach((e) => {
      const session = sessions.find((s) => s.id === e.sessionId);
      if (!session) return;
      e.exercises.forEach((ex) => {
        ex.sets.forEach((s, i) => {
          if (s.mode === "time") return;
          const reps = Number(s.reps) || 0;
          if (!reps) return;
          const weight = effectiveSetLoad(s, e.bodyweightKg);
          (byName[ex.name] = byName[ex.name] || []).push({ date: session.date, sessionId: session.id, setIndex: i, reps, weight });
        });
      });
    });
  Object.values(byName).forEach((arr) =>
    arr.sort((a, b) => (a.date === b.date ? a.setIndex - b.setIndex : a.date < b.date ? -1 : 1))
  );
  return byName;
}

// Streak tolérant à 1 jour de repos entre deux séances (utile pour un split PPL avec repos)
export function computeStreak(datesDesc) {
  if (!datesDesc.length) return 0;
  const today = todayKey();
  const yesterday = todayKey(new Date(Date.now() - 86400000));
  if (datesDesc[0] !== today && datesDesc[0] !== yesterday) return 0;
  let count = 1;
  for (let i = 0; i < datesDesc.length - 1; i++) {
    const gapDays = Math.round((new Date(datesDesc[i] + "T00:00:00") - new Date(datesDesc[i + 1] + "T00:00:00")) / 86400000);
    if (gapDays <= 2) count++;
    else break;
  }
  return count;
}
