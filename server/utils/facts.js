// server/utils/facts.js — ONE source of truth for every number a visitor is told.
//
// The limits and prices themselves live in config.js (where the server enforces them). This file turns them into the words and
// tokens that the public pages (scripts/seo-content.js, scripts/build-seo.js), the Terms (server/legal/content.js), llms.txt and
// ai-catalog.json all use, so no page can state a different number from the one the server applies.
// tests/facts.test.js reads every surface and fails if any of them disagrees.
const { PLANS, FREE_WEEKLY_CHARS, ENHANCE_MAX_SECONDS, DEVICE_MAX_CHARS, GUEST, CLOUD } = require("./config");

const n = (x) => Number(x).toLocaleString("en-US");
const usd = (cents) => "$" + (cents / 100).toFixed(2).replace(/\.00$/, "");

const monthlyCents = PLANS.monthly.amountCents;
const yearlyCents = PLANS.yearly.amountCents;

const FACTS = {
  freeWeeklyChars: FREE_WEEKLY_CHARS, // a free account, in all, Monday to Monday (UTC)
  maxCharsPerGeneration: DEVICE_MAX_CHARS, // one generation, with a plan
  enhanceMaxMinutes: Math.round(ENHANCE_MAX_SECONDS / 60), // one recording in the Voice Enhancer (free and unlimited for everyone)
  monthlyCents,
  yearlyCents,
  yearlySavingCents: monthlyCents * 12 - yearlyCents,
  proMonthlyCents: PLANS.pro_monthly.amountCents,
  proYearlyCents: PLANS.pro_yearly.amountCents,
  cloudBasic: CLOUD.limits.basic,
  cloudPro: CLOUD.limits.pro,
  guestMaxChars: GUEST.maxChars, // one voiceover without an account
  guestDailyGenerations: GUEST.dailyGenerations, // a day, without an account
  guestEnhanceMinutes: Math.round(GUEST.enhanceMaxSeconds / 60), // one recording in the Voice Enhancer, without an account
};

/** The tokens the page copy may use: {{FREE_CHARS}} {{MAX_CHARS}} {{ENH_MIN}} {{PRICE_M}} {{PRICE_Y}} {{SAVE_Y}} {{PRICE_Y_PER_M}} {{GUEST_CHARS}} {{GUEST_TRIES}}. */
const TOKENS = {
  FREE_CHARS: n(FACTS.freeWeeklyChars),
  MAX_CHARS: n(FACTS.maxCharsPerGeneration),
  ENH_MIN: String(FACTS.enhanceMaxMinutes),
  PRICE_M: usd(monthlyCents),
  PRICE_Y: usd(yearlyCents),
  SAVE_Y: usd(FACTS.yearlySavingCents),
  PRICE_Y_PER_M: usd(Math.round(yearlyCents / 12)),
  PRICE_PRO_M: usd(PLANS.pro_monthly.amountCents),
  PRICE_PRO_Y: usd(PLANS.pro_yearly.amountCents),
  SAVE_PRO_Y: usd(PLANS.pro_monthly.amountCents * 12 - PLANS.pro_yearly.amountCents),
  CLOUD_BASIC: n(CLOUD.limits.basic),
  CLOUD_PRO: n(CLOUD.limits.pro),
  CLOUD_CLONES_BASIC: String(CLOUD.clones.basic),
  CLOUD_CLONES_PRO: String(CLOUD.clones.pro),
  CLOUD_TRIAL: n(CLOUD.trial),
  GUEST_CHARS: n(GUEST.maxChars),
  GUEST_TRIES: String(GUEST.dailyGenerations),
  PRIVATE_LANGS: "English (US and UK), French, German, Spanish, Portuguese, Italian and Korean", // the private voice library
  CLONE_LANGS: "English, French, German, Spanish, Portuguese, Italian and Korean", // private cloning (NEUTTS_LANGS in public/assets/js/neutts.js; a test compares them)
  GUEST_ENH: String(Math.round(GUEST.enhanceMaxSeconds / 60)),
};

const fill = (text) => String(text).replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(TOKENS, k) ? TOKENS[k] : m));
/** Fills the tokens in every string of a nested value (other tokens, such as {{VOICES}}, are left for the build script). */
const fillDeep = (x) => (typeof x === "string" ? fill(x) : Array.isArray(x) ? x.map(fillDeep) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, fillDeep(v)])) : x);

// Sentences that several surfaces repeat word for word.
const SENTENCES = {
  free: `${TOKENS.FREE_CHARS} free characters every week, in as many generations as you like.`,
  enhancer: `The Voice Enhancer is free and unlimited. Recordings can be up to ${TOKENS.GUEST_ENH} minutes long without an account, and up to ${TOKENS.ENH_MIN} minutes with a free one.`,
  enhancerLimits: `Free and unlimited; recordings up to ${TOKENS.GUEST_ENH} minutes without an account, ${TOKENS.ENH_MIN} minutes with a free one.`,
  ttsLimits: `One generation up to ${TOKENS.MAX_CHARS} characters on the Basic plan (unlimited generations); a free account gets ${TOKENS.FREE_CHARS} characters a week, in as many generations as it likes.`,
  guest: `No account is needed to try it: ${n(GUEST.dailyGenerations)} voiceovers a day, up to ${n(GUEST.maxChars)} characters each.`,
  cloud: `Premium cloud voices (more than a thousand voices, 48 languages) come with a plan: Basic includes ${n(CLOUD.limits.basic)} cloud characters a month and Pro (${usd(PLANS.pro_monthly.amountCents)} a month) includes ${n(CLOUD.limits.pro)}, for cloud text to speech and cloud voice cloning together. A free account can try the premium voices once, with ${n(CLOUD.trial)} characters. Cloud voices send the text to our cloud speech provider; the private voices run on the device and stay unlimited.`,
  // the one privacy sentence: private voices stay on the device, premium voices go to the cloud provider (the audits found this said six ways)
  privacy: "Private voices run in your browser, so your text isn’t uploaded; premium cloud voices send the text to our cloud speech provider to make the audio.",
  downloads: "Downloads are MP3 or WAV, on every plan.",
  price: `free up to ${TOKENS.FREE_CHARS} characters a week (as many generations as you like), then the Basic plan at ${TOKENS.PRICE_M} a month or ${TOKENS.PRICE_Y} a year`,
};

module.exports = { FACTS, TOKENS, SENTENCES, fill, fillDeep, n, usd };
