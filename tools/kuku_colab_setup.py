# KUKU Labs: survey the 228 donated voices and read the 18M model's specification.
#
# HOW TO RUN (about 10 minutes, free):
#   1. Open https://colab.research.google.com  and press "New notebook".
#   2. Paste this WHOLE file into the first cell, then press Shift+Enter.
#   3. Wait until it says DONE. Two small files download by themselves:
#        kuku-donated-voices.zip   and   onnx-spec.txt
#   4. Send those two files to Claude in the chat.
# Nothing here changes anything of yours, and it asks for no password.
#
# What it does: downloads the 228 CC0 recordings (kyutai/tts-voices, voice-donations), checks each one, MEASURES it (pitch, brightness, pace, clarity),
# gives it a unique name and a description built from those measurements, and writes a list. It also reads the exact inputs and outputs of the
# 18.2M model's ONNX files (maxime/pocket-tts-18m-onnx) so the engine can be written to match. It cannot listen: descriptions come from numbers, so
# please skim review.csv before anything goes on the website.
import argparse, csv, json, math, os, re, sys, subprocess, zipfile

import numpy as np

HF_VOICES, VOICES_DIR = "kyutai/tts-voices", "voice-donations"
HF_MODEL, MODEL_DIR = "maxime/pocket-tts-18m-onnx", "english_18m_refl_2026-10"
EXPECTED = 228
EXISTING_NAMES = ["Alba", "Aldo", "Alfie", "Alicia", "Annika", "Anton", "Arnaud", "Augustin", "Azgorath", "Azucena", "Baptiste", "Borja", "Bryony", "Candela", "Captain Silas Blackwater", "Celia", "Clarice", "Coralie", "Danae", "Davi", "Delia", "Débora", "Easton", "Edwin", "Elodie-Rose", "Everly", "Fairy Godmother", "Fennick the Young Elf", "Flávia", "Freya", "Grub the Ogre", "Guillermo", "Hadley", "Harper", "Henrik", "Hugh", "Hélène", "Igor", "Iker", "Imogen", "Isadora", "Izan", "Jette", "Jimena", "Josefine", "Jule", "Jules", "Juniper", "Kauã", "Lalo", "Leon", "Leonel", "Lilou", "Lotta", "Lottie", "Lucien", "Lucía-Sol", "Maeve", "Manuela-Lu", "Marcelo", "Marcos", "Marius", "Master Aldric", "Mats", "Maëlys", "Micah", "Mika", "Miles", "Mirko", "Morwenna of the Deep", "Nele", "Nerea", "Nico", "Ninon", "Noa", "Noémie", "Nuno", "Old Mortlake", "Orianne", "Otávio", "Pippa", "Preston", "Rafaela", "Rebeca", "Regina", "Russell", "Sir Bramwell", "Solène", "Spencer", "Svea", "Teddy", "The Snow Queen", "The Thing Under the Stairs", "Tiphaine", "Toby", "Trevor", "Ulises", "Vitor", "Vyrmathrax the Ancient", "Ximena", "Yael", "Zoey"]  # the 102 voices already in the library: no new voice may reuse one of these names

# --------------------------------------------------------------------------------------------- names
POOLS = {
    "deep": "Atlas Basalt Cedar Granite Harbor Onyx Anchor Thunder Timber Slate Boulder Summit Cobalt Ember Flint Oak Raven Sable Bramble Cliff Dune Forge Gale Bastion Bedrock Cavern Cinder Obsidian Ironwood Hollow Kodiak Larch Mammoth Monarch Moor Nimbus Oxide Pinnacle Quarry Ridge Rook Sequoia Talon Tundra Umber Vale Warden Zenith Argus Balthazar Caspian Dorian Fenwick Gideon Hadrian Ignatius Lucian Magnus Nolan Osmond Percival Quillon Roderick Silas Tobias Ulric Valen Wystan".split(),
    "warm": "Amber Honey Maple Hazel Copper Walnut Cinnamon Saffron Willow Russet Autumn Biscuit Caramel Chestnut Clementine Cocoa Cranberry Ginger Hearth Juniper Marigold Molasses Nutmeg Olive Paprika Peach Pecan Pumpkin Rosemary Spruce Sienna Toffee Truffle Vanilla Almond Apricot Barley Birch Bronze Cardamom Daffodil Elm Fig Harvest Ivory Jade Kettle Lavender Mulberry Nectar Orchard Poppy Quince Raisin Sorrel Tansy Velvet Wheat Zinnia Brioche Cobbler Dahlia Elderberry Fennel Garnet Heather Iris Jasmine".split(),
    "clear": "Aria Sage Marlow Rowan Quinn Reed Indigo Linden Wren Jules Avery Blair Cameron Devon Emerson Finley Harlow Imogen Jamie Kai Lane Morgan Nico Oakley Parker Reese Sloane Tatum Vesper Winter Arden Briar Cove Drew Ellis Frankie Greer Hollis Isla Joss Kit Lennox Marin Noor Perry Remy Shiloh Teddy Uma Vance Wade Xan Yael Zuri Ansel Bellamy Corin Delaney Eden Farrow Haven Ines Jory Keegan Landry Merritt Orion Pascal Ravi Selene Thea".split(),
    "bright": "Skye Lark Pip Sparrow Nova Zephyr Fern Daisy Clover Cricket Dandelion Fable Giggles Hopper Itsy Jinx Kiwi Lemon Mango Nimble Opal Pixel Quill Ripple Sunny Tinsel Twirl Unity Violet Whistle Zing Bloom Breeze Candy Dazzle Echo Flicker Glimmer Halo Jubilee Kite Lolly Marble Nectarine Peppy Rain Spark Tulip Wisp Aurora Bliss Coral Dewdrop Elfin Fizz Glow Honeydew Jelly Bluebell Cherry Dove Evie Freesia Gemma Lilac".split(),
    "lively": "Blaze Bolt Cruz Dash Flash Hustle Jett Kicker Leap Maverick Neon Pep Rocket Scout Sprint Turbo Vim Whirl Zip Bounce Buzz Chase Dynamo Frolic Gust Jolt Kinetic Lively Mojo Nitro Pulse Rally Sizzle Snap Spritz Swift Thrill Vivid Zest Zoom Ace Banter Cheer Dapper Eager Fizzy Gusto Hype Jazz Kazoo Larkspur Merry Nifty Quirk Rascal Salsa Tango Upbeat Vibe Wiggle".split(),
}
SPARE = "Alder Bay Cleo Dell Eloy Faye Glen Hale Ivo Juno Knox Lyra Mica Nell Otis Pax Rae Sol Tess Wynn".split()

def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", str(s).lower()).strip("-")

# --------------------------------------------------------------------------------------------- audio
def load_wav(path):
    from scipy.io import wavfile
    sr, x = wavfile.read(path)
    if x.dtype.kind == "i": x = x.astype(np.float32) / float(np.iinfo(x.dtype).max)
    elif x.dtype.kind == "u": x = (x.astype(np.float32) - 128.0) / 128.0
    else: x = x.astype(np.float32)
    if x.ndim > 1: x = x.mean(axis=1)
    return int(sr), x

def frame_matrix(x, n, hop):
    if len(x) < n: x = np.pad(x, (0, n - len(x)))
    count = 1 + (len(x) - n) // hop
    return x[np.arange(n)[None, :] + hop * np.arange(count)[:, None]]

def analyse(path):
    """Everything we can measure about one recording. No listening: numbers only."""
    sr, x = load_wav(path)
    m = {"sample_rate": sr, "duration": round(len(x) / sr, 2), "flags": []}
    peak = float(np.max(np.abs(x))) if len(x) else 0.0
    m["clipped_pct"] = round(100.0 * float(np.mean(np.abs(x) > 0.999)), 3) if len(x) else 0.0
    n, hop = int(sr * 0.040), int(sr * 0.010)
    fr = frame_matrix(x, n, hop)
    rms = np.sqrt(np.mean(fr ** 2, axis=1) + 1e-12)
    db = 20 * np.log10(rms)
    noise, speech = float(np.percentile(db, 10)), float(np.percentile(db, 90))
    m["level_dbfs"] = round(speech, 1); m["snr_db"] = round(speech - noise, 1)
    active = db > max(speech - 28.0, -60.0)
    m["active_pct"] = round(100.0 * float(np.mean(active)), 1)
    if peak < 1e-4 or not active.any():
        m["flags"].append("silent"); m.update(f0=None, f0_semitone_sd=None, centroid=None, pace=None, pause_pct=None, voiced_pct=0.0); return m
    # pitch: autocorrelation of each active frame (60-450 Hz), the first strong peak so that octave jumps are avoided
    sel = fr[active] * np.hanning(n)[None, :]
    sel = sel - sel.mean(axis=1, keepdims=True)
    spec = np.fft.rfft(sel, n=2 * n, axis=1)
    ac = np.fft.irfft(spec * np.conj(spec), axis=1)[:, :n]
    ac = ac / (ac[:, :1] + 1e-12)
    lo, hi = int(sr / 450), min(int(sr / 60), n - 2)
    f0s = []
    for row in ac:
        seg = row[lo:hi]
        if len(seg) < 3: continue
        peaks = np.where((seg[1:-1] > seg[:-2]) & (seg[1:-1] >= seg[2:]))[0] + 1
        if not len(peaks): continue
        top = float(seg[peaks].max())
        if top < 0.40: continue  # not a voiced frame
        lag = peaks[np.argmax(seg[peaks] >= 0.85 * top)] + lo
        a, b, c = row[lag - 1], row[lag], row[lag + 1]
        shift = 0.5 * (a - c) / (a - 2 * b + c) if (a - 2 * b + c) != 0 else 0.0
        f0s.append(sr / (lag + shift))
    m["voiced_pct"] = round(100.0 * len(f0s) / max(int(active.sum()), 1), 1)
    if len(f0s) >= 10:
        f0 = np.array(f0s); med = float(np.median(f0))
        m["f0"] = round(med, 1); m["f0_semitone_sd"] = round(float(np.std(12 * np.log2(f0 / med))), 2)
    else:
        m["f0"] = None; m["f0_semitone_sd"] = None; m["flags"].append("no_pitch")
    # brightness: spectral centroid of the active frames, below 8 kHz so recordings of different quality compare
    mag = np.abs(np.fft.rfft(fr[active] * np.hanning(n)[None, :], axis=1))
    freqs = np.fft.rfftfreq(n, 1.0 / sr); keep = freqs <= 8000
    cen = (mag[:, keep] * freqs[keep]).sum(axis=1) / (mag[:, keep].sum(axis=1) + 1e-9)
    m["centroid"] = round(float(np.median(cen)), 0)
    # pace: loudness peaks per second across the span of speech (a stand-in for syllables); pauses: quiet frames inside that span
    idx = np.where(active)[0]; first, last = int(idx[0]), int(idx[-1])
    env = np.convolve(db, np.ones(5) / 5.0, mode="same")
    pk = [i for i in range(first + 1, last) if env[i] > env[i - 1] and env[i] >= env[i + 1] and env[i] > speech - 12.0]
    kept, prev = 0, -99
    for i in pk:
        if i - prev >= 12: kept += 1; prev = i
    span = max((last - first + 1) * 0.010, 0.5)
    m["pace"] = round(kept / span, 2); m["pause_pct"] = round(100.0 * float(np.mean(~active[first:last + 1])), 1)
    # problems worth a person's attention
    if m["duration"] < 5: m["flags"].append("too_short")
    if m["duration"] > 20: m["flags"].append("too_long")
    if m["clipped_pct"] > 0.1: m["flags"].append("clipped")
    if m["level_dbfs"] < -32: m["flags"].append("quiet")
    if m["snr_db"] < 22: m["flags"].append("noisy")
    if m["active_pct"] < 40: m["flags"].append("mostly_silence")
    if m["voiced_pct"] < 20: m["flags"].append("little_voiced_speech")
    return m

# --------------------------------------------------------------------------------------------- bands, names and descriptions
def tercile(values, v):
    vals = sorted(x for x in values if x is not None)
    if v is None or len(vals) < 3: return 1
    lo, hi = vals[len(vals) // 3], vals[(2 * len(vals)) // 3]
    return 0 if v < lo else 2 if v >= hi else 1

def pitch_word(f0):
    if f0 is None: return "mid-range"
    return "deep" if f0 < 115 else "low" if f0 < 150 else "mid-range" if f0 < 200 else "higher-pitched" if f0 < 250 else "high"

def band_for(f0, tone, pace, expr):
    if f0 is not None and f0 < 140: return "deep"
    if f0 is not None and f0 > 220: return "bright"
    if expr == "expressive" and pace == "quick": return "lively"
    if tone == "warm": return "warm"
    if tone == "bright": return "bright"
    return "clear"

def describe(f0, tone, pace, expr, flags):
    pace_t = {"relaxed": "a relaxed pace", "steady": "a steady pace", "quick": "a quick, lively pace"}[pace]
    expr_t = {"even": "an even, steady delivery", "expressive": "an expressive, varied delivery"}[expr]
    tone_t = {"warm": "warm", "balanced": "clear", "bright": "bright"}[tone]
    s = f"A {pitch_word(f0)}, {tone_t} voice with {pace_t} and {expr_t}."
    if "noisy" in flags or "clipped" in flags: s += " Recorded with some background noise or distortion."
    elif "quiet" in flags: s += " Recorded quietly."
    else: s += " Clean recording."
    return s

def survey(files, existing, language=None, log=print):
    """files: {id-stem: path}. Returns the voice records, deterministic for the same input."""
    stems = sorted(files)
    metrics = {}
    for i, s in enumerate(stems, 1):
        try: metrics[s] = analyse(files[s])
        except Exception as e: metrics[s] = {"flags": ["unreadable"], "error": str(e)[:120], "f0": None, "centroid": None, "pace": None, "f0_semitone_sd": None, "duration": 0, "sample_rate": 0}
        if i % 25 == 0: log(f"  measured {i}/{len(stems)}")
    cens = [metrics[s].get("centroid") for s in stems]; paces = [metrics[s].get("pace") for s in stems]; sds = [metrics[s].get("f0_semitone_sd") for s in stems]
    sd_sorted = sorted(x for x in sds if x is not None); sd_med = sd_sorted[len(sd_sorted) // 2] if sd_sorted else 0
    used = {n.lower() for n in existing}; pools = {k: [n for n in v if n.lower() not in used] for k, v in POOLS.items()}; spare = [n for n in SPARE if n.lower() not in used]
    order = ["clear", "warm", "bright", "deep", "lively"]; out = []
    for s in stems:
        m = metrics[s]
        tone = ["warm", "balanced", "bright"][tercile(cens, m.get("centroid"))]
        pace = ["relaxed", "steady", "quick"][tercile(paces, m.get("pace"))]
        expr = "expressive" if (m.get("f0_semitone_sd") or 0) > sd_med else "even"
        band = band_for(m.get("f0"), tone, pace, expr)
        donor = re.sub(r"[_\-]+", " ", s).strip() if re.fullmatch(r"[A-Za-z][A-Za-z _\-]{2,23}", s) and not re.fullmatch(r"[0-9a-fA-F]{4,}", s) else None
        name = None
        if donor and donor.title().lower() not in used: name = donor.title()  # a voice the donor named keeps that name
        if name is None:
            for b in [band] + [x for x in order if x != band]:
                while pools[b] and name is None:
                    c = pools[b].pop(0)
                    if c.lower() not in used: name = c
                if name: break
        if name is None:
            while spare and name is None:
                c = spare.pop(0)
                if c.lower() not in used: name = c
        if name is None: name = f"Voice {len(out) + 1}"
        used.add(name.lower())
        rec = {"id": "don-" + slug(s), "file": f"{VOICES_DIR}/{os.path.basename(files[s])}", "name": name, "band": band,
               "about": describe(m.get("f0"), tone, pace, expr, m["flags"]), "tags": [pitch_word(m.get("f0")), tone, pace, expr], "metrics": {k: v for k, v in m.items() if k != "flags"}, "flags": m["flags"]}
        if language and s in language: rec["language"], rec["language_confidence"], rec["transcript"] = language[s]
        out.append(rec)
    return out

# --------------------------------------------------------------------------------------------- Hugging Face parts (Colab)
def detect_languages(files, log=print):
    try:
        from faster_whisper import WhisperModel
        model = WhisperModel("tiny", device="cpu", compute_type="int8")
    except Exception as e:
        log(f"  (language check skipped: {str(e)[:80]})"); return {}
    res = {}
    for i, (s, p) in enumerate(sorted(files.items()), 1):
        try:
            segs, info = model.transcribe(p, beam_size=1, vad_filter=True)
            text = " ".join(x.text.strip() for x in segs)[:160]
            res[s] = (info.language, round(float(info.language_probability), 2), text)
        except Exception as e: res[s] = ("?", 0.0, "")
        if i % 25 == 0: log(f"  language check {i}/{len(files)}")
    return res

def describe_onnx(path):
    import onnx
    m = onnx.load(path, load_external_data=False)
    inits = {i.name for i in m.graph.initializer}
    def one(v):
        t = v.type.tensor_type; dims = []
        for d in t.shape.dim: dims.append(d.dim_param if d.dim_param else (d.dim_value if d.HasField("dim_value") else "?"))
        return f"{v.name}: {onnx.TensorProto.DataType.Name(t.elem_type).lower()} {dims}"
    return [one(v) for v in m.graph.input if v.name not in inits], [one(v) for v in m.graph.output]

def read_model_spec(out_path, log=print):
    from huggingface_hub import HfApi, hf_hub_download
    api = HfApi(); info = api.model_info(HF_MODEL, files_metadata=True)
    lines = [f"MODEL {HF_MODEL}  revision {info.sha}", ""]
    try:
        lines.append("COMMITS (newest first):")
        for c in list(api.list_repo_commits(HF_MODEL))[:8]: lines.append(f"  {c.created_at:%Y-%m-%d %H:%M}  {c.commit_id[:8]}  {c.title}")
    except Exception as e: lines.append(f"  (could not read commits: {e})")
    lines.append(""); lines.append("FILES (bytes, sha256):")
    files = sorted((s for s in info.siblings if s.rfilename.startswith(MODEL_DIR + "/")), key=lambda s: s.rfilename)
    for s in files: lines.append(f"  {s.rfilename}  {s.size}  {(s.lfs.sha256 if getattr(s, 'lfs', None) else '')}")
    for s in files:
        if s.rfilename.endswith("bundle.json"):
            lines += ["", "BUNDLE.JSON:", open(hf_hub_download(HF_MODEL, s.rfilename), encoding="utf-8").read()]
    for s in files:
        if s.rfilename.endswith(".onnx"):
            log(f"  reading {s.rfilename}")
            try:
                ins, outs = describe_onnx(hf_hub_download(HF_MODEL, s.rfilename))
                lines += ["", f"ONNX {s.rfilename}", "  inputs:"] + [f"    {x}" for x in ins] + ["  outputs:"] + [f"    {x}" for x in outs]
            except Exception as e: lines += ["", f"ONNX {s.rfilename}: could not read ({str(e)[:100]})"]
    open(out_path, "w", encoding="utf-8").write("\n".join(lines) + "\n")

def download_voices(dest, log=print):
    from huggingface_hub import HfApi, snapshot_download
    api = HfApi(); sha = api.model_info(HF_VOICES).sha
    names = [f for f in api.list_repo_files(HF_VOICES, revision=sha) if f.startswith(VOICES_DIR + "/") and f.endswith(".wav") and not f.endswith("_enhanced.wav")]
    log(f"  {len(names)} original recordings found (expected {EXPECTED}); downloading…")
    snapshot_download(HF_VOICES, revision=sha, allow_patterns=names, local_dir=dest)
    return sha, {os.path.splitext(os.path.basename(n))[0]: os.path.join(dest, n) for n in names}

# --------------------------------------------------------------------------------------------- the report and the main program
def write_outputs(out, voices, source, log=print):
    os.makedirs(out, exist_ok=True)
    json.dump({"source": source, "voices": voices}, open(os.path.join(out, "donated-voices.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    with open(os.path.join(out, "review.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f); w.writerow(["name", "description", "file", "pitch_hz", "language", "flags", "what_was_said"])
        for v in voices: w.writerow([v["name"], v["about"], v["file"], v["metrics"].get("f0"), v.get("language", ""), " ".join(v["flags"]), v.get("transcript", "")])
    names = [v["name"].lower() for v in voices]; flagged = [v for v in voices if v["flags"]]
    langs = {}
    for v in voices: langs[v.get("language", "?")] = langs.get(v.get("language", "?"), 0) + 1
    lines = [f"voices found: {len(voices)} (expected {source.get('expected')})", f"unique names: {len(set(names)) == len(names)}", f"languages heard: {langs}", f"flagged: {len(flagged)}"]
    for v in flagged: lines.append(f"  {v['name']} ({os.path.basename(v['file'])}): {', '.join(v['flags'])}")
    open(os.path.join(out, "survey-report.txt"), "w", encoding="utf-8").write("\n".join(lines) + "\n"); log("\n".join(lines[:6]))
    zp = os.path.join(out, "kuku-donated-voices.zip")
    with zipfile.ZipFile(zp, "w", zipfile.ZIP_DEFLATED) as z:
        for n in ["donated-voices.json", "review.csv", "survey-report.txt"]: z.write(os.path.join(out, n), n)
    return zp

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--local", help="a folder of .wav files to survey instead of downloading (for testing)")
    ap.add_argument("--out", default="kuku-survey"); ap.add_argument("--no-model", action="store_true"); ap.add_argument("--no-language", action="store_true")
    args, _ = ap.parse_known_args()
    colab = "google.colab" in sys.modules
    if colab and not args.local:
        print("Installing the tools (about a minute)…")
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", "huggingface_hub", "onnx", "scipy", "faster-whisper"], check=False)
    source = {"repo": HF_VOICES, "folder": VOICES_DIR, "license": "CC0-1.0", "project": "Unmute Voice Donation Project", "expected": EXPECTED}
    if args.local:
        import glob
        files = {os.path.splitext(os.path.basename(p))[0]: p for p in glob.glob(os.path.join(args.local, "*.wav")) if not p.endswith("_enhanced.wav")}
    else:
        print("1/3  Downloading the donated voices…"); source["revision"], files = download_voices("voices-download")
    print(f"2/3  Measuring {len(files)} recordings…")
    language = {} if (args.no_language or args.local) else detect_languages(files)
    voices = survey(files, EXISTING_NAMES, language)
    zp = write_outputs(args.out, voices, source)
    spec = os.path.join(args.out, "onnx-spec.txt")
    if not args.no_model and not args.local:
        print("3/3  Reading the new model's specification…"); read_model_spec(spec)
    print("\nDONE. Send these to Claude:", zp, spec if os.path.exists(spec) else "")
    if colab:
        from google.colab import files as cf
        cf.download(zp)
        if os.path.exists(spec): cf.download(spec)

if __name__ == "__main__":
    main()
