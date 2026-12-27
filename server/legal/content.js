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

const { TOKENS: F } = require("../utils/facts");
const { CLOUD } = require("../utils/config"); // prices and limits: the same numbers the server enforces and the pages show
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
              "You sign in with a link we email you, with Google, or with a password you set. We keep your name, email address, your Google account ID if you use Google, and the date your plan ends.",
              "You can try Text to Speech without an account. We then count your tries with a random code in a cookie and a one-way code made from your IP address: never what you typed, never the audio.",
              "With the private tools, what you type, the audio you upload and the voices you create are processed in your browser and are not sent to our servers.",
              "With the cloud tools (Cloud Text to Speech and Cloud Voice Cloning), which you choose separately, the text you ask them to speak, and for cloud cloning your voice sample and a consent recording, are sent through our server to our cloud speech provider to make the audio. We don’t keep that text or audio.",
              "Voices you clone are saved only in your own browser, and the Voice Enhancer cleans up your recordings on your device too: we only count how many times you use it.",
              "We do not sell your information, show advertising, or use your information to train AI models.",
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
          ["p", "When you first sign in we create an account record containing a random internal ID, your email address, your name, your Google account ID (if you use Google), how you first signed in (Google or an emailed link), the date you joined, the time you last signed in, the date your plan ends (if you have one), if you subscribe your Stripe customer and subscription references, which plan you chose (monthly or yearly), whether the subscription is active, set to end or ended, and the date it next renews, whether you came through an affiliate\u2019s link or coupon code (and which affiliate, by their account ID, and when), the date a ban was applied if the owner has banned the account, how many free text-to-speech characters you have used this week (see the Terms), and whether you have switched off update emails. When the owner of the service activates, continues or ends a plan we also keep a record of that action: which account, what was done, who did it and when."],
          ["h3", "Signing in by email"],
          ["p", "If you ask for a sign-in link, we keep your email address, a one-way hash of the link (never the link itself), when it was asked for and when it stops working (15 minutes later), and a keyed one-way code made from the IP address that asked, which we use only to stop one network from asking for links without end. These records are deleted after two days. The first time you use a link we create an account record for that address. If you set a password, we store only a salted, one-way hash of it (scrypt): we cannot read it. To slow down guessing we keep, per email address, how many wrong passwords were tried recently and when."],
          ["h3", "Trying without an account"],
          ["p", "You can make a few short voiceovers a day without signing in. To count them, your browser gets a cookie (kuku_g) holding a random code, and we store that code, a keyed one-way code made from your IP address (so that clearing cookies does not reset the count), the time and the number of characters. We do not store the IP address itself, the text or the audio, and these rows are deleted after two days. What you typed and the voice you chose are kept in your own browser, so that they are still there after you sign in."],
          ["h3", "The first-visit question"],
          ["p", "The first time you open the Studio we ask what you are making (for example a YouTube video or a podcast). If you answer, we keep the answer on your account and use it to choose a starting script and voices. You can skip it."],
          ["h3", "Sign-in sessions"],
          ["p", "To keep you signed in, your browser holds a session cookie. On our server we store only a one-way hash of the session token, the account it belongs to and when it expires (30 days after you sign in). A separate short-lived cookie is used during the sign-in itself, to protect it from forgery."],
          ["h3", "Update emails"],
          ["p", "After you sign in, the owner of the service may send occasional update emails about the service itself, such as new features and changes. Every one has an unsubscribe link, and you can switch them off at any time in your Account. To do this we keep a personal unsubscribe code for you, whether you have opted out, and a record of which update emails were sent to you and whether they were delivered."],
          ["h3", "Usage on your Account page"],
          ["p", "To show you your usage on the Account page, your browser tells us each time you finish a generation: the time, how many characters it had and how long the audio is. We do not receive the text or the audio."],
          ["h3", "Voice Enhancer usage"],
          ["p", "The Voice Enhancer is free and unlimited. If you are signed in, we record each time you start the enhancer, so that your Account page can show how much you have enhanced: the time, how long the audio was, and whether you started it in the Voice Enhancer or in the Voice Editor. We never receive the audio itself."],
          ["h3", "Private voice cloning"],
          ["p", "When you clone a voice with Private Voice Cloning, the recording is processed on your own device: the words in it are worked out there, and the voice is made there. If you choose to record your voice on the page, your browser asks for the microphone first, and that recording stays on your device too. We do not receive the recording, the words or the voice."],
          ["h3", "Product events"],
          ["p", "To see which parts of the site work and which do not, your browser sends us a short record when certain things happen: a page opens, a generation finishes, a file is downloaded, an upgrade offer is shown or pressed, a checkout starts. Each record holds the name of the event, the time, the page, and a few figures such as the number of characters, the voice’s ID and the plan. It never holds the text you typed or any audio. If you are signed in, the record is linked to your account. If you are not, it is linked to a code worked out from your IP address and browser type together with a secret that changes every day: that lets us count a visitor for one day without storing the IP address and without placing anything on your device. Payments and cancellations are recorded the same way by our server when Stripe confirms them."],
          ["h3", "Cloud voices"],
          ["p", "When you use Cloud Text to Speech, the text is sent through our server to our cloud speech provider, which turns it into audio and sends the audio back to you. We do not store the text or the audio; we record the time and the number of characters, to apply your monthly allowance. When you clone a voice with Cloud Voice Cloning, you send us a voice sample, a recording of the speaker reading a consent phrase, the speaker’s full name, a name for the voice, its gender and its language. We pass these to the provider, which creates the voice, checks the consent recording against the sample and keeps the consent recording and the name as the record of consent. We keep the provider’s reference to the voice and the name, gender and language you gave it, so only you can use it. If you delete the voice, or your account, we ask the provider to delete it. We also send the provider a code that identifies your account to them without revealing who you are, so that it can limit misuse by one account."],
          ["h3", "Technical information"],
          ["p", "Like any website, the providers that host our site and database process technical information needed to deliver the service, such as your IP address, browser type and the time of each request. We also use your IP address briefly, in memory, to limit how many requests a single visitor can make, which protects the service from abuse. We do not use this information to build advertising or behavioural profiles."],
          ["h3", "What we do not collect"],
          [
            "ul",
            [
              "The text you type to be spoken.",
              "Audio files you upload to clone a voice, or any recording of your voice.",
              "The audio you generate, or the recordings you enhance with the Voice Enhancer, or the enhanced result.",
              "The “voice fingerprint” of a voice you clone.",
            ],
          ],
          ["p", `${c.name} runs the voice model inside your own browser, using your device’s processor and memory, so none of the above is sent to us.`],
          ["p", "<strong>Your last five generations.</strong> So that a reload does not lose your work, your browser keeps the last five voices you make (the audio files) in its own storage. They stay on your device and are never sent to us. They are removed when you sign out, delete your account or clear your browser’s site data, and the oldest is deleted when you make a sixth."],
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
          ["p", "Payments are handled by Stripe, Inc. and its affiliates (“Stripe”). When you subscribe you pay on Stripe’s secure checkout page: Stripe collects your card or other payment details, billing details and email address, and <strong>we never see or store them</strong>. Stripe then tells our server about each payment (the first one and every renewal) and about changes to your subscription, such as cancelling it, so your plan can switch on, renew or end automatically. We keep a record of each payment: its date, amount, currency, Stripe’s payment or invoice reference, the email address you paid with and the account it belongs to. Stripe is an independent controller of the information it collects to process your payment and handles it under its own privacy policy. If you email or message us, we also receive what you send us, such as your name and contact details."],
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
              "<strong>To manage plans</strong> — to switch on a plan when your payment is confirmed (or activate it by hand), to renew, continue or end a plan and let you cancel a subscription, to count Voice Enhancer runs for your Account page, and to count free text-to-speech characters against the weekly allowance.",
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
        id: "affiliate",
        title: "The affiliate program",
        blocks: [
          ["p", "If you activate an affiliate account we keep: the date and version of the Affiliate Terms you agreed to, the coupon code you chose and the link code we generated for you, a log of activity on the account (for example activation, your code, payout requests, and any request that looks like an attempt to change data), and the sales we have credited to you with the amounts, dates and the account that bought (shown to you only as a count and a total, never as a name). We keep your payout requests and the payouts we have made, which are protected by a signature so that changes made outside the Service can be detected."],
          ["p", "When someone visits through your link we count the visit once per visitor per day. To do this we set a cookie named kuku_v with a random value and keep only a keyed, one-way hash of it, never the cookie itself and never an IP address. The code from a link is remembered in the visitor\u2019s browser for 30 days (kuku_ref) so that the discount can be applied; only the code is kept."],
          ["p", "If you request a payout, the Service shows a ready-written email to us containing your name, email address, affiliate code, request reference and amount; we also record the request, and, if email is set up, send it to the owner. If we ban an email address for breaking the Affiliate Terms, we keep that address on a block list so that it cannot return. You cannot delete an account that still has unpaid affiliate earnings until they have been paid out."],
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
          ["Stripe", "Takes card and other payments for plans", "The payment details, billing details and email address you enter on Stripe’s checkout page. We receive only confirmations: the date, amount, currency, a payment or invoice reference, your email and the state of your subscription. See Stripe’s Privacy Policy."],
          ["Email delivery provider (for example Gmail or Brevo)", "Delivers the sign-in links and the update emails", "Your name, your email address and the message we send you."],
                ["jsDelivr (cdn.jsdelivr.net)", "Delivers the ONNX Runtime library used by the voice engine", "Your IP address and browser details when the Studio loads."],
                ["Hugging Face (huggingface.co)", "Hosts the voice model, the voice files and the voice samples downloaded into your browser", "Your IP address and browser details when the voice model, a voice file or a voice sample downloads."],
                ["Our cloud speech provider", "Makes the audio for Cloud Text to Speech, and creates and stores voices made with Cloud Voice Cloning", "Only when you use a cloud tool: the text to be spoken; for cloud cloning, the voice sample, the consent recording and the speaker’s full name; and a code that identifies your account to it without your name or email. It acts on our instructions to provide the service. Its servers may be outside your country, including in the United States."],
                ["Google Analytics (Google)", "Measures how the website is used: which pages are visited, how people arrive and roughly where they are", "Your IP address, browser and device details, the pages you view and a random identifier stored in a cookie. Never what you type or the audio you make. See Google’s Privacy Policy and how Google uses information from sites that use its services."],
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
                ["kuku_ml", "Cookie (HTTP-only, secure)", "Lets the browser that asked for a sign-in link use it straight away", "15 minutes"],
                ["kuku_g", "Cookie (HTTP-only, secure)", "Counts the voiceovers made without an account (a random code, signed so it cannot be altered)", "30 days"],
                ["kuku_draft, kuku_guest_dl (localStorage)", "Browser storage", "Without an account: the text you typed and the voice you chose (so signing in does not lose them), and which file formats you have downloaded", "The draft: one day. The rest: until you clear site data"],
                ["kuku_ev:… (localStorage), kuku_entry (sessionStorage)", "Browser storage", "Makes sure a once-only event (your first played voiceover, reaching a weekly limit) is reported once, and remembers which page your visit started on", "Until you clear site data; kuku_entry until you close the tab"],
                ["kuku_v", "Cookie (HTTP-only)", "Counts a visit through an affiliate link once per visitor per day (only a keyed hash of it is stored)", "Up to 6 months"],
                ["kuku_ref, kuku_ref_click (localStorage)", "Browser storage", "Remembers the affiliate link you came through, so your discount can be applied, and that the visit was already counted today", "30 days, or until you subscribe or clear site data"],
                ["kuku-voices", "Browser storage (IndexedDB)", "Your cloned voices", "Until you delete them or clear site data"],
                ["kuku-results", "Browser storage (IndexedDB)", "Your last five generations (the audio), so a reload does not lose them", "Until you sign out, delete your account, clear site data, or make a sixth generation (the oldest goes first)."],
                ["Cache Storage (voice model)", "Browser storage (Cache)", "The voice model for the fast built-in voices, downloaded once from Hugging Face so it does not have to be downloaded again", "Until you clear site data in your browser."],
                ["kuku_my_voices_v1:<your account> (localStorage)", "Browser storage", "The short list of voices you added to your studio from the Voice Library (just their ids)", "Until you remove them, delete your account or clear site data."],
                ["kuku-models-v1", "Browser storage (Cache)", "The main voice engine, the voice cloning files and the speech recogniser, downloaded once from Hugging Face so they do not have to be downloaded again", "Until you clear site data"],
                ["kuku-phonon-voices-v1, kuku-voice-samples-v1", "Browser storage (Cache)", "The files of voices you used and the samples you listened to, downloaded once from Hugging Face so they do not have to be downloaded again", "Until you clear site data in your browser."],
                ["kuku-engine-v1", "Browser storage (Cache)", "Voice model files, so they load faster", "Until you clear site data"],
                ["kuku-enhancer-v1", "Browser storage (Cache)", "The Voice Enhancer’s files, so they load faster", "Until you clear site data"],
                ["kuku-editor (IndexedDB), kuku_ed_last (localStorage)", "Browser storage", "Your Voice Editor projects and the audio in them, and which project you opened last", "Until you delete the project or clear site data"],
                ["kuku_main_voices_v1, kuku_my_cloud_voices_v1, kuku_cloud_clones_v1 (localStorage)", "Browser storage", "That the starting voices were added to your studio, the cloud voices you added, and a short list of your cloud-cloned voices so the page can show them at once", "Until you clear site data"],
                ["kuku_in (localStorage)", "Browser storage", "Whether this browser was signed in last time, so the page can show the right buttons straight away", "Until you sign out or clear site data"],
                ["kuku_offer_snooze, kuku_offer_code (sessionStorage)", "Browser storage", "That you closed an offer, so it is not shown again straight away, and a discount code you chose to use", "Until you close the tab"],
                ["kuku_after_login, kuku_exp_before (sessionStorage)", "Browser storage", "The page you wanted before signing in, and when your plan ended before a payment, so the page can tell when the new period has started", "Until it is used, or until you close the tab"],
                ["_ga, _ga_<id>", "Cookie (Google Analytics)", "Tells Google Analytics that two visits come from the same browser, so we can count visitors and see how the website is used", "Up to 2 years"],
              ],
            },
          ],
          ["p", "Everything in this table except the Google Analytics cookies is strictly necessary for the service to work. The Google Analytics cookies are analytics cookies. We do not use advertising cookies."],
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
              "<strong>Voice Enhancer usage records</strong> (time, length and which tool only) — kept so your Account page can show how much you have enhanced, and removed with your account.",
              "<strong>Usage records</strong> (time, number of characters and length of audio only) — kept to show your usage, and removed with your account.",
              "<strong>Payment records</strong> (date, amount, currency, Stripe’s payment or invoice reference and the email you paid with) — kept for our accounting records for as long as the law requires. If you delete your account, the link to you (your account ID and email) is removed from the record; the amount and date stay.",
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
          ["p", `Depending on where you live (for example the European Economic Area, the United Kingdom or California) you may have further rights, including to object to or restrict processing, to data portability, and to complain to your local data protection authority. To use any right, email ${mail}. We will respond within 30 days. We may need to confirm that you own the account before acting on a request.`],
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
          ["p", `${c.name} is a web studio. Today it offers <strong>Text to Speech</strong> (turning text you write into spoken audio), <strong>Voice Cloning</strong> (creating a reusable digital voice from a sample you provide) the <strong>Voice Enhancer</strong> (cleaning up a recording: removing noise and echo, evening out the volume and setting its loudness) the <strong>Voice Editor</strong> (a multitrack editor for arranging, trimming, enhancing and exporting audio; free to open; enhancing inside it is free and unlimited, while generating uses the allowances below), and, with a plan, <strong>Cloud Text to Speech</strong> and <strong>Cloud Voice Cloning</strong> (premium voices made by our cloud speech provider). Other tools we may mention (Thumbnail Generator and Script Writer) are not available, and may change or may never launch.`],
          ["p", "<strong>Private and cloud tools.</strong> The private tools (Private Text to Speech, Private Voice Cloning, the Voice Enhancer and the Voice Editor) run in your browser. The cloud tools send the text you ask them to speak, and for Cloud Voice Cloning your voice sample and consent recording, to our cloud speech provider, which makes the audio or the voice and returns it to you. Nothing is sent to it until you press the button in a cloud tool."],
          ["p", "The voice engine and the Voice Enhancer run in your browser. The first time you use them, your browser downloads the model and keeps it for later visits. Generating speech or enhancing audio uses your device’s processor, memory, storage and internet data. You are responsible for any data charges, and speed and quality depend on your device."],
          ["p", "For your convenience your browser keeps your last five generations in its own storage, so a reload does not lose them. We never receive them and cannot recover them: if you sign out, clear your browser’s data, or make a sixth generation, the oldest is gone, so download anything you want to keep."],
        ],
      },
      {
        id: "account",
        title: "Your account",
        blocks: [
          [
            "ul",
            [
              "You sign in with a link we email you, with Google, or with a password you set. Keep access to your email and your Google account secure, and keep your password to yourself.",
              "You can try Text to Speech without an account, within a small daily allowance that we may change or end.",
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
          ["p", `You can use the Studio with a free account, within the free allowance described below; a plan is not required. The Basic plan is a subscription costing <strong>${esc(c.price)}</strong> a month, or <strong>${esc(c.priceYearly)}</strong> a year (shown on the checkout page as “Basic plan” and “Basic plan (yearly)”). The Pro plan costs <strong>${esc(c.pricePro)}</strong> a month, or <strong>${esc(c.priceProYearly)}</strong> a year (“Pro plan” and “Pro plan (yearly)”). Both include private text to speech and private voice cloning with no limit on the number of generations, subject to the fair-use rule and the per-generation limit below, and a monthly allowance of cloud characters: <strong>${F.CLOUD_BASIC}</strong> a month on Basic and <strong>${F.CLOUD_PRO}</strong> a month on Pro. The Voice Enhancer is free for everyone, with or without a plan. The price shown when you subscribe applies to the period you choose.`],
          [
            "ul",
            [
              "<strong>How you pay.</strong> You pay for a plan by card, or another method Stripe offers where you live, on Stripe’s secure checkout page. Stripe processes the payment; this website never sees or stores your payment details. The price is shown before you pay, and is charged in US dollars.",
              `<strong>Free allowance.</strong> Without a plan, every account can generate Text to Speech as often as it likes, up to ${F.FREE_CHARS} characters a week in all. The week runs from Monday 00:00 UTC; unused characters do not carry over. A generation that fails or that you cancel is not counted. It includes voice cloning: speaking with a cloned voice uses the same characters. It is offered at our discretion and we may change or end it.`,
              "<strong>Activation.</strong> Your plan switches on automatically as soon as Stripe confirms your first payment, which is usually within seconds. If it does not, contact us with the email you paid with and we will activate it by hand. Your plan period starts when it is activated and ends on the same date the next month (or the next year, if you chose yearly): for example, a plan bought on 4 December runs until 4 January. Where the next month has no such date, it ends on that month’s last day.",
              "<strong>Automatic renewal and cancellation.</strong> The Basic plan renews automatically at the end of each month (or year) and we charge your payment method the price shown at checkout, until you cancel. You can cancel at any time from the Account page. Cancelling stops future renewals, and you keep your plan until the end of the period you have already paid for. We do not refund a period that has already started, unless the law says otherwise. If a renewal payment fails, Stripe will try again for a while and may email you; if it cannot be collected, the subscription ends. If we change the price, we will tell you before it applies to you, and you can cancel before then.",
              `<strong>When a plan ends.</strong> If you have cancelled (or a renewal cannot be collected), unlimited generation stops at the end of the period you have paid for and your account goes back to the free allowance of ${F.FREE_CHARS} characters a week. Voices saved in your browser stay there and can still be used within that allowance. Unlimited generation returns when you subscribe again (or we continue your plan).`,
              `<strong>Cloud characters.</strong> Every character of text spoken by a cloud voice, or by a voice cloned with Cloud Voice Cloning, counts once against your plan’s monthly allowance (Basic ${F.CLOUD_BASIC}, Pro ${F.CLOUD_PRO}); the count we show you is the one that applies. The allowance renews on the 1st of each calendar month (UTC), also on a yearly plan, and unused characters do not carry over. A request that fails is not counted. Without a plan, the cloud voices can be listened to but not used. Your plan can keep up to ${CLOUD.clones.basic} (Basic) or ${CLOUD.clones.pro} (Pro) cloud-cloned voices; when your plan ends they stay in your account, unused, and you can delete them at any time. Deleting your account deletes them at the provider too.`,
              `<strong>Cloud voice cloning and consent.</strong> You may only clone a voice in the cloud if it is your own voice or the speaker has clearly agreed. The speaker must read a consent phrase aloud; that recording is checked against the sample and kept by our cloud speech provider as the record of consent.`,
              `<strong>Voice Enhancer.</strong> The Voice Enhancer is free and unlimited, with or without a plan: enhance as many recordings as you like. Each can be up to ${F.ENH_MIN} minutes long with an account (in the Voice Enhancer or the Voice Editor), and up to ${F.GUEST_ENH} minutes without one. Enhancing happens on your device and the result is not stored by us, so download it when it is ready.`,
              `<strong>Limits.</strong> A single generation can contain up to ${F.MAX_CHARS} characters with a plan (on the free account, up to ${F.FREE_CHARS} characters a week in all). We may adjust limits to keep the Service reliable.`,
              "<strong>Coupon codes and referral links.</strong> A coupon code or a referral link can reduce the price of your <em>first</em> payment: US$2.00 off the monthly plan or US$10.00 off the yearly plan. It is for new subscribers only, one per customer, cannot be combined with another offer, has no cash value, and does not change the price of renewals. You cannot use your own affiliate code. We may refuse or withdraw a code that is misused.",
              "<strong>Sales.</strong> From time to time we may offer the Basic plan at a sale price. The site and the checkout show the sale price, how long it lasts (your first payment, a number of months, or every payment while you stay subscribed) and, where there is one, the date the sale ends. The sale price is what you are charged; when it stops applying, you pay the regular price shown when you subscribed. A sale does not combine with a coupon code; with a referral link or code you get whichever discount is bigger. Ending a sale does not change the price of anyone who already bought at it.",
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
              "create more than one account to get more free characters or more Voice Enhancer runs.",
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
        id: "cloning",
        title: "Voice cloning and consent",
        blocks: [
          [
            "ul",
            [
              "Only clone a voice that is <strong>your own</strong>, or when the speaker has given you clear, informed permission for the cloning <em>and</em> for the way you will use the result. You confirm this each time you tick the consent box.",
              "One of the voice models we use (Kyutai Pocket TTS) is licensed on the condition that it is not used to clone or impersonate anyone without explicit and lawful consent, to deceive people (for example fake news, fraudulent calls, or presenting generated audio as a genuine recording of a real person or event), or to create unlawful, harmful, abusive, hateful or privacy-invasive content. We apply the same conditions to every voice and every clone on this website, and you must follow them.",
              "Never use a cloned voice to mislead people into believing a real person said something they did not, to commit fraud or harassment, or to get past voice-based security.",
              "Where the law or a platform’s rules require it, tell your audience that audio is AI-generated.",
              "You are responsible for complying with laws on privacy, personality and publicity rights, consent and AI-generated media.",
              "We do not listen to your samples and cannot verify consent, so responsibility for it is yours. We may suspend accounts that misuse voice cloning.",
            ],
          ],
        ],
      },
      {
        id: "content",
        title: "Your content and generated audio",
        blocks: [
          ["p", "With the private tools, your text, recordings and generated audio are processed in your browser and are not sent to us. With the cloud tools, the text (and, for cloud voice cloning, the recordings) is sent through our server to our cloud speech provider to make the audio, and we do not keep it. We claim no rights in your text, recordings or audio. As between you and us, you own what you create, to the extent the law allows, and you are responsible for it and for how you use it."],
          ["p", "The voice model and speech engine are made by third parties and are provided under their own licences. Who made them, and under which licences, is on our <a href=\"/credits\">Credits</a> page. You must use the Service and its output consistently with those licences, which may place limits on how generated audio can be used."],
        ],
      },
      {
        id: "ip",
        title: "Our intellectual property",
        blocks: [["p", `The ${c.name} name, logo, website design and our own code belong to us or our licensors. The Service also includes open-source and third-party components that remain under their own licences (see <a href="/credits">Credits</a>). We give you a personal, non-exclusive, non-transferable, revocable licence to use the Service while your plan is active and in line with these Terms. All other rights are reserved.`]],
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
        id: "affiliate",
        title: "The affiliate program",
        blocks: [["p", "If you join the affiliate program, the <a href=\"/affiliate-terms\">Affiliate Terms</a> apply as well as these Terms. If they conflict about the program, the Affiliate Terms win."]],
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


function affiliateTerms(c) {
  const mail = c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "the contact address shown on our website";
  const law = c.country ? `the laws of ${esc(c.country)}` : `the laws of the country in which ${esc(c.legalName)} is established`;
  return {
    title: "Affiliate Terms",
    description: `The rules of the ${c.name} affiliate program: how commissions are earned, how payouts work, and what is not allowed.`,
    intro: `These Affiliate Terms (“Affiliate Terms”) apply to you if you activate an affiliate account on ${c.name} (the “Service”), operated by ${esc(c.legalName)}. They are in addition to our <a href="/terms">Terms &amp; Conditions</a> and <a href="/privacy">Privacy Policy</a>. By pressing the button that activates your affiliate account you agree to them. If you do not agree, do not activate it.`,
    sections: [
      { id: "program", title: "The program", blocks: [
        ["p", "As an affiliate you get a personal <strong>coupon code</strong> and a personal <strong>link</strong>. When a new subscriber pays for a plan using your code or your link, you earn a <strong>commission of US$2.00</strong> for that sale. The new subscriber gets a discount on their <strong>first payment only</strong>: <strong>US$2.00 off</strong> a first monthly payment or <strong>US$10.00 off</strong> a first yearly payment. If a sale is on and it gives a bigger discount, the buyer gets the sale price instead; the sale still counts as your referral. Renewals are at the normal price."],
        ["p", "Amounts, rules and discounts may change for future sales (see “Changes”). The program is free to join and you have no obligation to promote us."],
      ] },
      { id: "joining", title: "Joining", blocks: [["ul", [
        "You must be at least 18 years old, or the age of majority where you live, and able to enter into a binding contract.",
        "You need an account on the Service. You may have <strong>one</strong> affiliate account. It is personal: do not share, sell or transfer it.",
        "You must follow the law wherever you promote us, including advertising and consumer rules. <strong>You must clearly disclose</strong> that you earn a commission when you share your code or link (for example “affiliate link” or “I earn a commission”).",
      ]]] },
      { id: "codes", title: "Your code and link", blocks: [["ul", [
        "You choose your coupon code. It is unique to you and nobody else can have the same one. You can delete it from your dashboard at any time: it stops working at once, it can never be used by anyone again, and you can then choose a new code. Your personal link stays the same, and sales already made still count.",
        "Your link is generated by us and is also unique to you. Do not alter it, disguise it or build your own variations of it.",
        "Your code must not impersonate or be confusable with us or another brand, and must not be offensive or misleading. We may remove or replace a code that is.",
      ]]] },
      { id: "earning", title: "What earns a commission", blocks: [
        ["p", "A commission is earned only when a <strong>new subscriber’s first payment</strong> through your code or link has been successfully collected and confirmed by our payment provider. Visits, clicks and sign-ups earn nothing by themselves."],
        ["p", "<strong>No commission is earned</strong> on: your own purchases, or purchases made by accounts you control or that were created or encouraged to claim a commission (including other email addresses of the same person); someone who has paid before; free use; payments that are refunded, reversed, disputed or found to be fraudulent; or orders we cancel. If a payment you were credited for is later refunded or reversed, the commission is taken back, including from future payouts."],
        ["p", "We decide in good faith whether a sale qualifies. A commission only becomes payable after a short holding period (currently 7 days) so that refunds can be dealt with."],
      ] },
      { id: "sixmonth", title: "The 6-month program", blocks: [
        ["p", "If you make <strong>50 or more qualifying sales in one calendar month</strong> (counted in UTC, from the 1st to the last day of the month), you are moved to the <strong>6-month program</strong> automatically. A qualifying sale is a new subscriber’s first payment through your code or link that meets the rules above. The count starts again on the 1st of every month, so any month can be the one."],
        ["p", "On the 6-month program you also earn <strong>US$2.00 for each month that a customer you referred keeps paying</strong>, for up to 6 months counting from that customer’s first payment. The first payment is month 1, so a customer who pays for six months earns you US$12.00 in total. If a customer cancels, their payments stop and no further months are earned for them: for example, a customer who cancels after paying for 3 months earns you US$6.00. Months already earned stay yours."],
        ["ul", [
          "A month counts when the customer’s monthly renewal payment has been collected and confirmed by our payment provider, and has not been refunded or reversed. A yearly plan is one payment, so it earns the US$2.00 sale commission only.",
          "Once you are on the 6-month program, it applies to every renewal of a customer you referred that falls within that customer’s first 6 months, including customers who joined before you moved up.",
          "The same rules apply as for any sale: no commission on your own purchases, the holding period, the minimum payout, and the right to take back what was refunded. Sales that are refunded or reversed do not count towards the 50.",
          "We may check your sales before or after moving you to the program, and remove you from it if the sales that qualified you break these Affiliate Terms. We may change or end the program for future payments, as set out under “Changes”.",
        ]],
      ] },
      { id: "records", title: "Your dashboard and our records", blocks: [
        ["p", "Your dashboard shows clicks, buyers, sales and earnings. Click counts are for information only: they never earn money. The figures come from our records, which are protected against alteration. We may correct a figure that is wrong. If you think a figure is wrong, contact us and we will look into it. Our records are final unless there is a clear mistake."],
      ] },
      { id: "payouts", title: "Payouts", blocks: [["ul", [
        "The minimum payout is <strong>US$20.00</strong> of payable earnings. You cannot ask for a payout before reaching it. Payable earnings are commissions that have passed the holding period and have not yet been paid.",
        "When you are eligible, the dashboard lets you request a payout. This records a request with a reference and shows a ready-written email to us, which includes your email address, code and reference so that we can find you. You may need to confirm your details with us.",
        "We pay in US dollars, by a method we agree with you. You must give accurate details. Fees charged by a payment method may be deducted. You are responsible for any taxes on what you earn.",
        "We may delay a payout while we check a sale, a refund or suspected misuse, or to confirm your identity.",
        "When we have paid you, the amount moves from “payable” to “paid” on your dashboard.",
      ]]] },
      { id: "prohibited", title: "What is not allowed", blocks: [
        ["p", "<strong>Tampering with the affiliate program or its data will result in the permanent ban of your email address and the loss of all unpaid commissions.</strong> That includes trying to change, forge, inflate or bypass your figures, codes, links, requests or payments; sending altered or invented requests to the Service; trying to see or change another person’s data; or helping anyone else do so."],
        ["ul", [
          "Buying through your own code or link, or through accounts you control, to earn a commission or a discount.",
          "Fake accounts, bots, scripts, click farms, paid or automated visits, or any other way of creating false clicks or sales.",
          "Spam, misleading or exaggerated claims about the Service or about what people can earn, or promotion that is unlawful or abusive.",
          "Bidding on our name or brand in advertising, or making your promotion look like it comes from us.",
          "Offering money or rewards for purchases in a way that breaks the rules of the platform you use or the law.",
        ]],
      ] },
      { id: "safeguards", title: "Monitoring and automatic safeguards", blocks: [
        ["p", "We keep a record of activity on affiliate accounts (for example activation, the code you chose, payout requests and any request that looks like an attempt to change data). Automatic safeguards may <strong>pause</strong> your affiliate account if they detect signs of tampering: while it is paused you earn nothing new and cannot request a payout until we have looked at it. A pause is not a ban; we decide that. We may contact you to ask questions."],
      ] },
      { id: "ending", title: "Suspension and ending", blocks: [
        ["p", "You can stop being an affiliate at any time. We can suspend or end your affiliate account, or the program, at any time. If it ends for any reason other than a breach of these Affiliate Terms, we will pay the earnings that are payable and have reached the minimum. If you breach them, unpaid commissions are forfeited and we may ban your email address."],
      ] },
      { id: "changes", title: "Changes", blocks: [
        ["p", "We may change the commission, the discount, the holding period, the minimum payout or these Affiliate Terms, or end the program. Changes apply to future sales and are shown on the affiliate page; the date above shows the latest version. If you keep using the program after a change, you accept it."],
      ] },
      { id: "relationship", title: "Your relationship with us", blocks: [
        ["p", `You are an independent promoter, not an employee, partner or agent of ${esc(c.legalName)}. You have no authority to make promises on our behalf, and you must not say or suggest that we endorse you. We do not guarantee that you will earn anything.`],
      ] },
      { id: "data", title: "Your information", blocks: [
        ["p", "What we record about the program, and who it is shared with, is described in the <a href=\"/privacy\">Privacy Policy</a>."],
      ] },
      { id: "liability", title: "Liability and law", blocks: [
        ["p", `To the extent the law allows, we are not liable for lost earnings or indirect losses connected with the program, and our total liability to you is limited to the earnings that are payable to you. Nothing here limits liability that cannot be limited by law. These Affiliate Terms are governed by ${law}, as set out in the Terms &amp; Conditions.`],
      ] },
      { id: "contact", title: "Contact", blocks: [["p", `Questions about the program: ${mail}.`]] },
    ],
  };
}

function credits(c) {
  const a = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
  return {
    title: "Credits and licences",
    description: `The open models, voices and software behind ${c.name}, who made them, and the licences they are shared under.`,
    intro: `${c.name} is built on the work of others, who shared it openly. This page says who made what, under which licence, and what we changed. Crediting someone does not mean they endorse ${c.name}.`,
    sections: [
      { id: "neutts", title: "Private voices and voice cloning: NeuTTS", blocks: [
        ["p", `Private Voice Cloning and most of the private voices use <strong>NeuTTS Mini 1</strong>, a text-to-speech model made by <strong>Neuphonic</strong>. It is \xa9 Neuphonic Limited and shared under the <a href="/assets/vendor/neutts-2.0.1/LICENSE.txt">NeuTTS Open License 1.1</a>. Source: ${a("https://huggingface.co/neuphonic/neutts-mini-1", "huggingface.co/neuphonic/neutts-mini-1")}. The parts it is built from, and their licences, are listed in <a href="/assets/vendor/neutts-2.0.1/THIRD_PARTY_NOTICES.txt">its notices</a>.`],
        ["p", "<strong>What we changed:</strong> we built the engine to run inside a web browser and left out the Chinese and Japanese dictionaries. The model files are Neuphonic’s own, unchanged."],
        ["p", `The words in a recording are worked out by <strong>Whisper</strong> (OpenAI, MIT licence), run by ${a("https://github.com/ggml-org/whisper.cpp", "whisper.cpp")} (MIT licence; <a href="/assets/vendor/whisper-1.9.6/LICENSE.txt">licence text</a>).`],
      ] },
      { id: "open-voices", title: "The people behind the open voices", blocks: [
        ["p", `<strong>Studio voices.</strong> KUKU Labs supplies the recordings and transcripts for this collection. The browser uses them to prepare the selected voice locally. Studio display names are aliases.`],
        ["p", `<strong>Donated voices.</strong> Many of the English voices are made from recordings that volunteers gave to the ${a("https://huggingface.co/kyutai/tts-voices", "Unmute voice donation project")} run by Kyutai, released under CC0 1.0. The names in the library are ours, not the speakers’. We cut and levelled the recordings and made a voice from each.`],
        ["p", `<strong>NeuTTS voices.</strong> The voices Neuphonic supplies in French, German, Spanish, Portuguese, Italian and Korean come from ${a("https://huggingface.co/datasets/google/fleurs", "FLEURS")} (Google, ${a("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0")}), with transcripts from FLoRes (Meta, ${a("https://creativecommons.org/licenses/by-sa/4.0/", "CC BY-SA 4.0")}). Two English voices come from Mozilla Common Voice (CC0 1.0). We converted them to the format the engine reads and gave them names.`],
      ] },
      { id: "kyutai", title: "Older clones and the classic voices: Kyutai Pocket TTS", blocks: [
        ["p", `Voices cloned before December 2026 and the classic voices use <strong>Pocket TTS</strong>, a text-to-speech model made by <strong>Kyutai</strong>. The models are \xa9 Kyutai and are shared under the ${a("https://creativecommons.org/licenses/by/4.0/", "Creative Commons Attribution 4.0 International licence (CC BY 4.0)")}. Source: ${a("https://huggingface.co/kyutai/pocket-tts", "huggingface.co/kyutai/pocket-tts")}.`],
        ["p", "<strong>What we changed:</strong> the model files used on this website are converted copies. They were converted to the ONNX format and compressed (8-bit quantisation) with community tools, so that they can run inside your browser. We have not retrained the models."],
        ["p", `The conversions and the tools they come from are ${a("https://github.com/KevinAHM/pocket-tts-onnx-export", "KevinAHM’s pocket-tts-onnx-export")} (Apache License 2.0). The models’ own terms of use also apply: they must not be used for voice impersonation or cloning without explicit and lawful consent, or to deceive people (see ${a("https://huggingface.co/kyutai/pocket-tts", "Kyutai’s prohibited-use conditions")}). Our <a href="/terms">Terms</a> require the same of you.`],
      ] },
      { id: "phonon", title: "The Phonon voices: Phonon and Gradium", blocks: [
        ["p", `The Phonon voices in the Voice Library are generated with <strong>Phonon</strong>, made by <strong>Gradium</strong>, using the model ${a("https://huggingface.co/gradium/phonon-31m-en", "gradium/phonon-31m-en")} (Apache License 2.0). The Phonon runtime (phonon-tts) is shared under the Apache License 2.0 or the MIT licence; its licence texts and notice are served with it at <a href="/assets/vendor/phonon-0.4.0/NOTICE.txt">/assets/vendor/phonon-0.4.0/NOTICE.txt</a>. The voice list and the sample recordings are Gradium’s ${a("https://huggingface.co/gradium/phonon-voices", "gradium/phonon-voices")} (Apache License 2.0). We show them unchanged apart from the layout.`],
      ] },
      { id: "enhancer", title: "The Voice Enhancer: DeepFilterNet", blocks: [
        ["p", `The Voice Enhancer removes background noise with ${a("https://github.com/Rikorose/DeepFilterNet", "DeepFilterNet 3")} (Hendrik Schröter and others), shared under the Apache License 2.0 or the MIT licence. Its licence texts are served with the model files at <a href="/assets/models/dfn3/LICENSE-APACHE">/assets/models/dfn3/</a>.`],
      ] },
      { id: "software", title: "Software and hosting", blocks: [["ul", [
        `${a("https://onnxruntime.ai/", "ONNX Runtime Web")} (Microsoft, MIT licence) runs the models in your browser. It is delivered by ${a("https://www.jsdelivr.com/", "jsDelivr")}.`,
        `${a("https://github.com/google/sentencepiece", "SentencePiece")} (Google, Apache License 2.0) turns text into the pieces the model reads.`,
        `${a("https://github.com/shijinyu/lamejs", "lamejs")} (a JavaScript port of the LAME MP3 encoder, GNU LGPL 3.0) makes the MP3 downloads, in your browser. It is used unmodified as a separate file: <a href="/assets/vendor/lamejs-1.2.7/NOTICE.txt">/assets/vendor/lamejs-1.2.7/</a>.`,
        `${a("https://fonts.google.com/specimen/Hanken+Grotesk", "Hanken Grotesk")} (SIL Open Font License 1.1) is the typeface, served from this website.`,
        `${a("https://huggingface.co/", "Hugging Face")} hosts the model files and the voice samples that your browser downloads.`,
      ]]] },
      { id: "marks", title: "Names", blocks: [
        ["p", "Neuphonic, OpenAI, Mozilla, Meta, Kyutai, Gradium, Hugging Face, Microsoft, Google and the other names on this page belong to their owners and are used only to say whose work this is."],
      ] },
      { id: "contact", title: "Corrections", blocks: [
        ["p", c.email ? `If we have credited something wrongly or left something out, please tell us at <a href="mailto:${esc(c.email)}">${esc(c.email)}</a> and we will put it right.` : "If we have credited something wrongly or left something out, please tell us at the contact address shown on our website and we will put it right."],
      ] },
    ],
  };
}

module.exports = { privacy, terms, affiliateTerms, credits, esc };
