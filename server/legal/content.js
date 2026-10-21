// server/legal/content.js
//
// The text of the Privacy Policy and the Terms & Conditions.
//
// Everything stated here is meant to be literally true of how KUKU Labs works:
// the data it stores (server/db.js), the cookies it sets (server/utils/sessions.js,
// server/routes/auth.js), the browser storage it uses (public/assets/js/voice-store.js,
// the engine's cache), and the third-party hosts it contacts (the Content-Security-Policy
// in server/utils/csp.js lists them). If you change one of those, change this too.
//
// Block types:  ["p", text]  ["h3", text]  ["ul", [items]]  ["table", { head: [...], rows: [[...]] }]

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function privacy(c) {
  const mail = c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "the contact address shown on our website";
  const host = c.siteUrl.replace(/^https?:\/\//, "");
  return {
    title: "Privacy Policy",
    description: `How ${c.name} collects, uses and protects your information, and the choices you have.`,
    intro: `This policy explains what information ${c.name} collects when you use ${esc(host)}, what we do with it, who else is involved, and the choices you have. We have tried to write it in plain language. If anything is unclear, email ${mail}.`,
    sections: [
      {
        id: "summary",
        title: "The short version",
        blocks: [
          [
            "ul",
            [
              "You sign in with Google. We keep your name, email address and Google account ID, and the date your plan ends.",
              "<strong>On device</strong>, what you type, the audio you upload and the voices you create are processed on your own device and are not sent to our servers. <strong>Cloud voices (coming very soon) are different</strong> and not private: your text (and any voice sample) goes to a cloud voice provider that may use it to train its models. See “Cloud voices” below.",
              "Voices you clone are saved only in your own browser, and the Voice Enhancer cleans up your recordings on your device too: we only count how many times you use it.",
              "We do not sell your information, show advertising, or use your information to train AI models. (The cloud voice provider is a separate company: see “Cloud voices”.)",
              "You can see your information, download it and delete your account yourself on the Account page.",
            ],
          ],
        ],
      },
      {
        id: "who",
        title: "Who we are",
        blocks: [
          ["p", `${esc(c.legalName)} (“${c.name}”, “we”, “us”) operates ${esc(c.siteUrl)}, a studio for text to speech and voice cloning. We are responsible for the personal information described in this policy. You can reach us at ${mail}.`],
        ],
      },
      {
        id: "collect",
        title: "Information we collect",
        blocks: [
          ["h3", "From your Google account"],
          ["p", "When you choose <em>Continue with Google</em>, Google asks for your permission and then tells us three things: your name, your email address (and whether Google has verified it), and your Google account ID, a unique number that identifies your Google account. We ask only for the basic sign-in permissions (<code>openid</code>, <code>email</code> and <code>profile</code>). We never receive your Google password, and we do not access your Gmail, Google Drive, Contacts, Calendar or any other Google service. We do not store your profile picture."],
          ["h3", "Account and plan information"],
          ["p", "When you first sign in we create an account record containing a random internal ID, your email address, your name, your Google account ID, the date you joined, the time you last signed in, the date your plan ends (if you have one), and whether and when you claimed or used your free voice (see the Terms), and whether you have switched off update emails. When the owner of the service activates, continues or ends a plan we also keep a record of that action: which account, what was done, who did it and when."],
          ["h3", "Sign-in sessions"],
          ["p", "To keep you signed in, your browser holds a session cookie. On our server we store only a one-way hash of the session token, the account it belongs to and when it expires (30 days after you sign in). A separate short-lived cookie is used during the sign-in itself, to protect it from forgery."],
          ["h3", "Update emails"],
          ["p", "After you sign in, the owner of the service may send occasional update emails about the service itself, such as new features and changes. Every one has an unsubscribe link, and you can switch them off at any time in your Account. To do this we keep a personal unsubscribe code for you, whether you have opted out, and a record of which update emails were sent to you and whether they were delivered."],
          ["h3", "On device usage"],
          ["p", "To show you your usage on the Account page, your browser tells us each time you finish an on-device generation: the time, how many characters it had and how long the audio is. We do not receive the text or the audio. On device remains unlimited."],
          ["h3", "Cloud voice usage"],
          ["p", "Cloud voices have a daily and a monthly allowance. To apply them we record each cloud generation: the time and how many characters it had. We do not keep the text or the audio."],
          ["h3", "Voice Enhancer usage"],
          ["p", "The Voice Enhancer has a monthly allowance. To apply it we record each time you start the enhancer: the time, and how long the audio was. We never receive the audio itself."],
          ["h3", "Technical information"],
          ["p", "Like any website, the providers that host our site and database process technical information needed to deliver the service, such as your IP address, browser type and the time of each request. We also use your IP address briefly, in memory, to limit how many requests a single visitor can make, which protects the service from abuse. We do not use this information to build advertising or behavioural profiles."],
          ["h3", "What we do not collect when you use On device"],
          [
            "ul",
            [
              "The text you type to be spoken.",
              "Audio files you upload to clone a voice, or any recording of your voice.",
              "The audio you generate, or the recordings you enhance with the Voice Enhancer, or the enhanced result.",
              "The “voice fingerprint” of a voice you clone.",
            ],
          ],
          ["p", `${c.name} runs the voice model inside your own browser, using your device’s processor and memory, so none of the above is sent to us when you use On device. Cloud voices work differently — see “Cloud voices (not private)” below.`],
          ["p", "<strong>Your last five generations.</strong> So that a reload does not lose your work, your browser keeps the last five voices you make on a plan (the audio files) in its own storage. They stay on your device and are never sent to us. They are removed when you sign out, delete your account or clear your browser’s site data, and the oldest is deleted when you make a sixth. The free voice is never saved."],
          ["h3", "Information stored on your own device"],
          [
            "ul",
            [
              "<strong>Cloned voices</strong> — the voice fingerprint of each voice you clone, saved in your browser’s IndexedDB storage and linked to your account on that browser. Your original recording is not kept.",
              "<strong>Voice model files</strong> — downloaded once and kept in your browser’s cache so later visits load faster.",
              "<strong>Generated audio</strong> — held in memory while the page is open. It disappears when you close or refresh the page, unless you download it.",
            ],
          ],
          ["p", "You can remove saved voices on the Account page. Clearing your browser’s site data removes everything listed above."],
          ["h3", "When you pay"],
          ["p", "Payments are handled by Stripe, Inc. and its affiliates (“Stripe”). When you buy a plan you pay on Stripe’s secure checkout page: Stripe collects your card or other payment details, billing details and email address, and <strong>we never see or store them</strong>. Stripe then tells our server that the payment was made, so your plan can switch on automatically. We keep a record of each payment: its date, amount, currency, Stripe’s payment reference, the email address you paid with and the account it belongs to. Stripe is an independent controller of the information it collects to process your payment and handles it under its own privacy policy. If you email or message us, we also receive what you send us, such as your name and contact details."],
        ],
      },
      {
        id: "cloud",
        title: "Cloud voices (not private)",
        blocks: [
          ["p", "Cloud voices are <strong>coming very soon</strong>. Until they launch nothing is sent to any cloud provider. They will be an optional way to make speech that comes with the Basic plan. <strong>Unlike On device, Cloud will not be private.</strong> When you press Generate in Cloud mode:"],
          [
            "ul",
            [
              "<strong>What is sent.</strong> The text you want spoken, any style instruction you write and — only if you choose to clone a voice in Cloud — the voice sample you upload (a clean 12-second clip made from your file). It goes to our server, which passes it to OpenRouter, Inc. and on to Fish Audio, the company that runs the voice model.",
              "<strong>What those companies may do.</strong> They process it to make the audio, and may store it and use it to train their models, under their own terms and privacy policies. We cannot control that or ask them to delete it. Do not use Cloud for anything confidential or sensitive.",
              "<strong>What we keep.</strong> A record of each cloud generation: when it happened and how many characters it had. We do not keep your text or the audio. A voice sample is kept on our server only while its generation is running, and is erased the moment it finishes (if the page is closed first, it is erased automatically about 2 hours after it was started).",
              "<strong>An anonymous code.</strong> We give the provider a random code for your account (never your name or email) so that abuse can be spotted and blocked.",
              "<strong>Voice samples.</strong> Only use a voice you own or have permission to use. See “Voice cloning and consent” in our Terms.",
            ],
          ],
          ["p", "Choose <strong>On device</strong> if you want your text, recordings and voices to stay on your own device."],
        ],
      },
      {
        id: "use",
        title: "How we use your information",
        blocks: [
          [
            "ul",
            [
              "<strong>To provide the service</strong> — to sign you in, recognise your account, show your plan and unlock the Studio while your plan is active.",
              "<strong>To manage plans</strong> — to switch on a plan when your payment is confirmed (or activate it by hand), to continue or end a plan, to count Cloud generations and Voice Enhancer runs against the monthly allowances, and to give each account its one free voice and make sure it is used only once.",
              "<strong>To protect the service</strong> — to detect and prevent abuse, enforce limits and keep the service secure.",
              "<strong>To communicate</strong> — to reply to your questions and requests, and tell you about important changes to your account or these policies.",
              "<strong>To meet legal obligations</strong> — and to respond to lawful requests.",
            ],
          ],
          ["p", "We do not sell your personal information, we do not share it for advertising, and we do not use it to train artificial-intelligence models. We make no decisions about you by automated means other than checking whether your plan is currently active."],
          ["p", "Where the law requires a legal basis (for example in the European Economic Area or the United Kingdom), we rely on: performing our contract with you (providing the service you signed up for), our legitimate interests (security, preventing abuse and keeping records), legal obligations, and your consent where we ask for it."],
        ],
      },
      {
        id: "google",
        title: "Google user data",
        blocks: [
          ["p", `${c.name}’s use and transfer of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener">Google API Services User Data Policy</a>, including the Limited Use requirements.`],
          ["p", "We use Google user data (your name, email address and Google account ID) only to sign you in and operate your account. We do not transfer it to others except as needed to provide the service (for example to our hosting and database providers), to comply with the law, or with your consent. We do not use it for advertising, and we do not allow people to read it unless you ask us to, it is needed for security or support, or the law requires it."],
        ],
      },
      {
        id: "sharing",
        title: "Who else handles your information",
        blocks: [
          [
            "table",
            {
              head: ["Provider", "What it does", "What it can see"],
              rows: [
                ["Google", "Sign-in with Google", "The Google account details you approve while signing in. See Google’s Privacy Policy."],
                ["Netlify", "Hosts the website and runs our server code", "Technical information (IP address, browser, request details) and the data our server processes."],
                ["Turso", "Hosts our account database", "The account and plan records described above."],
          ["Stripe", "Takes card and other payments for plans", "The payment details, billing details and email address you enter on Stripe’s checkout page. We receive only a confirmation: the date, amount, currency, a payment reference and your email. See Stripe’s Privacy Policy."],
                ["OpenRouter, Inc.", "Routes Cloud voice requests to the voice provider (only when you use Cloud)", "The text, style instruction and any voice sample you send in Cloud, plus an anonymous account code. See OpenRouter’s Privacy Policy."],
          ["Fish Audio", "Makes the speech for Cloud voices (only when you use Cloud)", "The same information. It may store it and use it to train its models. See Fish Audio’s privacy policy."],
          ["Email delivery provider (for example Gmail or Brevo)", "Delivers the update emails", "Your name, your email address and the message we send you."],
                ["jsDelivr (cdn.jsdelivr.net)", "Delivers the ONNX Runtime library used by the voice engine", "Your IP address and browser details when the Studio loads."],
                ["Hugging Face (huggingface.co)", "Hosts the voice model, the voice files and the voice samples downloaded into your browser", "Your IP address and browser details when the voice model, a voice file or a voice sample downloads."],
              ],
            },
          ],
          ["p", "These providers either act on our behalf or deliver content you ask your browser to load, and each has its own privacy policy. We may also disclose information when the law requires it, or to protect the rights, safety and security of our users and the service."],
        ],
      },
      {
        id: "cookies",
        title: "Cookies and similar technologies",
        blocks: [
          [
            "table",
            {
              head: ["Name", "Type", "Purpose", "Lifetime"],
              rows: [
                ["kuku_session", "Cookie (HTTP-only, secure)", "Keeps you signed in", "Up to 30 days, or until you sign out"],
                ["kuku_oauth_state", "Cookie (HTTP-only, secure)", "Protects the Google sign-in from forgery", "10 minutes"],
                ["kuku-voices", "Browser storage (IndexedDB)", "Your cloned voices", "Until you delete them or clear site data"],
                ["kuku-results (IndexedDB)", "Your last five on-device generations (the audio), so a reload does not lose them", "Until you sign out, delete your account, clear site data, or make a sixth generation (the oldest goes first)."],
                ["Cache Storage (voice model)", "The voice model for the fast built-in voices, downloaded once from Hugging Face so it does not have to be downloaded again", "Until you clear site data in your browser."],
                ["kuku_my_voices_v1:<your account> (localStorage)", "The short list of voices you added to your studio from the Voice Library (just their ids)", "Until you remove them, delete your account or clear site data."],
                ["Cache Storage: kuku-phonon-voices-v1, kuku-voice-samples-v1", "The files of voices you used and the samples you listened to, downloaded once from Hugging Face so they do not have to be downloaded again", "Until you clear site data in your browser."],
                ["kuku-engine-v1", "Browser storage (Cache)", "Voice model files, so they load faster", "Until you clear site data"],
              ],
            },
          ],
          ["p", "These are all strictly necessary for the service to work. We do not use advertising, analytics or tracking cookies."],
        ],
      },
      {
        id: "retention",
        title: "How long we keep information",
        blocks: [
          [
            "ul",
            [
              "<strong>Account records</strong> — until you delete your account or ask us to.",
              "<strong>Sign-in sessions</strong> — each expires 30 days after you sign in, and all are removed when your account is deleted.",
              "<strong>Plan activity records</strong> — kept with your account and removed with it.",
              "<strong>Voice Enhancer usage records</strong> (time and length only) — kept to apply the monthly allowance, and removed with your account.",
              "<strong>Cloud generation records</strong> (time and number of characters only) — kept to apply the daily and monthly allowances, and removed with your account.",
              "<strong>On-device usage records</strong> (time, number of characters and length of audio only) — kept to show your usage, and removed with your account.",
              "<strong>Payment records</strong> (date, amount, currency, Stripe’s payment reference and the email you paid with) — kept for our accounting records for as long as the law requires. If you delete your account, the link to you (your account ID and email) is removed from the record; the amount and date stay.",
              "<strong>Update email records</strong> (which update emails were sent to you, and delivery status) — removed with your account. Your unsubscribe choice is kept for as long as your account exists.",
              "<strong>Messages you send us</strong> — for as long as needed to handle your request and keep a record of it.",
              "<strong>Technical logs held by our providers</strong> — according to their own retention periods.",
            ],
          ],
          ["p", "When you delete your account we remove your account record, your sign-in sessions and the plan activity records linked to your account from our database. Copies may remain for a short time in provider backups before they are overwritten."],
        ],
      },
      {
        id: "rights",
        title: "Your choices and rights",
        blocks: [
          [
            "ul",
            [
              "<strong>See your information</strong> — your name, email and plan are shown on the Account page.",
              "<strong>Correct it</strong> — your name and email come from your Google account. Update them there and sign in again; our record refreshes each time you sign in.",
              "<strong>Download a copy</strong> — use <em>Download my data</em> on the Account page, or email us.",
              "<strong>Delete it</strong> — use <em>Delete account</em> on the Account page, or email us.",
              "<strong>Remove saved voices</strong> — use <em>Remove saved voices</em> on the Account page, or clear your browser’s site data.",
              "<strong>Withdraw Google access</strong> — at <a href=\"https://myaccount.google.com/permissions\" rel=\"noopener\">myaccount.google.com/permissions</a>.",
            ],
          ],
          ["p", `Depending on where you live (for example the European Economic Area, the United Kingdom or California) you may have further rights, including to object to or restrict processing, to data portability, and to complain to your local data protection authority. To use any right, email ${mail}. We will respond within 30 days. Because plans are activated by hand, we may need to confirm that you own the account before acting on a request.`],
        ],
      },
      {
        id: "security",
        title: "Security",
        blocks: [
          ["p", "We use HTTPS for all traffic, store sign-in tokens only in hashed form, set sign-in cookies as HTTP-only and secure, send strict security headers, and limit administrative functions to authorised administrators. No online service can be completely secure, so we cannot guarantee absolute security. If we learn of a breach that affects your information, we will tell you and the authorities where the law requires."],
        ],
      },
      {
        id: "children",
        title: "Children",
        blocks: [["p", `${c.name} is not intended for anyone under 18, and we do not knowingly collect information from children. If you believe a child has given us information, email ${mail} and we will delete it.`]],
      },
      {
        id: "transfers",
        title: "International transfers",
        blocks: [["p", "Our providers operate in several countries, so your information may be processed outside the country where you live, including in the United States. Where the law requires it, we rely on appropriate safeguards for these transfers."]],
      },
      {
        id: "changes",
        title: "Changes to this policy",
        blocks: [["p", "We may update this policy as the service changes. We will change the “Last updated” date above and, if the changes are significant, tell you on the website. Continuing to use the service after an update means you accept the updated policy."]],
      },
      {
        id: "contact",
        title: "Contact us",
        blocks: [["p", `Questions, requests or complaints about privacy: ${mail}.${c.country ? ` ${esc(c.legalName)}, ${esc(c.country)}.` : ""}`]],
      },
    ],
  };
}

function terms(c) {
  const mail = c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "the contact address shown on our website";
  const law = c.country ? `the laws of ${esc(c.country)}` : `the laws of the country in which ${esc(c.legalName)} is established`;
  return {
    title: "Terms & Conditions",
    description: `The rules for using ${c.name}: accounts, plans and payment, acceptable use, voice cloning and consent.`,
    intro: `These Terms and Conditions (“Terms”) govern your use of ${c.name} (the “Service”), operated by ${esc(c.legalName)}. By signing in or using the Service you agree to them. If you do not agree, please do not use the Service. Please also read our <a href="/privacy">Privacy Policy</a>, which explains how we handle your information.`,
    sections: [
      {
        id: "who",
        title: "Who can use the Service",
        blocks: [["p", "You must be at least 18 years old, or the age of majority where you live, and able to enter into a binding contract. If you use the Service for an organisation, you confirm that you have authority to accept these Terms for it."]],
      },
      {
        id: "service",
        title: "The Service",
        blocks: [
          ["p", `${c.name} is a web studio. Today it offers <strong>Text to Speech</strong> (turning text you write into spoken audio, either On device or in the Cloud), <strong>Voice Cloning</strong> (creating a reusable digital voice from a sample you provide) and the <strong>Voice Enhancer</strong> (cleaning up a recording: removing noise and echo, evening out the volume and setting its loudness). Other tools shown on the site (Thumbnail Generator, Voice Cropping and Script Writer) are marked “Coming soon”, are not yet available, and may change or may never launch.`],
          ["p", "The voice engine and the Voice Enhancer run in your browser. The first time you use them, your browser downloads the model and keeps it for later visits. Generating speech or enhancing audio uses your device’s processor, memory, storage and internet data. You are responsible for any data charges, and speed and quality depend on your device. Cloud voices are different: they are made by a cloud voice provider, not on your device (see “Cloud voices” below)."],
          ["p", "For your convenience your browser keeps your last five on-device generations in its own storage, so a reload does not lose them. We never receive them and cannot recover them: if you sign out, clear your browser’s data, or make a sixth generation, the oldest is gone, so download anything you want to keep."],
        ],
      },
      {
        id: "account",
        title: "Your account",
        blocks: [
          [
            "ul",
            [
              "You sign in with Google. Keep access to your Google account secure.",
              "You are responsible for everything done through your account.",
              "Accounts and plans are personal. Do not share, sell or transfer them.",
              "Tell us promptly if you think someone else has used your account.",
              "We may refuse, suspend or close accounts that break these Terms.",
            ],
          ],
        ],
      },
      {
        id: "plans",
        title: "Plans, payment and access",
        blocks: [
          ["p", `Using the Studio requires an active plan. The Basic plan is currently <strong>${esc(c.price)}</strong> for one month, or <strong>${esc(c.priceYearly)}</strong> for twelve months paid in one payment, and includes On-device text to speech and voice cloning with no limit on the number of generations, subject to the fair-use rule and the per-generation limit below, plus 30 Voice Enhancer runs a month and, once Cloud voices launch, 2 Cloud generations a day. The price shown when you buy applies to the period you buy. A Pro plan (US$20 a month or US$200 a year) is coming soon: it cannot be bought yet, and its price and contents may change before it launches.`],
          [
            "ul",
            [
              "<strong>How you pay.</strong> You pay for a plan by card, or another method Stripe offers where you live, on Stripe’s secure checkout page. Stripe processes the payment; this website never sees or stores your payment details. The price is shown before you pay, is charged once, in US dollars, and buys one month. If you would rather pay another way, contact us.",
              "<strong>Free voice.</strong> An account that has never had a plan can make one free voice: a single Text to Speech generation of up to 5,000 characters, once per account. It does not include voice cloning and is not saved, so download it as soon as it is ready. Once you have used it, or if your account has already had a plan, it is not available again. It is offered at our discretion, is not a plan or a trial of one, and we may change or withdraw it at any time.",
              "<strong>Activation.</strong> Your plan switches on automatically as soon as Stripe confirms your payment, which is usually within seconds. If it does not, contact us with the email you paid with and we will activate it by hand. Your plan period starts when it is activated and lasts one calendar month.",
              "<strong>Renewal.</strong> Plans do not renew automatically, and we never charge you again unless you choose to buy. To continue, buy another month (or year): it is added after your remaining time, or from the day you pay if your plan has already ended.",
              "<strong>When a plan ends.</strong> Access to the Studio stops automatically at the end of the period and returns when you buy another month (or we continue it). Voices saved in your browser stay there but cannot be used until your plan is active again.",
              "<strong>Voice Enhancer allowance.</strong> Every signed-in account can enhance 5 recordings a month, each up to 10 minutes long. While a plan is active this becomes 30 a month, each up to 30 minutes long. The allowance is counted per calendar month (UTC), restarts on the 1st and does not carry over. A run that fails or that you stop before it finishes is not counted. Enhancing happens on your device and the result is not stored by us, so download it when it is ready.",
              "<strong>Cloud generations.</strong> Cloud voices are coming very soon and are not available yet. Once they launch, while a plan is active you can make 2 Cloud generations a day, each up to 5,000 characters, and up to 300,000 characters a month in total. Both are counted in UTC: the daily count restarts at midnight UTC, and the monthly total on the 1st; neither carries over. A generation that fails or that you cancel before it finishes is given back. Texts of more than about 3,000 characters can produce an unstable or faulty voice; pressing Generate still uses one of your generations, and generating again uses another. The free plan has no Cloud generations. On device is unlimited.",
              "<strong>Limits.</strong> A single On-device generation can contain up to 10,000 characters with a plan (5,000 for the free voice), and a single Cloud generation up to 5,000 characters. We may adjust limits to keep the Service reliable.",
              "<strong>Fair use.</strong> “No limit” means no cap on the number of generations for ordinary personal and business use. We may limit or end use that is automated, abusive, or places an unreasonable load on the Service.",
              "<strong>Taxes.</strong> Prices may not include taxes or payment-provider fees where these apply. You are responsible for them.",
            ],
          ],
          ["p", "<strong>Refunds.</strong> Access is activated promptly and the voice model is delivered to your device straight away, so payments are generally non-refundable. If we cannot provide access, or a problem is our fault, contact us within 7 days and we will make it right, which may include a refund. A refund is returned to the payment method you used. When a payment is fully refunded, the month it bought is taken off your plan. Nothing in these Terms limits any right to a refund that you have under the law."],
          ["p", "<strong>Price changes.</strong> We may change prices for future periods. A change never affects a period you have already paid for."],
        ],
      },
      {
        id: "use",
        title: "Acceptable use",
        blocks: [
          ["p", "You agree not to use the Service to:"],
          [
            "ul",
            [
              "break the law or help anyone else to do so;",
              "create content that is defamatory, harassing, hateful or threatening, or sexual content involving minors or content that exploits or endangers children;",
              "deceive, defraud or scam anyone, or spread false statements attributed to real people;",
              "impersonate a person or organisation in a way that misleads others;",
              "infringe anyone’s intellectual-property, privacy, publicity or other rights;",
              "create more than one account to get more than one free voice or more Voice Enhancer runs.",
            ],
          ],
          ["p", "You also agree not to:"],
          [
            "ul",
            [
              "share, resell or rent access to the Service, or share the voice engine files obtained through it;",
              "bypass, tamper with or probe the plan checks or other security of the Service, or reverse engineer it except where the law allows;",
              "use bots or scripts to run the Service in bulk, or place unreasonable load on it.",
            ],
          ],
          ["p", `If you find a security problem, please tell us at ${mail} rather than exploiting it.`],
        ],
      },
      {
        id: "cloud",
        title: "Cloud voices",
        blocks: [
          [
            "ul",
            [
              "<strong>Coming very soon.</strong> Cloud voices are not available yet. Everything below describes how they will work when they launch.",
              "<strong>Not private.</strong> In Cloud mode your text, any style instruction and any voice sample are sent through our server to a cloud voice provider (OpenRouter, Inc. and Fish Audio), which may store them and use them to train its models. Do not use Cloud for confidential or sensitive material; use On device for that. Our Privacy Policy explains this in full.",
              "<strong>Availability.</strong> Cloud voices depend on third-party services. They can be slow, busy, limited, change, or be unavailable, and we may adjust or pause them at any time. We do not promise a particular speed, quality or voice, and the same text can sound different each time.",
              "<strong>Your content.</strong> You must have the right to use the text you send, and you must not send anything unlawful. The rules in “Voice cloning and consent” apply equally to voices you clone in the Cloud.",
              "<strong>Review before you rely on it.</strong> Generated audio can contain mistakes, mispronunciations or unexpected sounds. Listen to it before you publish it or rely on it.",
            ],
          ],
        ],
      },
      {
        id: "cloning",
        title: "Voice cloning and consent",
        blocks: [
          [
            "ul",
            [
              "Only clone a voice that is <strong>your own</strong>, or when the speaker has given you clear, informed permission for the cloning <em>and</em> for the way you will use the result. You confirm this each time you tick the consent box.",
              "Never use a cloned voice to mislead people into believing a real person said something they did not, to commit fraud or harassment, or to get past voice-based security.",
              "Where the law or a platform’s rules require it, tell your audience that audio is AI-generated.",
              "You are responsible for complying with laws on privacy, personality and publicity rights, consent and AI-generated media.",
              "We do not listen to your samples and cannot verify consent, so responsibility for it is yours. We may suspend accounts that misuse voice cloning. These rules also apply to voice samples you use in the Cloud, which are sent to our cloud voice provider.",
            ],
          ],
        ],
      },
      {
        id: "content",
        title: "Your content and generated audio",
        blocks: [
          ["p", "On device, your text, recordings and generated audio are processed on your device and are not sent to us; in the Cloud they pass through our server to a cloud voice provider. Either way, we claim no rights in them. As between you and us, you own what you create, to the extent the law allows, and you are responsible for it and for how you use it."],
          ["p", "The voice model and speech engine are made by third parties and are provided under their own licences. You must use the Service and its output consistently with those licences, which may place limits on how generated audio can be used."],
        ],
      },
      {
        id: "ip",
        title: "Our intellectual property",
        blocks: [["p", `The ${c.name} name, logo, website design and our own code belong to us or our licensors. The Service also includes open-source and third-party components that remain under their own licences. We give you a personal, non-exclusive, non-transferable, revocable licence to use the Service while your plan is active and in line with these Terms. All other rights are reserved.`]],
      },
      {
        id: "availability",
        title: "Availability and changes",
        blocks: [["p", "We work to keep the Service running but do not promise that it will always be available, error-free or fast. Maintenance, problems with our providers, or third-party services we depend on (such as the sites that host the voice model) may interrupt it. We may change, suspend or withdraw features at any time. If we withdraw something you have paid for and cannot provide it, we will give a fair refund for the unused part of your period."]],
      },
      {
        id: "ending",
        title: "Suspension and ending",
        blocks: [
          [
            "ul",
            [
              "You may stop using the Service at any time and delete your account on the Account page.",
              "We may suspend or end your access immediately if you break these Terms, create risk or legal exposure for us or others, or where the law requires.",
              "When access ends, your right to use the Service ends. Deleting an account ends any remaining plan time. There is no refund for this except as described under “Plans, payment and access” or as the law requires.",
              "Sections that by their nature should continue (ownership, disclaimers, liability, indemnity and governing law) continue after access ends.",
            ],
          ],
        ],
      },
      {
        id: "disclaimers",
        title: "Disclaimers",
        blocks: [["p", "To the fullest extent the law allows, the Service is provided “as is” and “as available”, without warranties of any kind, express or implied, including fitness for a particular purpose, accuracy, non-infringement and uninterrupted operation. Synthetic speech can contain mistakes, mispronunciations or unexpected sounds, so check it before you rely on it or publish it. We are not responsible for how you or anyone else uses generated audio."]],
      },
      {
        id: "liability",
        title: "Limitation of liability",
        blocks: [["p", `To the fullest extent the law allows, ${esc(c.legalName)} and its owners, staff and suppliers are not liable for indirect, incidental, special, consequential or punitive damages, or for lost profits, revenue, data or goodwill, arising from your use of the Service. Our total liability for any claim relating to the Service is limited to the amount you paid us for the Service in the 12 months before the claim arose. Nothing in these Terms excludes or limits liability that cannot be excluded or limited by law, including liability for fraud or for death or personal injury caused by negligence.`]],
      },
      {
        id: "indemnity",
        title: "Your responsibility for claims",
        blocks: [["p", "You agree to defend and compensate us against claims, losses and costs (including reasonable legal fees) arising from your breach of these Terms, your content or your use of the Service, including cloning a voice without permission or using generated audio unlawfully."]],
      },
      {
        id: "privacy",
        title: "Privacy",
        blocks: [["p", "Our <a href=\"/privacy\">Privacy Policy</a> explains how we handle your information and forms part of these Terms."]],
      },
      {
        id: "changes",
        title: "Changes to these Terms",
        blocks: [["p", "We may update these Terms. We will change the “Last updated” date and, for significant changes, tell you on the website before they take effect. If you keep using the Service after changes take effect, you accept them. If you do not agree, stop using the Service and delete your account."]],
      },
      {
        id: "law",
        title: "Governing law and disputes",
        blocks: [["p", `These Terms are governed by ${law}, without regard to conflict-of-law rules. Please contact us first at ${mail} and we will try to resolve any problem informally. If we cannot, the courts of that country have jurisdiction, unless mandatory consumer-protection law gives you the right to bring a claim where you live.`]],
      },
      {
        id: "general",
        title: "General",
        blocks: [["p", "These Terms and the Privacy Policy are the entire agreement between you and us about the Service. If part of them is found unenforceable, the rest stays in force. If we do not enforce a right, we have not given it up. You may not transfer your rights under these Terms; we may transfer ours as part of a transfer of the business."]],
      },
      {
        id: "contact",
        title: "Contact us",
        blocks: [["p", `Questions about these Terms: ${mail}.${c.country ? ` ${esc(c.legalName)}, ${esc(c.country)}.` : ""}`]],
      },
    ],
  };
}

module.exports = { privacy, terms, esc };
