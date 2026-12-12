"""Find when each lyric line is sung, from Whisper window transcripts.

Each line is scored against every 4 s window (fuzzy word overlap). A monotonic dynamic
program then picks one window centre per line, in sung order, inside the line's section
range (from the song's composition plan, widened because real takes drift by several
seconds). The pick is refined to the middle of the run of near-best windows, because a
line keeps scoring well for as long as a window covers it.
"""
import re
from difflib import SequenceMatcher

LOW_SCORE = 0.3  # below this the line was not heard clearly; its time is interpolated
MIN_GAP = 1.0  # seconds between the middles of two lines, so every line gets screen time


def words(s: str):
    return re.findall(r"[a-z']+", s.lower().replace("’", "'"))


def score(line: str, text: str) -> float:
    lw, tw = words(line), words(text)
    if not lw or not tw:
        return 0.0
    hit = 0.0
    for w in lw:
        best = max(SequenceMatcher(None, w, x).ratio() for x in tw)
        hit += best if best > 0.6 else 0.0
    return hit / len(lw)


def _dp(ranges, S, C, min_gap):
    n, m = len(ranges), len(C)
    NEG = -1e9
    dp = [[NEG] * m for _ in range(n)]
    bk = [[-1] * m for _ in range(n)]
    for j in range(m):
        if ranges[0][0] <= C[j] <= ranges[0][1]:
            dp[0][j] = S[0][j]
    for i in range(1, n):
        best, bj, k = NEG, -1, 0
        for j in range(m):
            while k < m and C[k] <= C[j] - min_gap:
                if dp[i - 1][k] > best:
                    best, bj = dp[i - 1][k], k
                k += 1
            if best > NEG and ranges[i][0] <= C[j] <= ranges[i][1]:
                dp[i][j] = best + S[i][j]
                bk[i][j] = bj
    j = max(range(m), key=lambda x: dp[n - 1][x])
    if dp[n - 1][j] <= NEG / 2:
        return None
    picks = [0] * n
    for i in range(n - 1, -1, -1):
        picks[i] = j
        j = bk[i][j]
    return picks


def align(lines, wins, min_gap=1.0):
    """lines: [(text, lo, hi)] in sung order, lo/hi = allowed window-centre range in seconds.
    Returns [(centre_seconds, score)]."""
    C = [(w["t0"] + w["t1"]) / 2 for w in wins]
    S = [[score(l[0], w["text"]) for w in wins] for l in lines]
    ranges = [(l[1], l[2]) for l in lines]
    picks = _dp(ranges, S, C, min_gap)
    if picks is None:  # ranges too tight for this take: fall back to order only
        picks = _dp([(0, 1e9)] * len(lines), S, C, min_gap)
    out = []
    for i, j in enumerate(picks):
        s = S[i][j]
        thr = max(0.5, s - 0.15)
        a = b = j
        while a - 1 >= 0 and S[i][a - 1] >= thr and C[a - 1] >= ranges[i][0]:
            a -= 1
        while b + 1 < len(C) and S[i][b + 1] >= thr and C[b + 1] <= ranges[i][1]:
            b += 1
        out.append(((C[a] + C[b]) / 2, s))
    return out


def line_times(beats, plan, wins, duration):
    """beats: [{kind, text, section}] in sung order; plan: {section: [start, end]} seconds
    from the composition plan. Returns per line beat: {beat, start, end, centre, score, guessed}."""
    planned_total = max(e for _, e in plan.values())
    k = duration / planned_total if planned_total else 1.0
    lines = []
    idx = []
    for i, b in enumerate(beats):
        if b["kind"] != "line":
            continue
        s, e = plan[b["section"]]
        lines.append((b["text"], s * k - 12, e * k + 12))
        idx.append(i)
    if not lines:
        return []
    res = align(lines, wins)
    centres = [c for c, _ in res]
    scores = [s for _, s in res]
    guessed = [s < LOW_SCORE for s in scores]
    # Interpolate lines that were not heard clearly between the nearest confident neighbours.
    n = len(centres)
    for i in range(n):
        if not guessed[i]:
            continue
        p = next((j for j in range(i - 1, -1, -1) if not guessed[j]), None)
        q = next((j for j in range(i + 1, n) if not guessed[j]), None)
        if p is not None and q is not None:
            centres[i] = centres[p] + (centres[q] - centres[p]) * (i - p) / (q - p)
    # Refining and interpolating can leave two lines at (nearly) the same moment, which would
    # squeeze one of them off screen. Keep the middles in sung order, at least MIN_GAP apart.
    for i in range(1, n):
        if centres[i] < centres[i - 1] + MIN_GAP:
            centres[i] = centres[i - 1] + MIN_GAP
    out = []
    sec = [beats[i]["section"] for i in idx]
    for i in range(n):
        c = centres[i]
        same_prev = i > 0 and sec[i - 1] == sec[i]
        same_next = i + 1 < n and sec[i + 1] == sec[i]
        if same_prev:
            start = (centres[i - 1] + c) / 2
        elif same_next:
            start = c - (centres[i + 1] - c) / 2
        else:
            start = c - 2.0
        if same_next:
            end = (c + centres[i + 1]) / 2
        else:
            end = c + (c - start)
        start = max(0.0, min(start, c - 0.8))
        end = min(duration, max(end, c + 0.8))
        out.append({"beat": idx[i], "start": start, "end": end, "centre": c, "score": round(scores[i], 2), "guessed": guessed[i]})
    # One line on screen at a time: where two lines overlap (often across a section boundary,
    # where the last line of one section is given as long after its middle as before it),
    # meet in the middle of the overlap, kept at least 0.4 s from either line's middle.
    for a, b in zip(out, out[1:]):
        if a["end"] > b["start"]:
            cut = min(max((a["end"] + b["start"]) / 2, a["centre"] + 0.4), b["centre"] - 0.4)
            a["end"] = b["start"] = cut
    for l in out:
        l["start"], l["end"], l["centre"] = round(l["start"], 2), round(l["end"], 2), round(l["centre"], 2)
    return out
