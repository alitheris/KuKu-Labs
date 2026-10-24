# Tests for kuku_colab_setup.py on synthetic voices whose true pitch and pace are known. Run:  python3 tools/test_survey.py
import json, os, sys, tempfile, importlib.util
import numpy as np
from scipy.io import wavfile

spec = importlib.util.spec_from_file_location("setup", os.path.join(os.path.dirname(__file__), "kuku_colab_setup.py")); S = importlib.util.module_from_spec(spec); spec.loader.exec_module(S)
passed = failed = 0
def check(name, ok, extra=""):
    global passed, failed
    if ok: passed += 1; print("  ✓", name)
    else: failed += 1; print("  ✗", name, extra)

def voice(f0, seconds=10.0, sr=24000, syl=4.0, tilt=1.2, noise=0.002, level=0.3, vibrato=0.02, seed=0, clip=False):
    rng = np.random.default_rng(seed); t = np.arange(int(sr * seconds)) / sr
    f = f0 * (1 + vibrato * np.sin(2 * np.pi * 5 * t)); phase = 2 * np.pi * np.cumsum(f) / sr
    x = sum((1.0 / k ** tilt) * np.sin(k * phase) for k in range(1, int(min(sr / 2, 6000) / f0)))
    gate = (np.sin(2 * np.pi * syl * t) > -0.2) * (0.55 + 0.45 * np.sin(2 * np.pi * syl * t) ** 2)  # syllables
    gate = gate * ((t > 0.4) & (t < seconds - 0.4)) * (1 - 0.9 * (np.sin(2 * np.pi * 0.35 * t) > 0.93))  # lead-in/out and a few pauses
    x = x * gate; x = level * x / (np.max(np.abs(x)) + 1e-9) + noise * rng.standard_normal(len(t))
    if clip: x = np.clip(x * 6, -1, 1)
    return sr, (np.clip(x, -1, 1) * 32767).astype(np.int16)

print("\nvoice survey tests\n")
d = tempfile.mkdtemp()
def put(stem, sr_x): wavfile.write(os.path.join(d, stem + ".wav"), *sr_x)

# 1. pitch is measured correctly, and pace follows the syllable rate
errs = []
for i, f0 in enumerate([85, 110, 130, 165, 200, 240, 300]):
    m = S.analyse((lambda p: (wavfile.write(p, *voice(f0, seed=i)), p)[1])(os.path.join(d, f"t{f0}.tmp.wav")))
    errs.append((f0, m["f0"]))
check("pitch is within 5% for voices from 85 to 300 Hz", all(e[1] is not None and abs(e[1] - e[0]) / e[0] < 0.05 for e in errs), str(errs))
slow = S.analyse((lambda p: (wavfile.write(p, *voice(150, syl=3.0)), p)[1])(os.path.join(d, "slow.tmp.wav")))
fast = S.analyse((lambda p: (wavfile.write(p, *voice(150, syl=6.5)), p)[1])(os.path.join(d, "fast.tmp.wav")))
check("a faster speaker measures faster", fast["pace"] > slow["pace"] * 1.4, f"{slow['pace']} vs {fast['pace']}")
dark = S.analyse((lambda p: (wavfile.write(p, *voice(150, tilt=2.2)), p)[1])(os.path.join(d, "dark.tmp.wav")))
light = S.analyse((lambda p: (wavfile.write(p, *voice(150, tilt=0.6)), p)[1])(os.path.join(d, "light.tmp.wav")))
check("a brighter voice measures brighter", light["centroid"] > dark["centroid"] * 1.3, f"{dark['centroid']} vs {light['centroid']}")
for f in os.listdir(d):
    if f.endswith(".tmp.wav"): os.remove(os.path.join(d, f))

# 2. bad recordings are flagged
put("clippedvoice", voice(150, clip=True)); put("silentvoice", (24000, np.zeros(24000 * 10, dtype=np.int16))); put("shortvoice", voice(150, seconds=2.5)); put("noisyvoice", voice(150, noise=0.08, level=0.15))
m = {k: S.analyse(os.path.join(d, k + ".wav")) for k in ["clippedvoice", "silentvoice", "shortvoice", "noisyvoice"]}
check("clipped, silent, too short and noisy recordings are all flagged", "clipped" in m["clippedvoice"]["flags"] and "silent" in m["silentvoice"]["flags"] and "too_short" in m["shortvoice"]["flags"] and "noisy" in m["noisyvoice"]["flags"], json.dumps({k: v["flags"] for k, v in m.items()}))
for k in m: os.remove(os.path.join(d, k + ".wav"))

# 3. a full set of 228: unique names, none from the existing library, deterministic, sensible descriptions, donor names kept
rng = np.random.default_rng(1)
for i in range(226):
    put(f"{rng.integers(0, 16 ** 4):04x}{i:03x}"[:7], voice(float(rng.choice([95, 115, 135, 160, 185, 210, 235, 270])) * float(rng.uniform(0.95, 1.05)), seconds=6.0, syl=float(rng.uniform(3, 6.5)), tilt=float(rng.uniform(0.7, 2.0)), seed=i))
put("Butter", voice(120, seconds=6.0, seed=900)); put("Selfie", voice(220, seconds=6.0, seed=901))
files = {os.path.splitext(f)[0]: os.path.join(d, f) for f in os.listdir(d) if f.endswith(".wav")}
check("the test set has 228 recordings", len(files) == 228, str(len(files)))
a = S.survey(files, S.EXISTING_NAMES, log=lambda *_: None); b = S.survey(files, S.EXISTING_NAMES, log=lambda *_: None)
names = [v["name"].lower() for v in a]
check("every voice gets its own name (228 of 228 unique)", len(set(names)) == 228, f"{len(set(names))} unique")
check("no new voice reuses a name from the 102 already in the library", not (set(names) & {n.lower() for n in S.EXISTING_NAMES}))
check("the same recordings always give the same names, ids and descriptions", json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True))
check("ids are unique and stable (don-<file>)", len({v["id"] for v in a}) == 228 and all(v["id"].startswith("don-") for v in a))
check("a voice the donor named keeps that name", {v["name"] for v in a if v["id"] in ("don-butter", "don-selfie")} == {"Butter", "Selfie"})
check("descriptions are complete sentences that say what was measured, and are not all the same", all(v["about"].endswith(".") and v["about"].startswith("A ") for v in a) and len({v["about"] for v in a}) > 25, str(len({v["about"] for v in a})))
low = [v for v in a if (v["metrics"].get("f0") or 999) < 115]; high = [v for v in a if (v["metrics"].get("f0") or 0) > 250]
check("low-pitched voices are described as deep or low, high ones as high", low and high and all(re_ in ("deep",) or "deep" in v["about"] for v in low for re_ in ["deep"]) and all("high" in v["about"] for v in high), f"low={len(low)} high={len(high)}")
check("no voice is called male, female, old or young (pitch can't tell that)", not any(w in json.dumps(a).lower() for w in ['"male"', "female", " man ", "woman", " old ", "young", "elderly"]))
out = S.write_outputs(os.path.join(d, "out"), a, {"repo": S.HF_VOICES, "folder": S.VOICES_DIR, "license": "CC0-1.0", "project": "Unmute Voice Donation Project", "expected": 228}, log=lambda *_: None)
import zipfile
check("the zip holds the list, the review sheet and the report, and is small", sorted(zipfile.ZipFile(out).namelist()) == ["donated-voices.json", "review.csv", "survey-report.txt"] and os.path.getsize(out) < 400_000, str(os.path.getsize(out)))
rec = json.load(open(os.path.join(d, "out", "donated-voices.json"), encoding="utf-8"))
check("each record has what the website needs", all({"id", "file", "name", "about", "tags", "metrics", "flags"} <= set(v) and v["file"].startswith("voice-donations/") for v in rec["voices"]) and rec["source"]["license"] == "CC0-1.0")

# 4. the model reader describes an ONNX graph's inputs and outputs
import onnx
from onnx import helper, TensorProto
g = helper.make_graph([helper.make_node("Identity", ["audio"], ["conditioning"])], "g", [helper.make_tensor_value_info("audio", TensorProto.FLOAT, [1, 1, "N"])], [helper.make_tensor_value_info("conditioning", TensorProto.FLOAT, [1, "T", 512])])
onnx.save(helper.make_model(g), os.path.join(d, "m.onnx")); ins, outs = S.describe_onnx(os.path.join(d, "m.onnx"))
check("the model reader lists input and output names, types and shapes", ins == ["audio: float [1, 1, 'N']"] and outs == ["conditioning: float [1, 'T', 512]"], f"{ins} {outs}")

print(f"\n{passed} passed" + (f", {failed} FAILED" if failed else "")); sys.exit(1 if failed else 0)
