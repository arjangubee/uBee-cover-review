// Regenerate's prompt fill (1.40.0 part 74, Arjang Nov 29 3:29 PM): she writes what she wants in plain words, and her
// prompt template fills in the blanks. The template is the space's own image recipe, with each blank written as a
// [SLOT] in capitals. Her Muse saves it (POST /api/settings/regen-template), with a bank of choices for each blank.
//
// Who fills it: a space with a model maps regen-fill to its model call with regenFillPrompt, and answers source "model"
// when regenPromptProblems finds nothing wrong. With no model, or when the model fails or is slow, this file fills it
// (templateFill): her words go into the blanks they match by word, the bank fills the rest, and Higgsfield's own prompt
// enhance is turned on for that run.

export const SLOT = /\[([A-Z][A-Z _-]*)\]/g;
export const PROMPT_MAX = 1500;

export const DEFAULT_TEMPLATE = "Candid iPhone 17 Pro photo, [SHOT]. [SUBJECT], [ACTION], [EXPRESSION]. [OUTFIT]. [SETTING]. [LIGHTING]. Natural skin texture. No text.";
export const DEFAULT_BANK = {
  SHOT: ["medium shot", "full-length shot", "close-up", "wide shot, the subject small in the frame", "low angle shot", "high angle shot looking down", "side view"],
  SUBJECT: ["A person"],
  ACTION: ["walking forward mid-stride", "turning toward the light", "laughing mid-step", "brushing hair back from the face"],
  EXPRESSION: ["a soft closed-lip smile", "relaxed face", "bright smile with crinkled eyes", "eyes closed"],
  OUTFIT: ["Everyday clothes"],
  SETTING: ["A sunny street", "A quiet park", "A bright kitchen", "The edge of the sea"],
  LIGHTING: ["Golden hour sun", "Soft window light", "Sun rays through haze", "Overcast daylight", "Blue hour after sunset"],
};

/** The blanks a template has, in order, each once. */
export function slotsOf(template) {
  return [...new Set([...String(template || "").matchAll(SLOT)].map((m) => m[1].trim()))];
}

/** A template she can save: at least one blank, and short enough to fill. Answers the problem, or null. */
export function templateProblem(template) {
  const t = String(template ?? "").trim();
  if (!t) return "Write the template.";
  if (t.length > 3000) return "The template is too long. Keep it under 3000 characters.";
  if (!slotsOf(t).length) return "The template needs at least one blank, written like [ACTION].";
  return null;
}

/** A bank she can save: { SLOT: [choices] }, up to 40 choices of up to 200 characters each. */
export function cleanBank(bank) {
  const out = {};
  if (!bank || typeof bank !== "object") return out;
  for (const [k, v] of Object.entries(bank).slice(0, 40)) {
    const key = String(k).trim().toUpperCase();
    if (!/^[A-Z][A-Z _-]*$/.test(key) || !Array.isArray(v)) continue;
    const list = v.map((x) => String(x ?? "").trim().slice(0, 200)).filter(Boolean).slice(0, 40);
    if (list.length) out[key] = list;
  }
  return out;
}

// Which blank a piece of her request belongs in, by its words. Place words are strong; a bare "at the", "in a" is weak,
// so "at sunset" lands in the light and "in a red dress" in the outfit.
const CUES = {
  SHOT: /\b(close[- ]?ups?|closeups?|selfies?|wide( shot| angle)?|full[- ](body|length)|medium shot|portrait|low[- ]angle|high[- ]angle|bird'?s[- ]eye|overhead|top[- ]down|from (behind|above|below)|rear view|side (view|profile)|profile|pov|point[- ]of[- ]view|detail shot|dutch( tilt)?|tilted)\b/,
  LIGHTING: /\b(sunset|sunrise|golden hour|blue hour|night(time)?|neon|candle(s|lit|light)?|window light|morning|noon|midday|afternoon|evening|overcast|cloudy|moon(light|lit)?|dusk|dawn|sun ?rays?|sunlight|sunny|flash|backlit|lens flare|light rays|shade|dim light|dark)\b/,
  EXPRESSION: /\b(smil(e|es|ing)|laugh(s|ing)?|grin(s|ning)?|smirk(s|ing)?|wink(s|ing)?|pout(s|ing)?|serious|deadpan|eyes closed|crying|tears?|relaxed face|mouth open|tongue out|sultry|surprised|gasp(s|ing)?)\b/,
  OUTFIT: /\b(wearing|dressed|outfit|dress|gown|bikini|swimsuit|one[- ]piece|jeans|denim|hoodie|sweater|sweatshirt|knit|coat|jacket|overalls|bodysuit|leggings|sweatpants|pajamas|skirt|shorts|top|shirt|tee|t-shirt|tank top|wetsuit|robe|towel|boots|heels|sneakers|hat|scarf|uniform|costume|wings)\b/,
  SETTING: /\b(beach|kitchen|bedroom|bathroom|forest|woods|park|street|rooftop|pool|lake|ocean|sea|river|car|cafe|coffee shop|gym|city|desert|garden|field|meadow|bathtub|shower|bed|couch|sofa|studio|mountains?|snow(y)?|rain(y)?|storm|fog(gy)?|mist|waterfall|market|library|mall|office|balcony|porch|backyard|yard|home|house|apartment|window|hotel|airport|train|bus|boat|dock|pier)\b/,
};
const WEAK_PLACE = /^(at|in|on|inside|outside|by|near|under|beside|next to)\b/;
const ORDER = ["SHOT", "LIGHTING", "EXPRESSION", "OUTFIT", "SETTING"];

/** The blank one piece belongs in: the strongest match, ties going to the earlier in ORDER, and ACTION when nothing matches. */
export function slotFor(piece, slots) {
  const p = piece.toLowerCase();
  let best = null, score = 0;
  for (const s of ORDER) {
    if (!slots.includes(s)) continue;
    const n = CUES[s].test(p) ? 2 : s === "SETTING" && WEAK_PLACE.test(p) ? 1 : 0;
    if (n > score) { best = s; score = n; }
  }
  return best || (slots.includes("ACTION") ? "ACTION" : slots[0]);
}

// What she'd say before the thing itself: "make me some photos of me", "I want pics of her".
const FILLER = /^(please\s+)?((make|generate|create|give me|show( me)?|i want|i'd like|can you make|can i get)\s+)?((some|a few|a couple of|\d+|eight)\s+)?((new\s+)?(photos?|pics?|pictures?|images?|shots?)\s+(of\s+)?)?((me|her|she'?s|she is|i'?m|i am)\b\s*)?/i;

/** Her request in pieces: split at commas, "and", "while", sentence ends, and before a place, "wearing", "holding" or another
 * -ing verb ("in a red dress laughing" is the outfit and the face). */
export function piecesOf(ask) {
  const text = String(ask || "").replace(/\s+/g, " ").trim();
  return text
    .split(/\s*(?:[,;.!?]+|\band\b|\bwhile\b|\bthen\b)\s*|\s+(?=(?:at|in|on|inside|outside|by|near|under|beside|wearing|holding)\b)|\s+(?<!\b(?:a|an|the|her|my|his|their|is|are|was|be|been|keep|keeps|start|starts|stop|stops|go|goes)\s*)(?=(?!(?:morning|evening|ceiling|building|clothing|wedding|string|spring|something|nothing|everything|sibling)\b)[a-z]{3,}ing\b)/i)
    .map((x) => (x || "").replace(FILLER, "").replace(/^(a photo|a picture|a pic)\s+(of\s+)?/i, "").trim())
    .filter((x) => x.length > 1);
}

const lowerFirst = (s) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** The template filled offline: her pieces in the blanks they match, the bank's choices in the rest. */
export function templateFill(ask, { template = DEFAULT_TEMPLATE, bank = DEFAULT_BANK, seed = Date.now() } = {}) {
  const slots = slotsOf(template);
  const hers = {};
  for (const piece of piecesOf(ask)) {
    const s = slotFor(piece, slots);
    (hers[s] = hers[s] || []).push(lowerFirst(piece));
  }
  const pick = (list, k) => list[Math.abs(Math.floor(Number(seed) || 0) + k * 7) % list.length];
  const filled = {};
  slots.forEach((s, k) => {
    filled[s] = hers[s]?.length ? hers[s].join(", ") : bank[s]?.length ? lowerFirst(pick(bank[s], k)) : "";
  });
  let out = String(template).replace(SLOT, (_m, name) => filled[name.trim()] ?? "");
  out = out
    .replace(/\s+([,.])/g, "$1") // a blank left empty leaves its comma or period behind
    .replace(/,(\s*,)+/g, ",")
    .replace(/,\s*\./g, ".")
    .replace(/(^|\.)\s*,\s*/g, "$1 ")
    .replace(/\.(\s*\.)+/g, ".")
    .replace(/\s{2,}/g, " ")
    .trim()
    .replace(/(^|[.!?]\s+)([a-z])/g, (_m, a, b) => a + b.toUpperCase());
  return { prompt: out.slice(0, PROMPT_MAX), slots: filled, theirs: Object.keys(hers) };
}

/** What a model is asked: fill her template's blanks from her request. */
export function regenFillPrompt(ask, { template = DEFAULT_TEMPLATE, bank = DEFAULT_BANK, description = "" } = {}) {
  const slots = slotsOf(template);
  const lines = slots.filter((s) => bank[s]?.length).map((s) => `${s}: ${bank[s].join("; ")}`);
  return [
    "Fill in the blanks of this image prompt template for 8 new photos.",
    `Her request, in her own words: "${String(ask || "").trim()}"`,
    description ? `The photo she's replacing shows: ${description}` : "",
    `The template: ${template}`,
    "Each [SLOT] in capitals is a blank. Put each part of her request into the blank it belongs in, in short words the camera can see. Fill every blank her request doesn't cover with something that fits it.",
    lines.length ? `Choices for the blanks, to use where they fit:\n${lines.join("\n")}` : "",
    `Keep every other word of the template exactly as it is. Answer with the filled prompt only, under ${PROMPT_MAX} characters, with no [ ] left.`,
  ].filter(Boolean).join("\n\n");
}

const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();

/** What's wrong with a model's filled prompt, if anything: a blank left, too long or short, or the template's own words lost. */
export function regenPromptProblems(prompt, template = DEFAULT_TEMPLATE) {
  const p = String(prompt || "").trim();
  const problems = [];
  if (p.length < 10) problems.push("too short");
  if (p.length > PROMPT_MAX) problems.push(`over ${PROMPT_MAX} characters`);
  if (/\[[A-Z][A-Z _-]*\]/.test(p)) problems.push("a blank is left");
  const fixed = String(template).split(SLOT).filter((_x, i) => i % 2 === 0)
    .map((x) => x.replace(/^[\s,.;:]+|[\s,.;:]+$/g, "")).filter((x) => x.split(/\s+/).length >= 2);
  if (fixed.some((x) => !norm(p).includes(norm(x)))) problems.push("the template's own words changed");
  return problems;
}
