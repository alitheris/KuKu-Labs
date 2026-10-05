// eq.js — the equalizer used for generated voices.
//
// While a voice is being generated the bars fill from the left in black in
// step with the percentage done (50% done → left half black, right half light
// grey). Once it's finished the same bars become the player: they fill as the
// audio plays, and clicking a bar jumps there.

const DARK = "#1d1d1f";
const LIGHT = "rgba(0,0,0,.18)";

export function createEq(container, heights) {
  const n = heights.length;
  container.innerHTML = "";
  const bars = heights.map((h, i) => {
    const s = document.createElement("span");
    s.style.height = h + "%";
    s.style.background = LIGHT;
    s.style.animationDelay = (i * 0.012).toFixed(3) + "s";
    container.appendChild(s);
    return s;
  });

  let filled = -1; // number of fully dark bars
  let partial = 0; // 0..1 fill of the bar at the boundary

  function paint(frac) {
    const f = Math.max(0, Math.min(1, frac)) * n;
    const full = Math.floor(f);
    const part = f - full;
    // update only what changed
    const lo = Math.min(filled < 0 ? 0 : filled, full);
    const hi = Math.max(filled < 0 ? n - 1 : filled, full);
    for (let i = Math.max(0, lo - 1); i <= Math.min(n - 1, hi + 1); i++) {
      if (i < full) bars[i].style.background = DARK;
      else if (i === full && full < n && part > 0.02) {
        const pct = Math.round(part * 100);
        bars[i].style.background = `linear-gradient(90deg,${DARK} ${pct}%,${LIGHT} ${pct}%)`;
      } else bars[i].style.background = LIGHT;
    }
    filled = full;
    partial = part;
  }

  return {
    count: n,
    /** 0..1 */
    set: paint,
    /** Swap to the finished audio's real loudness shape (animates smoothly). */
    setHeights(next) {
      next.forEach((h, i) => bars[i] && (bars[i].style.height = h + "%"));
    },
    onSeek(cb) {
      container.addEventListener("click", (e) => {
        const r = container.getBoundingClientRect();
        cb(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
      });
    },
    get fraction() {
      return n ? (filled + partial) / n : 0;
    },
  };
}

/** How many bars fit a container: about one every 6px, kept in a sane range. */
export function barCountFor(container, min = 28, max = 90) {
  const w = container.clientWidth || 480;
  return Math.max(min, Math.min(max, Math.floor(w / 6)));
}
