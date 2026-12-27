// scripts/seo-compare-pages.js — "[Competitor] alternative" pages (read by scripts/build-seo.js).
//
// Every fact about a competitor comes from its own public pricing page, read on CHECKED below, and the pages say so. Re-check before
// changing a number, and move CHECKED when you do. Their strengths are stated as plainly as ours: these pages must survive the competitor
// reading them. Nothing here claims a commercial licence for KUKU Labs audio beyond what our Terms say (you own what you create, subject to
// the voice makers' licences). Cloud voice cloning is not promised here.
const CHECKED = "14 November 2026";
module.exports = [
  {
    slug: "elevenlabs-alternative",
    title: "ElevenLabs Alternative: Flat-Price AI Voices | KUKU Labs",
    description: "Looking for an ElevenLabs alternative? KUKU Labs is {{PRICE_M}} a month with unlimited private voices and 100,000 premium characters. Prices compared.",
    kicker: "ElevenLabs alternative",
    blurb: "Prices compared, and when ElevenLabs is the better choice.",
    h1: "An ElevenLabs alternative with a flat price.",
    lead: "ElevenLabs is a strong, feature-rich voice platform, billed in credits. If you mainly make voiceovers and want to stop counting credits, here is how KUKU Labs compares, with the prices from both pricing pages.",
    answer: "KUKU Labs costs {{PRICE_M}} a month for unlimited private text to speech plus {{CLOUD_BASIC}} premium cloud characters, or {{PRICE_PRO_M}} for {{CLOUD_PRO}}. ElevenLabs’ Creator plan is $22 a month for 121,000 credits (1 credit is 1 character on its multilingual models). ElevenLabs offers more products and languages; KUKU Labs costs less per character.",
    cta: { label: "Try it — no sign-up", href: "/#/studio" },
    cta2: { label: "See pricing", href: "/pricing" },
    table: {
      title: "KUKU Labs and ElevenLabs, side by side",
      caption: `Prices in US dollars, billed monthly, as published on each pricing page on ${CHECKED}.`,
      head: ["", "KUKU Labs", "ElevenLabs"],
      rows: [
        ["Free plan", "{{FREE_CHARS}} private characters a week; try with no account", "10,000 credits a month"],
        ["Entry paid plan", "Basic, {{PRICE_M}} a month", "Starter, $6 a month (first month $1) for 30,000 credits"],
        ["Mid plan", "Basic: unlimited private voices + {{CLOUD_BASIC}} premium characters a month", "Creator, $22 a month (first month $11) for 121,000 credits"],
        ["Higher plan", "Pro, {{PRICE_PRO_M}} a month: {{CLOUD_PRO}} premium characters a month", "Pro, $99 a month for 600,000 credits"],
        ["How usage is counted", "Private voices: no limit on a plan. Premium voices: characters a month", "Credits a month; 1 credit = 1 character on its multilingual models"],
        ["Voices and languages", "{{VOICES}} private voices; {{CTOTAL}} premium voices, 48 languages", "74 languages (per its pricing page)"],
        ["Voice cloning", "Private voice cloning on your device, all plans", "Instant cloning from Starter; professional cloning from Creator"],
        ["Where speech is made", "Private voices: on your device. Premium voices: in the cloud", "In the cloud"],
        ["Voice enhancer (noise removal)", "Free and unlimited", "Voice Isolator: 1,000 credits a minute"],
        ["Yearly billing", "Basic {{PRICE_Y}} a year; Pro {{PRICE_PRO_Y}} a year", "Monthly price × 10 (two months free)"],
      ],
      note: `Sources: [ElevenLabs pricing](https://elevenlabs.io/pricing) and [KUKU Labs pricing](/pricing), read on ${CHECKED}. Prices change; check the pricing pages before you buy.`,
    },
    steps: [
      { t: "Try it with no account", d: "Open the Studio and make a voiceover in seconds. Nothing to install." },
      { t: "Pick your voices", d: "Hear the samples of {{VOICES}} private and {{CTOTAL}} premium voices, and add the ones you like to your studio." },
      { t: "Move your scripts", d: "Paste the scripts you used before. Up to {{MAX_CHARS}} characters in one generation." },
    ],
    features: [],
    sections: [
      { h: "What does the same amount of speech cost?", p: [
        "One minute of speech is roughly 900 to 1,000 characters (ElevenLabs’ own table puts 10,000 credits at about 10 minutes). Using each pricing page:",
      ], ul: [
        "About 100 minutes a month (100,000 characters): KUKU Labs Basic, {{PRICE_M}}, with unlimited private voices on top. On ElevenLabs, Creator, $22, covers it with 121,000 credits.",
        "About 600 minutes a month (600,000 characters): KUKU Labs Pro, {{PRICE_PRO_M}}. ElevenLabs Pro, $99.",
        "About 2,000 minutes a month (2,000,000 characters): KUKU Labs Pro, {{PRICE_PRO_M}}. On ElevenLabs, Scale ($299, 1.8 million credits) is just under it, and Business ($990, 6 million credits) is the next plan up.",
      ] },
      { h: "When ElevenLabs is the better choice", ul: [
        "You need more than voiceovers: ElevenLabs also offers dubbing, sound effects, music, speech to text and conversational voice agents.",
        "You build an app: ElevenLabs has a public API. KUKU Labs is a studio in the browser and doesn’t offer an API.",
        "You need a language our premium voices don’t speak: ElevenLabs lists 74 languages; ours speak 48.",
        "You need professional voice cloning or team seats, which ElevenLabs includes on its Creator and Scale plans.",
      ] },
      { h: "When KUKU Labs is the better choice", ul: [
        "You make a lot of voiceovers and want one flat price instead of watching credits.",
        "You want privacy: the private voices run on your own device, so the script never leaves it.",
        "You want a free voice enhancer for your own recordings, with no limit.",
        "You want to try before you sign up: make a voiceover with no account.",
      ] },
      { h: "Is KUKU Labs as good as ElevenLabs?", p: [
        "It depends on the voice and the script, so listen for yourself: every voice has a free sample in the [voice library](/voices), and the [premium voices](/premium-ai-voices) are made in the cloud for the most natural sound. ElevenLabs’ newest models are known for expressive delivery; if that range matters most to you, try both with the same script before you decide.",
      ] },
    ],
    note: { t: "Fair comparison.", d: `ElevenLabs is a trademark of its owner. We are not affiliated with ElevenLabs. Their prices are as published on their pricing page on ${CHECKED}; check it for today’s prices.` },
    faq: [
      { q: "What is the best ElevenLabs alternative for voiceovers?", a: "If you mainly make voiceovers and want a flat price, KUKU Labs costs {{PRICE_M}} a month for unlimited private voices plus {{CLOUD_BASIC}} premium characters. If you need dubbing, sound effects, an API or voice agents, ElevenLabs remains the more complete platform." },
      { q: "Is KUKU Labs cheaper than ElevenLabs?", a: "Per character, yes, on the published prices: {{CLOUD_PRO}} premium characters cost {{PRICE_PRO_M}} a month on KUKU Labs Pro, while ElevenLabs Pro is $99 a month for 600,000 credits." },
      { q: "Does KUKU Labs have an API?", a: "No. KUKU Labs is a studio that runs in your browser. If you need an API, ElevenLabs offers one." },
      { q: "Can I try KUKU Labs for free?", a: "Yes. Make up to {{GUEST_TRIES}} voiceovers a day with no account, or create a free account for {{FREE_CHARS}} characters a week." },
    ],
    related: ["murf-alternative", "premium-ai-voices", "pricing"],
    updated: "2026-11-14",
    priority: "0.8",
  },
  {
    slug: "murf-alternative",
    title: "Murf AI Alternative: Unlimited AI Voiceovers | KUKU Labs",
    description: "A Murf AI alternative at {{PRICE_Y}} a year, with unlimited private voices and 100,000 premium characters a month. Prices compared side by side.",
    kicker: "Murf AI alternative",
    blurb: "Prices compared, and when Murf is the better choice.",
    h1: "A Murf AI alternative for unlimited voiceovers.",
    lead: "Murf is a polished voiceover studio with a video editor and many integrations, and its plans give a number of hours of voice generation a year. If you want more voiceovers for less, here is how KUKU Labs compares, with the prices from both pricing pages.",
    answer: "KUKU Labs costs {{PRICE_Y}} a year (or {{PRICE_M}} a month) for unlimited private text to speech plus {{CLOUD_BASIC}} premium cloud characters a month. Murf’s Creator plan is $228 a year ($19 a month, billed yearly) for 24 hours of voice generation a year. Murf has more studio features; KUKU Labs costs less.",
    cta: { label: "Try it — no sign-up", href: "/#/studio" },
    cta2: { label: "See pricing", href: "/pricing" },
    table: {
      title: "KUKU Labs and Murf, side by side",
      caption: `Prices in US dollars, billed yearly, as published on each pricing page on ${CHECKED}.`,
      head: ["", "KUKU Labs", "Murf (Studio plans)"],
      rows: [
        ["Free plan", "{{FREE_CHARS}} private characters a week; try with no account", "10 minutes of voice generation; no commercial rights"],
        ["Entry paid plan", "Basic, {{PRICE_Y}} a year ({{PRICE_M}} a month billed monthly)", "Creator, $228 a year ($19 a month billed yearly)"],
        ["What the entry plan includes", "Unlimited private voices + {{CLOUD_BASIC}} premium characters a month (about 100 minutes)", "24 hours of voice generation a year"],
        ["Higher plan", "Pro, {{PRICE_PRO_Y}} a year: {{CLOUD_PRO}} premium characters a month", "Business, $792 a year ($66 a month billed yearly): 96 hours a year"],
        ["Voices and languages", "{{VOICES}} private voices; {{CTOTAL}} premium voices, 48 languages", "200+ voices, 30+ languages and accents"],
        ["Voice cloning", "Private voice cloning on your device, all plans", "Professional voice cloning listed for Enterprise"],
        ["Editor seats", "One account", "1 editor on Creator and Business"],
        ["Voice enhancer (noise removal)", "Free and unlimited", "Not listed on the pricing page"],
        ["Monthly billing", "Basic {{PRICE_M}}, Pro {{PRICE_PRO_M}}", "Available; Murf says yearly billing saves 33%"],
      ],
      note: `Sources: [Murf pricing](https://murf.ai/pricing) (Studio tab) and [KUKU Labs pricing](/pricing), read on ${CHECKED}. Prices change; check the pricing pages before you buy.`,
    },
    steps: [
      { t: "Try it with no account", d: "Open the Studio and make a voiceover in seconds. Nothing to install." },
      { t: "Pick your voices", d: "Hear the samples of {{VOICES}} private and {{CTOTAL}} premium voices, and add the ones you like to your studio." },
      { t: "Move your scripts", d: "Paste the scripts you used before. Up to {{MAX_CHARS}} characters in one generation." },
    ],
    features: [],
    sections: [
      { h: "What does the same amount of speech cost?", p: [
        "Murf’s Creator plan gives 24 hours of voice generation a year, about 2 hours a month on average, for $228 a year. KUKU Labs Basic, {{PRICE_Y}} a year, gives {{CLOUD_BASIC}} premium characters a month (about 100 minutes) and makes the private voices unlimited on top. For about 35 hours of premium voice a month, KUKU Labs Pro is {{PRICE_PRO_Y}} a year; Murf Business is $792 a year for 96 hours a year.",
      ] },
      { h: "When Murf is the better choice", ul: [
        "You edit voiceovers against video and slides: Murf has a video editor and integrations with Canva, PowerPoint and Google Slides.",
        "You need business licence terms, team sharing, SSO or a pronunciation library across a team, which Murf lists on its Business and Enterprise plans.",
        "You want royalty-free stock media built into the same tool.",
      ] },
      { h: "When KUKU Labs is the better choice", ul: [
        "You want more voiceover for less: unlimited private voices, plus premium voices, from {{PRICE_Y}} a year.",
        "You need languages like Urdu: KUKU Labs has native Urdu, Hindi and Arabic premium voices, and every premium voice reads 48 languages.",
        "You want privacy: the private voices run on your own device, so the script never leaves it.",
        "You want a free voice enhancer for your own recordings, and to try with no account.",
      ] },
      { h: "Is KUKU Labs as good as Murf?", p: [
        "Listen for yourself: every voice has a free sample in the [voice library](/voices) and on the [premium voices](/premium-ai-voices) page. Murf is a complete production studio; KUKU Labs focuses on making the voice itself, quickly and for less, with a [voice editor](/voice-editor) to arrange and export it.",
      ] },
    ],
    note: { t: "Fair comparison.", d: `Murf is a trademark of its owner. We are not affiliated with Murf. Their prices are as published on their pricing page (Studio plans) on ${CHECKED}; check it for today’s prices.` },
    faq: [
      { q: "What is the best Murf AI alternative?", a: "If you mainly need voiceovers and want them for less, KUKU Labs costs {{PRICE_Y}} a year for unlimited private voices plus {{CLOUD_BASIC}} premium characters a month. If you edit voiceovers against video with Canva or PowerPoint, Murf’s studio does more." },
      { q: "Is KUKU Labs cheaper than Murf?", a: "On the published yearly prices, yes: Basic is {{PRICE_Y}} a year, and Murf Creator is $228 a year for 24 hours of voice generation a year." },
      { q: "Does KUKU Labs have Urdu voices?", a: "Yes. There are native Urdu, Hindi and Arabic premium voices, and every premium voice can read 48 languages. See the Urdu text to speech page." },
      { q: "Can I try KUKU Labs for free?", a: "Yes. Make up to {{GUEST_TRIES}} voiceovers a day with no account, or create a free account for {{FREE_CHARS}} characters a week." },
    ],
    related: ["elevenlabs-alternative", "urdu-text-to-speech", "pricing"],
    updated: "2026-11-14",
    priority: "0.8",
  },
];
module.exports.CHECKED = CHECKED; // (the home page repeats one of these prices, with the same date)
