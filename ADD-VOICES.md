# Add a voice to Private TTS

1. Unzip the website and open `KuKu-Labs/public/assets/voices/studio/`.
2. Choose a language folder. For American English, open `en-us`.
3. Put two files together in that folder. For example, add `Nova.mp3` and `Nova.txt`. Use a clean recording of one speaker, ideally 5–8 seconds. Save the exact words spoken as plain UTF-8 text. Leave out the voice name, quotation marks and usage counts unless the speaker actually says them.
4. Let Netlify build the updated project with its included netlify.toml. The voice list updates automatically. On Windows you can also double-click `Update voices.cmd` before zipping. On Mac or Linux run `node scripts/build-seo.js` in the KuKu-Labs folder. Both local methods need Node.js 22 or 24.
5. After deployment, refresh Private Text to Speech, choose Studio and search for Nova. Press Sample, select the voice and generate a short sentence.

Editing a ZIP on your computer does not change the live site. Use your normal full project deployment with the existing API and environment settings. A static upload of just the public folder will not deploy the account or billing functions.

## Folders

| Folder | Spoken language |
| --- | --- |
| en-us / en-gb | American / British English |
| fr-fr / fr-ca / fr-open | French from France / Quebec / unspecified region |
| de-de | German |
| ko-kr | Korean |
| es-es / es-mx | Spanish from Spain / Mexico |
| pt-br | Brazilian Portuguese |
| it-it | Italian |

Create a listed folder if missing. The included engine does not support Japanese. The Japanese pair stays outside public in unsupported-voices.

## Names and updates

Use a unique display name. To include search tags, follow this optional filename pattern for both files.

`Nova - Young - Warm Calm - Female - Narration - English American.mp3`

The folder controls the language. The first part of the filename is the display name. When you rename or replace a pair, it becomes a new voice in saved lists. Remove both files to remove a voice, then rebuild and redeploy. The build reports missing or empty transcripts. It overwrites voices.json.

By default Sample plays the recording. The MP3 files named studio-… directly inside studio are alternate previews for recordings with spoken introductions or brand mentions. These previews are linked by the voice ID in voices.json. If replacing or removing a voice with a preview, delete the old preview as well. A new pair uses its own audio unless you add a new preview named after its generated ID and rebuild.

## Before publishing

The browser downloads the selected reference audio and transcript and prepares the voice locally. First use also downloads the model and voice encoder. Everyone with the asset URLs can access the reference files, even if an alternate preview plays. Aliases do not anonymize a recording. Use recordings cleared for public distribution, voice cloning and generation by visitors. Keep permissions and the original name map outside public. The supplied transcript header identifies ElevenLabs previews. Confirm the source and rights before going live. The British voice Blythe has an uncertain phrase in the supplied transcript.
