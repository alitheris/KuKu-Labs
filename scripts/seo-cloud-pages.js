// scripts/seo-cloud-pages.js — the public pages about the premium cloud voices (read by scripts/build-seo.js, with scripts/seo-content.js).
//
// The voice lists come from scripts/data/cloud-voices.json (a snapshot of the real catalog). Tokens filled by the build:
//   {{CN}} voices on this page · {{CN_F}} / {{CN_M}} female / male · {{CTOTAL}} voices in the whole cloud library
//   {{CLANGS}} languages with native voices · plus the price and limit tokens of server/utils/facts.js.
// Everything here must stay true: these are paid cloud voices (Basic or Pro), the samples are free, and the text is sent to our cloud
// speech provider to make the audio. Accents are described as the catalog lists them.
module.exports = [
  {
    slug: "premium-ai-voices",
    title: "Premium AI Voices: {{CTOTAL}} Voices in 48 Languages | KUKU Labs",
    description: "{{CTOTAL}} premium AI voices in 48 languages, from British and American English to Urdu, Hindi and Arabic. Hear every sample free. From {{PRICE_M}} a month.",
    kicker: "Premium AI voices",
    blurb: "{{CTOTAL}} studio-quality voices in 48 languages.",
    h1: "{{CTOTAL}} premium AI voices, in 48 languages.",
    lead: "Our premium cloud voices sound like real narrators: warm, clear and natural, with accents from around the world. Every voice can read 48 languages, and you can hear each one before you choose.",
    answer: "KUKU Labs has {{CTOTAL}} premium AI voices (cloud voices) with native speakers in {{CLANGS}} languages, and each voice can read 48 languages. Hearing the samples is free, and a free account can try them once with {{CLOUD_TRIAL}} characters. After that, making audio with them comes with Basic ({{PRICE_M}} a month, {{CLOUD_BASIC}} characters) or Pro ({{PRICE_PRO_M}} a month, {{CLOUD_PRO}} characters).",
    cta: { label: "Browse the voices", href: "/#/voices?tab=cloud" },
    cta2: { label: "See pricing", href: "/pricing" },
    cloud: { featured: 24, langTable: true },
    steps: [
      { t: "Listen first", d: "Hear the sample of any voice in the Voice Library, free, with no account." },
      { t: "Add your favourites", d: "Add the voices you like to your studio, so they are one tap away." },
      { t: "Make your voiceover", d: "Paste your script in Cloud Text to Speech, choose the speed, pitch and language, and download MP3 or WAV." },
    ],
    features: [
      { t: "Native voices in {{CLANGS}} languages", d: "From American, British, Australian and Indian English to Urdu, Hindi, Tamil, Bengali, Arabic, French, Spanish, Japanese and more." },
      { t: "Every voice reads 48 languages", d: "Choose the language of your text and any voice will read it, keeping its own accent." },
      { t: "Long scripts in one go", d: "Up to {{MAX_CHARS}} characters at once. Long scripts are made sentence by sentence and joined into one file." },
      { t: "Speed, pitch and even loudness", d: "Slow it down for lessons, speed it up for Shorts, and even out the volume for a polished result." },
      { t: "Your own voice, in the cloud", d: "Clone your voice once with Cloud Voice Cloning and use it in all 48 languages." },
      { t: "MP3 and WAV downloads", d: "Your last five voiceovers are kept in your browser, ready to download again." },
    ],
    sections: [
      { h: "Private voices or cloud voices?", p: [
        "KUKU Labs has two kinds of voice. The {{VOICES}} private voices run in your browser: your text never leaves your device, and they are unlimited on a plan. The {{CTOTAL}} premium cloud voices are made on our cloud speech provider: your text is sent there to make the audio, and they use your monthly cloud characters. You choose which kind to use, every time. See [pricing](/pricing) for what each plan includes.",
      ] },
      { h: "Voices by language", p: [
        "Start with a language page: [Urdu text to speech](/urdu-text-to-speech), [Hindi text to speech](/hindi-text-to-speech) or [Arabic text to speech](/arabic-text-to-speech). For English, French, German, Spanish and Portuguese, the [private voices](/text-to-speech) are free to try with no account.",
      ] },
      { h: "How many characters do I need?", p: [
        "Spoken English runs at roughly 900 to 1,000 characters a minute, so the {{CLOUD_BASIC}} cloud characters in Basic are about 100 minutes of voiceover a month, and the {{CLOUD_PRO}} in Pro about 35 hours. The count you see in the Studio is exact: every character spoken by a cloud voice counts once, and a generation that fails is not counted.",
      ] },
    ],
    note: { t: "Free to listen. Free to try.", d: "Every sample is free to hear, with no account, and a free account can make {{CLOUD_TRIAL}} characters of audio with the premium voices, once. After that they come with Basic or Pro. The private voices are free to try." },
    faq: [
      { q: "How many premium AI voices are there?", a: "{{CTOTAL}} premium cloud voices, with native speakers in {{CLANGS}} languages. Each voice can also read 48 languages, keeping its own accent." },
      { q: "Are the premium voices free?", a: "Listening to every sample is free, and a free account can try them once with {{CLOUD_TRIAL}} characters of your own text. After that, making audio with them comes with Basic ({{PRICE_M}} a month, {{CLOUD_BASIC}} cloud characters a month) or Pro ({{PRICE_PRO_M}} a month, {{CLOUD_PRO}} cloud characters a month)." },
      { q: "Which languages can the voices speak?", a: "48: Arabic, Bangla, Belarusian, Bosnian, Burmese, Catalan, Chinese, Croatian, Czech, Danish, Dutch, English, Filipino, Finnish, French, Georgian, German, Greek, Gujarati, Hebrew, Hindi, Hungarian, Indonesian, Italian, Japanese, Kazakh, Korean, Latin, Malay, Marathi, Norwegian, Persian, Polish, Portuguese, Romanian, Russian, Serbian, Slovak, Slovenian, Spanish, Swedish, Tamil, Telugu, Thai, Turkish, Ukrainian, Urdu and Vietnamese." },
      { q: "Can I change the speed and pitch?", a: "Yes. Speed goes from half to double, pitch from 20% lower to 20% higher, and you can even out the loudness." },
      { q: "What happens to my text?", a: "With a premium cloud voice, the text is sent to our cloud speech provider to make the audio; we keep only the number of characters, never the text. With the private voices, the text stays on your device." },
      { q: "Can I download the audio?", a: "Yes, as MP3 or WAV. Your last five voiceovers are also kept in your browser." },
    ],
    related: ["urdu-text-to-speech", "private-vs-cloud-text-to-speech", "elevenlabs-alternative", "murf-alternative"],
    updated: "2026-11-14",
    priority: "0.9",
  },
  {
    slug: "urdu-text-to-speech",
    title: "Urdu Text to Speech: {{CN}} Natural AI Voices | KUKU Labs",
    description: "Urdu text to speech with {{CN}} native AI voices, male and female. Paste Urdu script, pick a voice, download MP3 or WAV. Hear every sample free.",
    kicker: "Urdu text to speech",
    blurb: "{{CN}} native Urdu voices, male and female.",
    h1: "Urdu text to speech with natural AI voices.",
    lead: "Paste your script in Urdu, choose one of {{CN}} native Urdu voices, and download a natural voiceover as MP3 or WAV. Hear every voice’s sample first, free.",
    answer: "KUKU Labs reads Urdu text aloud with {{CN}} native Urdu AI voices ({{CN_F}} female, {{CN_M}} male), and any of its {{CTOTAL}} premium voices can read Urdu too. Write in Urdu script for the best result. The Urdu voices are premium cloud voices: a free account can try them once with {{CLOUD_TRIAL}} characters, and Basic ({{PRICE_M}} a month) includes {{CLOUD_BASIC}} characters a month.",
    cta: { label: "Try Urdu free · {{CLOUD_TRIAL}} characters", href: "/#/studio?tool=ctts" },
    cta2: { label: "Hear the samples", href: "#voices" },
    cloud: { langs: ["ur"] },
    steps: [
      { t: "Write in Urdu script", d: "Type or paste your text in Urdu (اردو). Urdu script gives the most natural pronunciation." },
      { t: "Choose an Urdu voice", d: "Hear the samples below, then add your favourites to your studio from the Voice Library." },
      { t: "Generate and download", d: "Open Cloud Text to Speech, press Generate, and download your voiceover as MP3 or WAV." },
    ],
    features: [
      { t: "{{CN}} native Urdu voices", d: "{{CN_F}} female and {{CN_M}} male voices, from bright and young to deep and mature." },
      { t: "Every voice can read Urdu", d: "Want a different accent? Choose Urdu as the language and any of the {{CTOTAL}} premium voices will read it." },
      { t: "Whole scripts at once", d: "Up to {{MAX_CHARS}} characters in one generation, made sentence by sentence and joined into one file." },
      { t: "Speed and pitch", d: "Slow down for lessons and audiobooks, speed up for Shorts and Reels." },
    ],
    sections: [
      { h: "What can I make with Urdu text to speech?", ul: [
        "Narration for YouTube videos, Shorts and Reels.",
        "Explainers, lessons and course material in Urdu.",
        "Ads and announcements.",
        "Audiobooks and stories, read chapter by chapter.",
      ] },
      { h: "About the accents", p: [
        "The native Urdu voices in our library are listed with South Asian (Indian) Urdu accents. Listen to a few before you choose. If you need a different sound, set the language to Urdu and try any other voice: it reads the Urdu text in its own accent.",
      ] },
      { h: "Urdu script or Roman Urdu?", p: [
        "Write in Urdu script for correct pronunciation. Roman Urdu (Urdu written with English letters) has no fixed spelling, so a voice may read it like English words. If a name or word comes out wrong, write it the way it should sound.",
      ] },
      { h: "How much does Urdu text to speech cost?", p: [
        "Listening to every sample is free, and a free account can try your own text once ({{CLOUD_TRIAL}} characters). Basic costs {{PRICE_M}} a month and includes {{CLOUD_BASIC}} cloud characters a month, about 100 minutes of speech. Pro costs {{PRICE_PRO_M}} a month with {{CLOUD_PRO}}. Both plans also make the [private voices](/text-to-speech) unlimited. See [pricing](/pricing) and the [full premium voice library](/premium-ai-voices).",
      ] },
    ],
    note: { t: "Your text and privacy.", d: "Urdu voices are cloud voices: the text you generate is sent to our cloud speech provider to make the audio. We keep only the number of characters, never the text." },
    faq: [
      { q: "Is there a free Urdu text to speech?", a: "Yes, to start. Every sample is free to hear with no account, and a free account can make {{CLOUD_TRIAL}} characters of Urdu audio once, with any voice in the library. After that, the Urdu voices come with Basic ({{PRICE_M}} a month, {{CLOUD_BASIC}} premium characters) or Pro ({{PRICE_PRO_M}} a month, {{CLOUD_PRO}})." },
      { q: "How many Urdu voices are there?", a: "{{CN}} native Urdu voices: {{CN_F}} female and {{CN_M}} male. Any of the {{CTOTAL}} premium voices can also read Urdu." },
      { q: "Can I download Urdu audio as MP3?", a: "Yes. Download each voiceover as MP3 or WAV. Your last five are also kept in your browser." },
      { q: "How long can my Urdu script be?", a: "Up to {{MAX_CHARS}} characters in one generation. Longer scripts can be made in parts." },
      { q: "Does it work on a phone?", a: "Yes. KUKU Labs works in the browser on phones, tablets and computers. Nothing to install." },
    ],
    related: ["premium-ai-voices", "hindi-text-to-speech", "arabic-text-to-speech"],
    updated: "2026-11-14",
    priority: "0.8",
  },
  {
    slug: "hindi-text-to-speech",
    title: "Hindi Text to Speech: {{CN}} Natural AI Voices | KUKU Labs",
    description: "Hindi text to speech with {{CN}} native AI voices, male and female. Paste Hindi text in Devanagari, pick a voice, download MP3 or WAV. Hear samples free.",
    kicker: "Hindi text to speech",
    blurb: "{{CN}} native Hindi voices, male and female.",
    h1: "Hindi text to speech with natural AI voices.",
    lead: "Paste your script in Hindi, choose one of {{CN}} native Hindi voices, and download a natural voiceover as MP3 or WAV. Hear every voice’s sample first, free.",
    answer: "KUKU Labs reads Hindi text aloud with {{CN}} native Hindi AI voices ({{CN_F}} female, {{CN_M}} male), and any of its {{CTOTAL}} premium voices can read Hindi too. Write in Devanagari for the best result. The Hindi voices are premium cloud voices: a free account can try them once with {{CLOUD_TRIAL}} characters, and Basic ({{PRICE_M}} a month) includes {{CLOUD_BASIC}} characters a month.",
    cta: { label: "Try Hindi free · {{CLOUD_TRIAL}} characters", href: "/#/studio?tool=ctts" },
    cta2: { label: "Hear the samples", href: "#voices" },
    cloud: { langs: ["hi"] },
    steps: [
      { t: "Write in Devanagari", d: "Type or paste your text in Hindi (हिन्दी). Devanagari gives the most natural pronunciation." },
      { t: "Choose a Hindi voice", d: "Hear the samples below, then add your favourites to your studio from the Voice Library." },
      { t: "Generate and download", d: "Open Cloud Text to Speech, press Generate, and download your voiceover as MP3 or WAV." },
    ],
    features: [
      { t: "{{CN}} native Hindi voices", d: "{{CN_F}} female and {{CN_M}} male voices, from bright and young to deep and mature." },
      { t: "Every voice can read Hindi", d: "Choose Hindi as the language and any of the {{CTOTAL}} premium voices will read it in its own accent." },
      { t: "Whole scripts at once", d: "Up to {{MAX_CHARS}} characters in one generation, made sentence by sentence and joined into one file." },
      { t: "Speed and pitch", d: "Slow down for lessons and audiobooks, speed up for Shorts and Reels." },
    ],
    sections: [
      { h: "What can I make with Hindi text to speech?", ul: [
        "Narration for YouTube videos, Shorts and Reels.",
        "Explainers, lessons and course material in Hindi.",
        "Ads, product videos and announcements.",
        "Audiobooks and stories, read chapter by chapter.",
      ] },
      { h: "Devanagari or Hinglish?", p: [
        "Write in Devanagari for correct pronunciation. Hindi written with English letters (Hinglish) has no fixed spelling, so a voice may read it like English words. English words inside a Hindi script are fine: write them the way you want them said.",
      ] },
      { h: "How much does Hindi text to speech cost?", p: [
        "Listening to every sample is free, and a free account can try your own text once ({{CLOUD_TRIAL}} characters). Basic costs {{PRICE_M}} a month and includes {{CLOUD_BASIC}} cloud characters a month, about 100 minutes of speech. Pro costs {{PRICE_PRO_M}} a month with {{CLOUD_PRO}}. See [pricing](/pricing), the [Urdu voices](/urdu-text-to-speech) and the [full premium voice library](/premium-ai-voices).",
      ] },
    ],
    note: { t: "Your text and privacy.", d: "Hindi voices are cloud voices: the text you generate is sent to our cloud speech provider to make the audio. We keep only the number of characters, never the text." },
    faq: [
      { q: "Is there a free Hindi text to speech?", a: "Yes, to start. Every sample is free to hear with no account, and a free account can make {{CLOUD_TRIAL}} characters of Hindi audio once, with any voice in the library. After that, the Hindi voices come with Basic ({{PRICE_M}} a month, {{CLOUD_BASIC}} premium characters) or Pro ({{PRICE_PRO_M}} a month, {{CLOUD_PRO}})." },
      { q: "How many Hindi voices are there?", a: "{{CN}} native Hindi voices: {{CN_F}} female and {{CN_M}} male. Any of the {{CTOTAL}} premium voices can also read Hindi." },
      { q: "Can I download Hindi audio as MP3?", a: "Yes. Download each voiceover as MP3 or WAV. Your last five are also kept in your browser." },
      { q: "How long can my Hindi script be?", a: "Up to {{MAX_CHARS}} characters in one generation. Longer scripts can be made in parts." },
    ],
    related: ["premium-ai-voices", "urdu-text-to-speech", "arabic-text-to-speech"],
    updated: "2026-11-14",
    priority: "0.8",
  },
  {
    slug: "arabic-text-to-speech",
    title: "Arabic Text to Speech: Natural AI Voices | KUKU Labs",
    description: "Arabic text to speech with native Arabic AI voices from the UAE, and {{CTOTAL}} premium voices that can read Arabic. Download MP3 or WAV. Samples free.",
    kicker: "Arabic text to speech",
    blurb: "Native Arabic voices, and many more that read Arabic.",
    h1: "Arabic text to speech with natural AI voices.",
    lead: "Paste your script in Arabic, choose a voice, and download a natural voiceover as MP3 or WAV. Hear every voice’s sample first, free.",
    answer: "KUKU Labs reads Arabic text aloud with {{CN}} native Arabic AI voices ({{CN_F}} female, {{CN_M}} male, from the United Arab Emirates), and any of its {{CTOTAL}} premium voices can read Arabic in its own accent. The Arabic voices are premium cloud voices: a free account can try them once with {{CLOUD_TRIAL}} characters, and Basic ({{PRICE_M}} a month) includes {{CLOUD_BASIC}} characters a month.",
    cta: { label: "Try Arabic free · {{CLOUD_TRIAL}} characters", href: "/#/studio?tool=ctts" },
    cta2: { label: "Hear the samples", href: "#voices" },
    cloud: { langs: ["ar"] },
    steps: [
      { t: "Write in Arabic script", d: "Type or paste your text in Arabic (العربية)." },
      { t: "Choose a voice", d: "Hear the native Arabic voices below, or choose Arabic as the language and try any other premium voice." },
      { t: "Generate and download", d: "Open Cloud Text to Speech, press Generate, and download your voiceover as MP3 or WAV." },
    ],
    features: [
      { t: "Native Arabic voices", d: "{{CN}} voices recorded in the United Arab Emirates: {{CN_F}} female and {{CN_M}} male." },
      { t: "{{CTOTAL}} voices that read Arabic", d: "Set the language to Arabic and any premium voice will read your text, keeping its own accent." },
      { t: "Whole scripts at once", d: "Up to {{MAX_CHARS}} characters in one generation, made sentence by sentence and joined into one file." },
      { t: "Speed and pitch", d: "Slow down for lessons and audiobooks, speed up for short videos." },
    ],
    sections: [
      { h: "What can I make with Arabic text to speech?", ul: [
        "Narration for YouTube videos and social videos.",
        "Lessons and course material in Arabic.",
        "Ads, product videos and announcements.",
      ] },
      { h: "Which Arabic does it speak?", p: [
        "Our native Arabic voices come from the United Arab Emirates. Listen to the samples to hear whether the accent suits your audience; any other premium voice can also read Arabic text in its own accent.",
      ] },
      { h: "How much does Arabic text to speech cost?", p: [
        "Listening to every sample is free, and a free account can try your own text once ({{CLOUD_TRIAL}} characters). Basic costs {{PRICE_M}} a month and includes {{CLOUD_BASIC}} cloud characters a month. Pro costs {{PRICE_PRO_M}} a month with {{CLOUD_PRO}}. See [pricing](/pricing), the [Urdu voices](/urdu-text-to-speech) and the [full premium voice library](/premium-ai-voices).",
      ] },
    ],
    note: { t: "Your text and privacy.", d: "Arabic voices are cloud voices: the text you generate is sent to our cloud speech provider to make the audio. We keep only the number of characters, never the text." },
    faq: [
      { q: "Is there a free Arabic text to speech?", a: "Yes, to start. Every sample is free to hear with no account, and a free account can make {{CLOUD_TRIAL}} characters of Arabic audio once, with any voice in the library. After that, the Arabic voices come with Basic ({{PRICE_M}} a month, {{CLOUD_BASIC}} premium characters) or Pro ({{PRICE_PRO_M}} a month, {{CLOUD_PRO}})." },
      { q: "How many Arabic voices are there?", a: "{{CN}} native Arabic voices from the United Arab Emirates, and any of the {{CTOTAL}} premium voices can read Arabic." },
      { q: "Can I download Arabic audio as MP3?", a: "Yes. Download each voiceover as MP3 or WAV. Your last five are also kept in your browser." },
    ],
    related: ["premium-ai-voices", "urdu-text-to-speech", "hindi-text-to-speech"],
    updated: "2026-11-14",
    priority: "0.7",
  },
];
