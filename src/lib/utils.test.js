import { describe, it, expect } from "vitest";
import {
  presetToExercises,
  effectiveSetLoad,
  volumeOf,
  formatSet,
  exerciseSetHistoryByName,
  computeStreak,
  todayKey,
  groupSupersets,
  normalizeSupersets,
  chainExercises,
  mergeSessions,
  groupDrops,
  formatSetWithDrops,
  personalizeSession,
  isSetFilled,
  moveExercise,
  computePersonalRecords,
  pickRecordNames,
  setLoadLabel,
} from "./utils";

describe("presetToExercises", () => {
  it("reporte le mode 'time' et l'objectif du preset sur chaque série générée", () => {
    const preset = { exercises: [{ name: "Gainage", setCount: 3, mode: "time", restSeconds: 45, targetMin: 30, targetMax: 60 }] };
    const [ex] = presetToExercises(preset);
    expect(ex.sets).toHaveLength(3);
    expect(ex.sets.every((s) => s.mode === "time")).toBe(true);
    expect(ex.sets[0]).toMatchObject({ targetMin: "30", targetMax: "60", restSeconds: "45", reps: "", seconds: "" });
  });

  it("preset sans mode explicite (ancien preset) -> 'reps' par défaut", () => {
    const preset = { exercises: [{ name: "Squat", setCount: 2 }] };
    const [ex] = presetToExercises(preset);
    expect(ex.sets[0].mode).toBe("reps");
    expect(ex.sets[0].restSeconds).toBe("");
    expect(ex.sets[0].targetMin).toBe("");
  });
});

describe("effectiveSetLoad", () => {
  it("charge externe : la valeur saisie telle quelle", () => {
    expect(effectiveSetLoad({ weightType: "external", weight: 80 }, 70)).toBe(80);
  });
  it("bodyweight : le poids du corps snapshot", () => {
    expect(effectiveSetLoad({ weightType: "bodyweight", weight: "" }, 70)).toBe(70);
  });
  it("bodyweight_plus : poids du corps + lest", () => {
    expect(effectiveSetLoad({ weightType: "bodyweight_plus", weight: 10 }, 70)).toBe(80);
  });
  it("assisted : poids du corps - assistance, jamais négatif", () => {
    expect(effectiveSetLoad({ weightType: "assisted", weight: 20 }, 70)).toBe(50);
    expect(effectiveSetLoad({ weightType: "assisted", weight: 100 }, 70)).toBe(0);
  });
});

describe("volumeOf", () => {
  it("ignore les séries en mode 'time' dans le tonnage", () => {
    const exercises = [
      { sets: [{ mode: "reps", reps: 10, weightType: "external", weight: 50 }, { mode: "time", seconds: 30 }] },
    ];
    expect(volumeOf(exercises, 0)).toBe(500);
  });
  it("retourne 0 si pas d'exercices", () => {
    expect(volumeOf(null, 70)).toBe(0);
  });
});

describe("formatSet", () => {
  it("formate une série en temps", () => {
    expect(formatSet({ mode: "time", seconds: 45 })).toBe("45s");
  });
  it("formate une série en reps avec charge externe", () => {
    expect(formatSet({ reps: 10, weightType: "external", weight: 50 })).toBe("10×50kg");
  });
  it("formate une série au poids du corps", () => {
    expect(formatSet({ reps: 12, weightType: "bodyweight" })).toBe("12 PDC");
  });
});

describe("exerciseSetHistoryByName", () => {
  it("une entrée par série (pas juste la meilleure), triée chronologiquement", () => {
    const sessions = [{ id: "s1", date: "2026-01-01" }, { id: "s2", date: "2026-01-08" }];
    const entries = [
      { userId: "u1", sessionId: "s1", bodyweightKg: 70, exercises: [{ name: "Squat", sets: [
        { mode: "reps", reps: 10, weightType: "external", weight: 50 },
        { mode: "reps", reps: 8, weightType: "external", weight: 55 },
      ] }] },
      { userId: "u1", sessionId: "s2", bodyweightKg: 70, exercises: [{ name: "Squat", sets: [
        { mode: "reps", reps: 5, weightType: "external", weight: 60 },
      ] }] },
    ];
    const byName = exerciseSetHistoryByName(entries, sessions, "u1");
    expect(byName.Squat).toHaveLength(3);
    expect(byName.Squat.map((p) => p.weight)).toEqual([50, 55, 60]);
  });

  it("ignore les séries en mode 'time' et les autres users", () => {
    const sessions = [{ id: "s1", date: "2026-01-01" }];
    const entries = [
      { userId: "u1", sessionId: "s1", bodyweightKg: 70, exercises: [{ name: "Gainage", sets: [{ mode: "time", seconds: 30 }] }] },
      { userId: "u2", sessionId: "s1", bodyweightKg: 70, exercises: [{ name: "Squat", sets: [{ mode: "reps", reps: 10, weightType: "external", weight: 50 }] }] },
    ];
    expect(exerciseSetHistoryByName(entries, sessions, "u1")).toEqual({});
  });
});

describe("computeStreak", () => {
  it("0 si la dernière séance ne date pas d'hier/aujourd'hui", () => {
    expect(computeStreak(["2020-01-01"])).toBe(0);
  });
  it("compte les séances consécutives (tolère jusqu'à 2 jours d'écart)", () => {
    const today = todayKey();
    const d = (n) => todayKey(new Date(Date.now() - n * 86400000));
    expect(computeStreak([today, d(2), d(4)])).toBe(3);
  });
  it("s'arrête au premier trou de plus de 2 jours", () => {
    const today = todayKey();
    const d = (n) => todayKey(new Date(Date.now() - n * 86400000));
    expect(computeStreak([today, d(2), d(10)])).toBe(2);
  });
});

describe("supersets", () => {
  const ex = (name, supersetGroup = null) => ({ name, supersetGroup, sets: [] });

  it("groupSupersets regroupe les exercices consécutifs d'un même groupe", () => {
    const blocks = groupSupersets([ex("Squat"), ex("Dips", 7), ex("Tractions", 7), ex("Gainage")]);
    expect(blocks.map((b) => b.items.map((it) => it.ex.name))).toEqual([["Squat"], ["Dips", "Tractions"], ["Gainage"]]);
    expect(blocks[1].items.map((it) => it.index)).toEqual([1, 2]);
  });

  it("deux exercices classiques consécutifs restent séparés", () => {
    expect(groupSupersets([ex("A"), ex("B")])).toHaveLength(2);
  });

  it("normalizeSupersets renumérote les groupes 1, 2...", () => {
    const out = normalizeSupersets([ex("A", 1700000000000), ex("B", 1700000000000), ex("C"), ex("D", 42), ex("E", 42)]);
    expect(out.map((e) => e.supersetGroup)).toEqual([1, 1, null, 2, 2]);
  });

  it("un superset réduit à un seul exercice redevient classique", () => {
    expect(normalizeSupersets([ex("A", 5), ex("B")]).map((e) => e.supersetGroup)).toEqual([null, null]);
  });
});

describe("presetToExercises avec supersets", () => {
  it("conserve le groupe du superset sur les exercices générés", () => {
    const preset = { exercises: [
      { name: "Dips", setCount: 3, supersetGroup: 1 },
      { name: "Tractions", setCount: 3, supersetGroup: 1 },
      { name: "Squat", setCount: 2 },
    ] };
    const out = presetToExercises(preset);
    expect(out.map((e) => e.supersetGroup)).toEqual([1, 1, null]);
    expect(groupSupersets(out).map((b) => b.items.length)).toEqual([2, 1]);
  });
});

describe("chainExercises", () => {
  const ex = (name, supersetGroup = null) => ({ name, supersetGroup });
  const names = (list) => list.map((e) => `${e.name}:${e.supersetGroup ?? "-"}`);

  it("remplace une carte vide par le superset choisi", () => {
    const out = chainExercises([ex("Squat"), ex("")], 1, [ex("Dips"), ex("Tractions")]);
    expect(names(out)).toEqual(["Squat:-", "Dips:1", "Tractions:1"]);
  });

  it("transforme un exercice déjà choisi en superset", () => {
    const out = chainExercises([ex("Dips"), ex("Squat")], 0, [ex("Tractions")]);
    expect(names(out)).toEqual(["Dips:1", "Tractions:1", "Squat:-"]);
  });

  it("ajoute à la fin d'un superset existant", () => {
    const out = chainExercises([ex("Dips", 1), ex("Tractions", 1), ex("Squat")], 0, [ex("Pompes")]);
    expect(names(out)).toEqual(["Dips:1", "Tractions:1", "Pompes:1", "Squat:-"]);
  });
});

describe("mergeSessions (rafraîchissement ciblé)", () => {
  const S = (id, date, createdAt = 0, title = id) => ({ id, date, createdAt, title });
  const prev = [S("c", "2026-10-03"), S("b", "2026-10-02"), S("a", "2026-10-01")];
  const ids = (l) => l.map((s) => s.id);

  it("remplace une séance modifiée", () => {
    const out = mergeSessions(prev, [S("b", "2026-10-02", 0, "nouveau")], ["b"], { hasMore: false });
    expect(ids(out)).toEqual(["c", "b", "a"]);
    expect(out[1].title).toBe("nouveau");
  });

  it("retire une séance supprimée", () => {
    expect(ids(mergeSessions(prev, [], ["b"], { hasMore: false }))).toEqual(["c", "a"]);
  });

  it("insère une nouvelle séance à sa place", () => {
    expect(ids(mergeSessions(prev, [S("d", "2026-10-04")], ["d"], { hasMore: true }))).toEqual(["d", "c", "b", "a"]);
    expect(ids(mergeSessions(prev, [S("e", "2026-10-02", 5)], ["e"], { hasMore: true }))).toEqual(["c", "e", "b", "a"]);
  });

  it("ignore une nouvelle séance plus ancienne que la page s'il reste des pages", () => {
    expect(ids(mergeSessions(prev, [S("z", "2026-09-01")], ["z"], { hasMore: true }))).toEqual(["c", "b", "a"]);
    expect(ids(mergeSessions(prev, [S("z", "2026-09-01")], ["z"], { hasMore: false }))).toEqual(["c", "b", "a", "z"]);
  });
});

describe("dropsets", () => {
  const set = (reps, weight, isDrop = false) => ({ reps, weight, weightType: "external", mode: "reps", isDrop });

  it("rattache les drops à la série qui les précède et numérote sans eux", () => {
    const groups = groupDrops([set(12, 60), set(10, 60), set(8, 45, true), set(6, 30, true), set(10, 60)]);
    expect(groups.map((g) => [g.number, g.index, g.drops.map((d) => d.index)])).toEqual([[1, 0, []], [2, 1, [2, 3]], [3, 4, []]]);
    expect(formatSetWithDrops(groups[1])).toBe("10×60kg → 8×45kg → 6×30kg");
  });

  it("un drop en tête devient une série normale", () => {
    expect(groupDrops([set(8, 45, true), set(6, 30, true)]).map((g) => g.drops.length)).toEqual([1]);
  });
});

describe("todayKey", () => {
  it("utilise la date locale, pas UTC (minuit local reste le bon jour)", () => {
    expect(todayKey(new Date(2026, 9, 1, 0, 30))).toBe("2026-10-01");
    expect(todayKey(new Date(2026, 0, 9, 23, 59))).toBe("2026-01-09");
  });
});

describe("personalizeSession (titre/photo perso)", () => {
  const session = {
    creator: "clara", title: "Fullbody", photo: "cover.jpg",
    entries: { clara: { title: null, photo: "old.jpg" }, me: { title: "Legs", photo: "mine.jpg" }, bob: { title: null, photo: null } },
  };

  it("remplace titre et photo dans ma vue seulement", () => {
    expect(personalizeSession(session, "me")).toMatchObject({ title: "Legs", photo: "mine.jpg", sharedTitle: "Fullbody", sharedPhoto: "cover.jpg" });
    expect(personalizeSession(session, "bob")).toMatchObject({ title: "Fullbody", photo: "cover.jpg" });
  });

  it("le créateur voit toujours la vraie séance", () => {
    expect(personalizeSession(session, "clara")).toMatchObject({ title: "Fullbody", photo: "cover.jpg" });
  });
});

describe("séries à remplir (exercices préparés)", () => {
  it("isSetFilled : une série sans reps (ou sans secondes en mode temps) est à remplir", () => {
    expect(isSetFilled({ mode: "reps", reps: "" })).toBe(false);
    expect(isSetFilled({ mode: "reps", reps: null })).toBe(false);
    expect(isSetFilled({ mode: "reps", reps: 0 })).toBe(true);
    expect(isSetFilled({ mode: "time", seconds: "", reps: 0 })).toBe(false);
  });
  it("formatSet affiche 'à remplir' plutôt que des valeurs vides", () => {
    expect(formatSet({ mode: "reps", reps: null, weightType: "external", weight: null })).toBe("à remplir");
  });
});

describe("moveExercise (réordonner)", () => {
  const ex = (name, supersetGroup = null) => ({ name, supersetGroup });
  const names = (list) => list.map((e) => `${e.name}:${e.supersetGroup ?? "-"}`);

  it("échange deux exercices classiques", () => {
    expect(names(moveExercise([ex("A"), ex("B"), ex("C")], 2, -1))).toEqual(["A:-", "C:-", "B:-"]);
  });
  it("déplace un superset entier comme un bloc", () => {
    expect(names(moveExercise([ex("A"), ex("B", 1), ex("C", 1)], 0, 1))).toEqual(["B:1", "C:1", "A:-"]);
  });
  it("à l'intérieur d'un superset, permute avec le voisin du superset", () => {
    expect(names(moveExercise([ex("B", 1), ex("C", 1), ex("A")], 1, -1))).toEqual(["C:1", "B:1", "A:-"]);
  });
  it("ne bouge pas au-delà des bords", () => {
    const list = [ex("A"), ex("B")];
    expect(moveExercise(list, 0, -1)).toBe(list);
  });
});

describe("computePersonalRecords (PR automatiques)", () => {
  const S = (reps, weight, extra = {}) => ({ mode: "reps", reps, weight, weightType: "external", isDrop: false, ...extra });
  const sessions = [{ id: "a", date: "2026-10-01" }, { id: "b", date: "2026-10-08" }];
  const entries = [
    { sessionId: "a", bodyweightKg: 70, exercises: [
      { name: "Squat", sets: [S(5, 100), S(8, 90)] },
      { name: "Pompes", sets: [S(30, null, { weightType: "bodyweight" })] },
      { name: "Gainage", sets: [{ mode: "time", seconds: 60 }] },
      { name: "Tractions", sets: [S(10, null, { weightType: "bodyweight" }), S(5, 10, { weightType: "bodyweight_plus" })] },
    ] },
    { sessionId: "b", bodyweightKg: 70, exercises: [
      { name: "Squat", sets: [S(7, 100), S(3, 110, { isDrop: true }), S(null, 200)] },
      { name: "Pompes", sets: [S(25, null, { weightType: "bodyweight" })] },
      { name: "Gainage", sets: [{ mode: "time", seconds: 90 }] },
    ] },
  ];
  const rec = computePersonalRecords(entries, sessions);

  it("charge max, départagée par les reps ; drops et séries à remplir ignorés", () => {
    expect(rec.Squat).toMatchObject({ kind: "load", date: "2026-10-08", sessionCount: 2 });
    expect([rec.Squat.set.reps, rec.Squat.set.weight]).toEqual([7, 100]);
  });
  it("poids du corps seul : le plus de reps ; temps : le plus long", () => {
    expect(rec.Pompes).toMatchObject({ kind: "reps", date: "2026-10-01" });
    expect(rec.Pompes.set.reps).toBe(30);
    expect(rec.Gainage).toMatchObject({ kind: "time", date: "2026-10-08" });
  });
  it("une série lestée compte en charge (poids du corps + lest)", () => {
    expect(rec.Tractions.kind).toBe("load");
    expect(rec.Tractions.set.weightType).toBe("bodyweight_plus");
  });
  it("pickRecordNames : la sélection du user, sinon les plus pratiqués", () => {
    expect(pickRecordNames(rec, ["Gainage", "Inconnu"])).toEqual(["Gainage"]);
    expect(pickRecordNames(rec, null, 2)).toEqual(["Gainage", "Pompes"]);
  });
});

describe("charge des séries en temps (isométrie lestée)", () => {
  it("affiche la charge avec le temps, et rien de plus au poids du corps", () => {
    expect(formatSet({ mode: "time", seconds: 15, weightType: "external", weight: "30" })).toBe("15s×30kg");
    expect(formatSet({ mode: "time", seconds: 45, weightType: "external", weight: "" })).toBe("45s");
    expect(formatSet({ mode: "time", seconds: 60, weightType: "bodyweight", weight: null })).toBe("60s");
    expect(formatSet({ mode: "time", seconds: 20, weightType: "bodyweight_plus", weight: 10 })).toBe("20s×PDC+10kg");
  });
  it("séries en reps : formats inchangés, et plus de 'nullkg' sans charge", () => {
    expect(formatSet({ mode: "reps", reps: 8, weightType: "bodyweight_plus", weight: 5 })).toBe("8 PDC+5kg");
    expect(formatSet({ mode: "reps", reps: 10, weightType: "external", weight: null })).toBe("10 reps");
    expect(setLoadLabel({ mode: "reps", weightType: "assisted", weight: 15 })).toBe("PDC-15kg");
  });
});
