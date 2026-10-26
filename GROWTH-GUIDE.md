# KUKU Labs: getting found and getting customers

## 1. After you deploy: do these once (30 minutes)

### Google Search Console
1. **Sitemaps** (left menu): remove the old sitemap if one is listed, then add `sitemap.xml` and press Submit. It now lists 124 pages (before: 9).
2. **URL inspection** (top search bar): paste each address below, press **Request indexing**, one by one. Google allows about 10 a day, so start with these:
   - `https://kukulabs.online/text-to-speech`
   - `https://kukulabs.online/voice-cloning`
   - `https://kukulabs.online/voice-enhancer`
   - `https://kukulabs.online/voices`
   - `https://kukulabs.online/unlimited-text-to-speech`
   - `https://kukulabs.online/how-to-clone-a-voice`
   - `https://kukulabs.online/text-to-speech-for-youtube`
   - `https://kukulabs.online/remove-background-noise-from-audio`
   - `https://kukulabs.online/english-text-to-speech`
   - `https://kukulabs.online/pricing`
3. Check **Pages → Why pages aren't indexed** again in 1–2 weeks. "Discovered – currently not indexed" is normal for a new site; it shrinks as links to your site grow (section 2).

### Bing Webmaster Tools (this is how you reach ChatGPT, Copilot and DuckDuckGo)
ChatGPT search and Microsoft Copilot use Bing's index, and so do DuckDuckGo and many AI tools.
1. Go to <https://www.bing.com/webmasters>, sign in, choose **Import from Google Search Console** (one click, no verification needed).
2. Submit `https://kukulabs.online/sitemap.xml` there too.

### Already done in the code
- `robots.txt` explicitly welcomes Google, Bing, ChatGPT (GPTBot, OAI-SearchBot), Perplexity, Claude and Gemini (Google-Extended).
- `llms.txt` and `ai-catalog.json` give AI assistants a plain summary of what KUKU Labs is, its prices and its pages.
- Every page has structured data (what Google uses for rich results) and links to the others in plain HTML.

### Netlify setting you must check (security)
In Netlify → Site configuration → Environment variables, make sure **`AFFILIATE_SECRET`** is set to a long random value (64 random letters and numbers). Without it, the affiliate money records are signed with a key that is public in the code, so the tamper protection proves nothing. If it is already set, leave it as it is: changing it later makes every existing affiliate record look tampered with. Set it **once** and never change it.

## 2. Why only 1 page was indexed, and what moves the needle now

Your Search Console export (last 3 months): 26 clicks, 111 impressions, **all from people searching your name** ("kuku studio", "kukulab"). 21 of the 26 clicks came from Pakistan. Nobody has found you for "text to speech" yet, for two reasons:
1. The guide and voice pages existed but nothing linked to them and the sitemap left them out. **Fixed in this update.**
2. The site is new and almost no other website links to it. Google ranks pages by how much the rest of the web points at them. This is now your main job, and the client channels below double as links.

## 3. Where your customers are

Your product: **unlimited** text to speech for $10/month, voice cloning, a free enhancer, privacy (runs in the browser). The competition (ElevenLabs and others) charges per character. Lead with **"unlimited, flat $10"**.

| Who | Where to find them | What to say |
|---|---|---|
| **Faceless YouTube channel creators** (biggest market) | YouTube comments on "faceless channel" / "AI voiceover" tutorials, r/NewTubers, r/youtubers, r/PartneredYoutube, Facebook groups "Faceless YouTube Automation" | "Unlimited voiceovers for $10/month, no character limits" |
| **Pakistani and Indian creators** (your current audience) | YouTube Pakistan/India creator groups on Facebook and WhatsApp, Urdu/Hindi YouTube tutorials | Show a full workflow video: script → KUKU voice → video |
| **Fiverr / Upwork freelancers** selling voiceovers and video editing | Fiverr forum, freelancer Facebook groups | "Unlimited voiceovers = more gigs, fixed cost" |
| **Podcasters and course creators** | r/podcasting, r/elearning, r/Teachers | The free **Voice Enhancer**: clean audio for free |
| **People comparing tools** | AI tool directories (free listings) | Your listing *is* a backlink too |

### Free listings to submit this week (each one is a backlink Google trusts)
- There's An AI For That — <https://theresanaiforthat.com/submit/>
- Futurepedia — <https://www.futurepedia.io/submit-tool>
- Toolify — <https://www.toolify.ai/submit>
- AlternativeTo — add KUKU Labs as an **alternative to ElevenLabs, Murf and Speechify**
- Product Hunt — launch on a Tuesday–Thursday; ask friends to upvote in the first hours
- SaaSHub, Futuretools, AI Tool Hunt, TopAI.tools

### Content that brings people every month
- **YouTube Shorts / TikTok / Reels:** 15–30 second "type text → hear the voice" clips, one voice per clip, voice name in the title. Link in bio.
- **One tutorial video a week** on your own channel: "How to make a faceless YouTube video for free", "Best free AI voice for YouTube 2026". Put the link in the description.
- **Answer questions** on Reddit and Quora where someone asks for an ElevenLabs alternative or unlimited TTS. Be honest that it's your product.

### Use the affiliate program to recruit sellers
The 6-month program is your strongest offer to small YouTubers: *"Make 50 sales in a month and earn $2 every month for each customer, for 6 months."* Message 10 small creators a day (1k–20k subscribers) in the faceless/AI-tools niche and offer them a code. A creator whose audience pays $8 for the first month is an easy yes.

### Measure it
Every Monday, open Search Console → Performance → **Queries**. You want to see searches that are not your name ("text to speech unlimited", "voice cloning free"). When a query shows up at position 10–30, write or improve the page for it.
