#!/usr/bin/env python3
"""heart.py — 4 meses com você ♥ · 07.12.2026

Animação procedural em ASCII 24-bit truecolor inspirada no formato
split-screen de creative coding: decodificação da frase "I love you",
formação de partículas no coração pulsante a 72 BPM, 30 idiomas e o
final comemorativo de "Feliz 4 meses ♥".
"""

import math
import shutil
import sys
import time

NICK = "4 meses com você ♥ · 07.12.2026"
RAMP = " ·:;+*%#@"
CIPHER = "@#$%&*+=~:;?"

PALETTE = [
    (0.00, (59, 9, 38)),
    (0.30, (181, 23, 88)),
    (0.55, (255, 46, 136)),
    (0.80, (255, 142, 194)),
    (1.00, (255, 244, 249)),
]

LANGUAGES = [
    "Eu te amo", "Ti amo", "Te amo", "Je t'aime", "Mahal kita",
    "Wo ai ni", "Ich liebe dich", "S'agapo", "T'estimo", "Seni seviyorum",
    "Eg elska thig", "Ek is lief vir jou", "Ami tomake bhalobashi", "Te dua",
    "Aishiteru", "Saranghae", "Kocham cie", "Ya tebya lyublyu",
    "Jag alskar dig", "Jeg elsker dig", "Ik hou van jou", "Te iubesc",
    "Miluji te", "Szeretlek", "Anh yeu em", "Aku cinta kamu",
    "Nakupenda", "Mina rakastan sinua", "Phom rak khun", "I love you",
]

SCENES = [
    ("phrase", 3.4),
    ("form", 3.6),
    ("love", 11.8),
    ("finale", 8.0),
]
TOTAL_DUR = sum(d for _, d in SCENES)

FONT_5X5 = {
    "I": ["111", "010", "010", "010", "111"],
    "L": ["100", "100", "100", "100", "111"],
    "O": ["111", "101", "101", "101", "111"],
    "V": ["101", "101", "101", "010", "010"],
    "E": ["111", "100", "110", "100", "111"],
    "Y": ["101", "101", "010", "010", "010"],
    "U": ["101", "101", "101", "101", "111"],
    "F": ["111", "100", "110", "100", "100"],
    "Z": ["111", "001", "010", "100", "111"],
    "4": ["101", "101", "111", "001", "001"],
    "M": ["10001", "11011", "10101", "10001", "10001"],
    "S": ["111", "100", "111", "001", "111"],
    " ": ["00", "00", "00", "00", "00"],
}


def clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return lo if v < lo else hi if v > hi else v


def smooth(x: float) -> float:
    t = clamp(x)
    return t * t * (3.0 - 2.0 * t)


def pal(u: float) -> tuple[int, int, int]:
    x = clamp(u)
    for i in range(len(PALETTE) - 1):
        t0, c0 = PALETTE[i]
        t1, c1 = PALETTE[i + 1]
        if x <= t1:
            k = (x - t0) / (t1 - t0)
            return (
                int(c0[0] + (c1[0] - c0[0]) * k),
                int(c0[1] + (c1[1] - c0[1]) * k),
                int(c0[2] + (c1[2] - c0[2]) * k),
            )
    return PALETTE[-1][1]


def heartbeat(t: float) -> float:
    period = 60.0 / 72.0
    p = (t % period) / period
    lub = math.exp(-((p - 0.14) / 0.065) ** 2)
    dub = 0.65 * math.exp(-((p - 0.30) / 0.075) ** 2)
    return clamp(lub + dub)


def heart_sdf(x: float, y: float) -> float:
    x2, y2 = x * x, y * y
    return (x2 + y2 - 1.0) ** 3 - x2 * (y ** 3)


def heart_radius(wx: float, wy: float) -> float:
    lo, hi = 0.02, 3.6
    hy = wy + 0.08
    for _ in range(10):
        mid = (lo + hi) * 0.5
        if heart_sdf(wx / mid, hy / mid) <= 0.0:
            hi = mid
        else:
            lo = mid
    return (lo + hi) * 0.5


def rasterize_lines(lines: list[str], cols: int, rows: int, scale: int = 1) -> set[tuple[int, int]]:
    pts: set[tuple[int, int]] = set()
    total_h = len(lines) * 6 * scale - scale
    top_r = max(1, (rows - 2 - total_h) // 2)
    for li, text in enumerate(lines):
        glyphs = [FONT_5X5.get(ch, FONT_5X5[" "]) for ch in text.upper()]
        line_w = sum((len(g[0]) + 1) * scale for g in glyphs) - scale
        left_c = max(1, (cols - line_w) // 2)
        cur_c = left_c
        base_r = top_r + li * 6 * scale
        for g in glyphs:
            gw = len(g[0])
            for gr in range(5):
                for gc in range(gw):
                    if g[gr][gc] == "1":
                        for dr in range(scale):
                            for dc in range(scale):
                                rr, cc = base_r + gr * scale + dr, cur_c + gc * scale + dc
                                if 0 <= rr < rows - 2 and 0 <= cc < cols:
                                    pts.add((cc, rr))
            cur_c += (gw + 1) * scale
    return pts


def run() -> None:
    start = time.perf_counter()
    sys.stdout.write("\x1b[?25l\x1b[2J")
    sys.stdout.flush()

    try:
        while True:
            t_frame = time.perf_counter()
            t = (t_frame - start) % TOTAL_DUR
            term = shutil.get_terminal_size((84, 30))
            cols = max(48, term.columns)
            rows = max(22, term.lines - 1)
            canvas_h = rows - 2

            acc = 0.0
            scene_name, scene_dur = SCENES[0]
            scene_u = 0.0
            for name, dur in SCENES:
                if t < acc + dur:
                    scene_name, scene_dur = name, dur
                    scene_u = clamp((t - acc) / dur)
                    break
                acc += dur

            beat = heartbeat(t)
            beat_scale = 1.0 + 0.055 * beat
            period = 60.0 / 72.0
            t_peak = 0.14 * period
            base_beat = int((t - t_peak) // period)
            waves = []
            if scene_name in ("love", "finale") or (scene_name == "form" and scene_u > 0.5):
                gate = 1.0 if scene_name != "form" else smooth((scene_u - 0.5) * 2.0)
                for k in range(3):
                    age = (t - t_peak) - (base_beat - k) * period
                    if 0.0 <= age <= 2.4:
                        waves.append((0.30 + age * 1.18, math.exp(-age * 1.08) * gate))

            phrase_pts = rasterize_lines(["I LOVE", "YOU"], cols, canvas_h, scale=1 if cols < 70 else 2)
            anniv_pts = rasterize_lines(["FELIZ", "4 MESES"], cols, canvas_h, scale=1)

            grid_ch = [[" " for _ in range(cols)] for _ in range(canvas_h)]
            grid_col = [[(0, 0, 0) for _ in range(cols)] for _ in range(canvas_h)]

            for r in range(canvas_h):
                wy = -((r + 0.5) - canvas_h * 0.48) / (canvas_h * 0.42)
                for c in range(cols):
                    wx = ((c + 0.5) - cols * 0.5) / (canvas_h * 0.42 * 2.0)
                    rnd = ((c * 131 + r * 317) % 100) / 100.0

                    if scene_name == "phrase":
                        if (c, r) in phrase_pts:
                            p = smooth(scene_u * 3.0 - (c / cols) * 0.8 - rnd * 0.4)
                            if p > 0.12:
                                ch = CIPHER[int(t * 20 + rnd * 19) % len(CIPHER)] if p < 0.88 else "#"
                                grid_ch[r][c] = ch
                                grid_col[r][c] = pal(clamp(0.35 + 0.65 * p))
                    else:
                        s = heart_radius(wx, wy) / beat_scale
                        pulse = sum(math.exp(-((s - rw) / 0.075) ** 2) * amp for rw, amp in waves)
                        if s <= 1.0:
                            x = wx / beat_scale
                            y = wy / beat_scale + 0.08
                            f = heart_sdf(x, y)
                            depth = clamp(-f * 1.4)
                            lum = clamp(0.18 + 0.42 * depth + 0.14 * beat + 0.30 * pulse, 0.0, 0.84)
                            if scene_name == "form":
                                lum *= smooth(scene_u * 1.6)
                            ri = min(len(RAMP) - 1, max(1, int(lum * (len(RAMP) - 1))))
                            grid_ch[r][c] = RAMP[ri]
                            grid_col[r][c] = pal(lum * 0.82)
                        elif s > 1.02 and pulse > 0.06:
                            w_lum = clamp(pulse * 0.9, 0.0, 0.9)
                            w_chars = "·:~+*♥"
                            grid_ch[r][c] = w_chars[min(len(w_chars) - 1, int(w_lum * len(w_chars)))]
                            grid_col[r][c] = pal(clamp(0.28 + pulse * 0.72))

            if scene_name in ("love", "finale"):
                reveal = 1.0 if scene_name == "finale" else smooth(scene_u * 1.25)
                shown_langs = max(1, int(reveal * len(LANGUAGES)))
                for li in range(shown_langs):
                    blink = (0.5 + 0.5 * math.sin(t * (1.05 + (li % 5) * 0.17) + li * 1.9)) ** 2.2
                    if blink <= 0.14:
                        continue
                    rr = 2 + (li * 3) % max(4, canvas_h - 4)
                    phrase = LANGUAGES[li]
                    cc_start = max(2, (cols - len(phrase)) // 2 + ((li % 3) - 1) * 14)
                    for k, ch in enumerate(phrase):
                        cc = cc_start + k
                        if 0 <= cc < cols and grid_ch[rr][cc] != " ":
                            grid_ch[rr][cc] = ch
                            grid_col[rr][cc] = pal(clamp(0.65 + 0.35 * blink))

                overlay_pts = anniv_pts if (scene_name == "finale" and scene_u > 0.2) else phrase_pts
                if scene_name == "finale" or scene_u > 0.28:
                    for c, r in overlay_pts:
                        if 0 <= r < canvas_h and 0 <= c < cols:
                            grid_ch[r][c] = "@"
                            grid_col[r][c] = (255, 255, 255)

                if scene_name == "finale":
                    for i in range(14):
                        hr = int((canvas_h - 1 - (t * 4 + i * 3) % canvas_h))
                        hc = int((i * 17 + math.sin(t * 2 + i) * 3) % cols)
                        if grid_ch[hr][hc] == " ":
                            grid_ch[hr][hc] = "♥"
                            grid_col[hr][hc] = pal(0.75)

            out = ["\x1b[H"]
            for r in range(canvas_h):
                line = []
                for c in range(cols):
                    ch = grid_ch[r][c]
                    if ch == " ":
                        line.append(" ")
                    else:
                        cr, cg, cb = grid_col[r][c]
                        line.append(f"\x1b[38;2;{cr};{cg};{cb}m{ch}")
                out.append("".join(line) + "\x1b[0m\n")

            hud = f"\x1b[38;2;255;142;194m{NICK}\x1b[0m  |  scene {scene_name:<6}  t {t:05.2f}s  bpm 72"
            banner = "  ♥ Feliz 4 meses ♥" if scene_name == "finale" else ""
            out.append((hud + banner)[:cols].ljust(cols))
            sys.stdout.write("".join(out))
            sys.stdout.flush()

            dt = time.perf_counter() - t_frame
            if dt < 1.0 / 30.0:
                time.sleep(1.0 / 30.0 - dt)
    except KeyboardInterrupt:
        pass
    finally:
        sys.stdout.write("\x1b[0m\x1b[?25h\n")
        sys.stdout.flush()


if __name__ == "__main__":
    run()
