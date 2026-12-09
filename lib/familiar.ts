/**
 * Turns a Farcaster ID into a familiar. Everything here is pure and deterministic:
 * the same FID always gives the same species, type, tier and stats.
 * Only the name, quirk and weakness come from the AI (see app/api/ai/route.ts).
 */

export const SPECIES = [
  { name: "Moth", emoji: "🦋", cls: "Mystic" },
  { name: "Toad", emoji: "🐸", cls: "Chaos" },
  { name: "Owl", emoji: "🦉", cls: "Mystic" },
  { name: "Slime", emoji: "🫧", cls: "Chaos" },
  { name: "Crab", emoji: "🦀", cls: "Brute" },
  { name: "Fox", emoji: "🦊", cls: "Swift" },
  { name: "Snail", emoji: "🐌", cls: "Brute" },
  { name: "Raven", emoji: "🐦‍⬛", cls: "Swift" },
  { name: "Axolotl", emoji: "🦎", cls: "Chaos" },
  { name: "Golem", emoji: "🗿", cls: "Brute" },
  { name: "Wisp", emoji: "🌫️", cls: "Mystic" },
  { name: "Dragonet", emoji: "🐉", cls: "Swift" },
] as const;

export type ClassName = (typeof SPECIES)[number]["cls"];

export const CLASSES: Record<ClassName, { emoji: string; bonus: string }> = {
  Brute: { emoji: "🛡", bonus: "+10 Guard" },
  Swift: { emoji: "🗡", bonus: "+10 Power" },
  Mystic: { emoji: "🔮", bonus: "+10 Luck" },
  Chaos: { emoji: "🌀", bonus: "+5 to every stat" },
};

/** Index order is the FID % 6 rule. Matchups follow BEATS, not this order. */
export const ELEMENTS = [
  { name: "Storm", emoji: "⚡", color: "#4da3ff" },
  { name: "Ember", emoji: "🔥", color: "#ff7a2f" },
  { name: "Frost", emoji: "❄️", color: "#c9ecff" },
  { name: "Moss", emoji: "🌿", color: "#5fd16f" },
  { name: "Void", emoji: "🕳️", color: "#9b6bff" },
  { name: "Neon", emoji: "💡", color: "#ff4fd8" },
] as const;

export type ElementName = (typeof ELEMENTS)[number]["name"];

/** The type wheel: Storm > Ember > Moss > Void > Neon > Frost > Storm. */
export const BEATS: Record<ElementName, ElementName> = {
  Storm: "Ember",
  Ember: "Moss",
  Moss: "Void",
  Void: "Neon",
  Neon: "Frost",
  Frost: "Storm",
};

export function beatenBy(element: ElementName): ElementName {
  return (Object.keys(BEATS) as ElementName[]).find((e) => BEATS[e] === element)!;
}

export const TIERS = [
  { name: "Mythic", below: 1_000, color: "#ff5fd2" },
  { name: "Legendary", below: 10_000, color: "#f2c14e" },
  { name: "Epic", below: 100_000, color: "#a77bff" },
  { name: "Rare", below: 300_000, color: "#4da3ff" },
  { name: "Uncommon", below: 700_000, color: "#5fd16f" },
  { name: "Common", below: Infinity, color: "#9a9ab0" },
] as const;

export type TierName = (typeof TIERS)[number]["name"];

export const MAX_FID = 99_999_999;
const STAT_CAP = 99;
const TYPE_ADVANTAGE = 25;

export type Stats = { power: number; guard: number; luck: number };

export type Familiar = {
  fid: number;
  species: (typeof SPECIES)[number];
  element: (typeof ELEMENTS)[number];
  cls: ClassName;
  tier: (typeof TIERS)[number];
  shiny: boolean;
  stats: Stats;
  strongVs: ElementName;
  weakVs: ElementName;
};

/** The part the AI writes. */
export type Persona = { name: string; quirk: string; weakness: string };

const clamp = (n: number) => Math.max(1, Math.min(STAT_CAP, Math.round(n)));

export function isValidFid(fid: number): boolean {
  return Number.isInteger(fid) && fid >= 1 && fid <= MAX_FID;
}

export function summon(fid: number): Familiar {
  const digits = String(fid).split("").map(Number);
  const digitSum = digits.reduce((a, b) => a + b, 0);
  const text = String(fid);
  const palindrome = text.length >= 2 && text === [...text].reverse().join("");
  const repdigit = text.length >= 2 && new Set(digits).size === 1;

  const species = SPECIES[digitSum % SPECIES.length];
  const element = ELEMENTS[fid % ELEMENTS.length];
  const tier = TIERS.find((t) => fid < t.below)!;

  let pairs = 0;
  for (let i = 1; i < digits.length; i++) if (digits[i] === digits[i - 1]) pairs++;
  const sevens = digits.filter((d) => d === 7).length;

  const base: Stats = {
    power: 99 - 12 * Math.log10(fid),
    guard: (digitSum / (9 * digits.length)) * 99,
    luck:
      10 +
      (fid % 23) +
      20 * sevens +
      15 * pairs +
      (palindrome ? 30 : 0) +
      (fid >= 100 && fid % 100 === 0 ? 25 : 0),
  };
  const bonus: Record<ClassName, Stats> = {
    Brute: { power: 0, guard: 10, luck: 0 },
    Swift: { power: 10, guard: 0, luck: 0 },
    Mystic: { power: 0, guard: 0, luck: 10 },
    Chaos: { power: 5, guard: 5, luck: 5 },
  };
  const b = bonus[species.cls];

  return {
    fid,
    species,
    element,
    cls: species.cls,
    tier,
    shiny: palindrome || repdigit,
    stats: {
      power: clamp(clamp(base.power) + b.power),
      guard: clamp(clamp(base.guard) + b.guard),
      luck: clamp(clamp(base.luck) + b.luck),
    },
    strongVs: BEATS[element.name],
    weakVs: beatenBy(element.name),
  };
}

export function title(f: Familiar): string {
  return `${f.shiny ? "Shiny " : ""}${f.tier.name} ${f.element.name} ${f.species.name}`;
}

/** Shown while the AI is busy or when it is unavailable. */
export function fallbackPersona(f: Familiar): Persona {
  const quirks: Record<ClassName, string> = {
    Brute: "Sits on things until they become its things.",
    Swift: "Already left before you finished reading this.",
    Mystic: "Knows your next cast. Is not impressed.",
    Chaos: "Nobody knows what it wants, including itself.",
  };
  const head = ["Grum", "Zib", "Mor", "Flim", "Quo", "Bram", "Skit", "Vel", "Nub", "Ozz", "Pip", "Thra"];
  const tail = ["wick", "bo", "ble", "snout", "gloom", "fizz", "pock", "ter", "dle", "mire", "zap", "nook"];
  return {
    name: head[f.fid % head.length] + tail[Math.floor(f.fid / head.length) % tail.length],
    quirk: quirks[f.cls],
    weakness: `anything ${f.weakVs}`,
  };
}

export type DuelResult = {
  a: { familiar: Familiar; score: number; advantage: boolean };
  b: { familiar: Familiar; score: number; advantage: boolean };
  winner: "a" | "b" | "draw";
};

/** Score = Power + Guard + Luck, +25 for the type that wins the matchup. Ties go to higher Luck. */
export function duel(a: Familiar, b: Familiar): DuelResult {
  const total = (f: Familiar) => f.stats.power + f.stats.guard + f.stats.luck;
  const aAdv = BEATS[a.element.name] === b.element.name;
  const bAdv = BEATS[b.element.name] === a.element.name;
  const sa = total(a) + (aAdv ? TYPE_ADVANTAGE : 0);
  const sb = total(b) + (bAdv ? TYPE_ADVANTAGE : 0);
  let winner: DuelResult["winner"] = sa > sb ? "a" : sb > sa ? "b" : "draw";
  if (winner === "draw" && a.stats.luck !== b.stats.luck) winner = a.stats.luck > b.stats.luck ? "a" : "b";
  return {
    a: { familiar: a, score: sa, advantage: aAdv },
    b: { familiar: b, score: sb, advantage: bAdv },
    winner,
  };
}

/** Accepts only a well-formed persona with trimmed, length-capped strings. */
export function sanitizePersona(v: unknown): Persona | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const clean = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const persona = { name: clean(o.name, 32), quirk: clean(o.quirk, 140), weakness: clean(o.weakness, 40) };
  return persona.name && persona.quirk && persona.weakness ? persona : null;
}
