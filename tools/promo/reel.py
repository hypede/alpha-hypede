"""Короткие вертикальные ролики для TikTok/Reels. Кадры — из capture.sh.

    python3 tools/promo/reel.py lunaria  — слова в плашках, ноутбук, быстрые крупные планы, логотип
    python3 tools/promo/reel.py anim     — запись анимаций с подписью сверху, как обзор в TikTok
    python3 tools/promo/reel.py mix      — плашки и ноутбук, затем запись анимаций и логотип
    → /tmp/frames-<режим>/%05d.jpg (60 к/с); звук — отрезок music.wav, см. MUSIC.
Склейки стоят на долях такта музыки (120 уд/мин, сброс через 2 с после начала отрезка).
"""
import bisect, functools, json, math, os, sys
from multiprocessing import Pool
from PIL import Image, ImageDraw, ImageFilter, ImageFont

MODE = sys.argv[1] if len(sys.argv) > 1 else "lunaria"
VS = "/tmp/vs"; REC = "/tmp/rec"; OUT = f"/tmp/frames-{MODE}"; FPS = 60
DUR = {"lunaria": 18.0, "anim": 21.0, "mix": 19.5}[MODE]
# Экран ноутбука при наезде и отъезде; в смеси — кадры из самой записи.
LAPTOP = ("anim:0.3", "anim:16.0") if MODE == "mix" else ("glass-photo", "photo-montriond")
MUSIC = {"lunaria": 1.0, "anim": 3.0, "mix": 1.0}[MODE]  # с какой секунды music.wav начинать
W, H = 1080, 1920
FONT = "/usr/share/fonts/TTF/Roboto-%s.ttf"

def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def out_cubic(x): x = clamp(x); return 1 - (1 - x) ** 3
def in_out(x): x = clamp(x); return 4 * x ** 3 if x < 0.5 else 1 - (-2 * x + 2) ** 3 / 2
def out_back(x, s=1.7): x = clamp(x); return 1 + (s + 1) * (x - 1) ** 3 + s * (x - 1) ** 2
def lerp(a, b, x): return a + (b - a) * x

@functools.lru_cache(maxsize=None)
def font(weight, size): return ImageFont.truetype(FONT % weight, size)

@functools.lru_cache(maxsize=16)
def still(name): return Image.open(f"{VS}/{name}.png").convert("RGB")

@functools.lru_cache(maxsize=None)
def seg_times(name):
    f = float(open(f"{REC}/{name}/factor").read())
    return [x / 1e6 / f for x in json.load(open(f"{REC}/{name}/times.json"))]

@functools.lru_cache(maxsize=8)
def seg_frame(name, i): return Image.open(f"{REC}/{name}/f{i:05d}.png").convert("RGB")

def seg(name, tau):
    ts = seg_times(name)
    return seg_frame(name, int(clamp(bisect.bisect_right(ts, tau) - 1, 0, len(ts) - 1)))

# Крупный план: окно 9:16 вокруг (cx, cy) исходника, z — во сколько раз ближе
# полного кадра по высоте. Возвращает кадр и перевод координат исходника.
def closeup(img, cx, cy, z):
    sw, sh = img.size; ch = sh / z; cw = ch * W / H
    x0 = clamp(cx * sw - cw / 2, 0, sw - cw); y0 = clamp(cy * sh - ch / 2, 0, sh - ch)
    k = W / cw
    frame = img.resize((W, H), Image.BICUBIC, box=(x0, y0, x0 + cw, y0 + ch))
    return frame, lambda x, y: ((x - x0) * k, (y - y0) * k)

def cursor(frame, x, y, press=0.0, size=74):
    s = size / 34 * (1 - 0.18 * press)
    pts = [(0, 0), (0, 34), (9, 26), (15, 39), (20, 37), (14, 25), (25, 25)]
    poly = [(x + px * s, y + py * s) for px, py in pts]
    sh = Image.new("L", (W, H)); ImageDraw.Draw(sh).polygon([(px + 4, py + 8) for px, py in poly], fill=110)
    frame.paste((0, 0, 0), (0, 0), sh.filter(ImageFilter.GaussianBlur(6)))
    ImageDraw.Draw(frame).polygon(poly, fill=(255, 255, 255), outline=(0, 0, 0), width=3)

# Ноутбук-макет вокруг снимка экрана: крышка с рамкой и клавиатура в перспективе.
@functools.lru_cache(maxsize=4)
def laptop(name):
    scr = seg("anim", float(name[5:])) if name.startswith("anim:") else still(name); b = 44; lw, lh = 1920 + 2 * b, 1080 + 2 * b; deck = 520
    im = Image.new("RGBA", (int(lw * 1.14), lh + deck + 40)); d = ImageDraw.Draw(im)
    ox = (im.width - lw) // 2
    d.rounded_rectangle((ox - 3, -3, ox + lw + 3, lh + 3), 46, fill=(150, 152, 158))
    d.rounded_rectangle((ox, 0, ox + lw, lh), 44, fill=(14, 14, 16))
    im.paste(scr, (ox + b, b))
    top, bot = lh, lh + deck; wt, wb = lw * 1.02, im.width
    def at(u, v):  # u, v ∈ [0, 1] на деке → точка изображения
        w = lerp(wt, wb, v); return (im.width / 2 + (u - 0.5) * w, lerp(top, bot, v))
    d.polygon([at(0, 0), at(1, 0), at(1, 1), at(0, 1)], fill=(196, 199, 205))
    for r in range(6):
        for c in range(15):
            u0, u1 = 0.09 + c * 0.055, 0.09 + c * 0.055 + 0.047; v0, v1 = 0.06 + r * 0.075, 0.06 + r * 0.075 + 0.062
            d.polygon([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], fill=(58, 60, 66))
    d.polygon([at(0.33, 0.56), at(0.67, 0.56), at(0.67, 0.93), at(0.33, 0.93)], fill=(184, 187, 194), outline=(160, 163, 170), width=3)
    d.rectangle((0, bot, im.width, bot + 26), fill=(225, 227, 232)); d.rectangle((0, bot + 26, im.width, bot + 40), fill=(120, 122, 128))
    return im

def place(frame, im, cx, top_y, width):
    s = width / im.width; r = im.resize((int(im.width * s), int(im.height * s)), Image.BICUBIC)
    frame.paste(r, (int(cx - r.width / 2), int(top_y)), r); return s

def tiles(frame, t):
    words = ["A new", "Linux", "desktop"]; x0, x1, h, gap, y = 230, 850, 210, 26, 560
    fly = in_out((t - 1.7) / 0.3)
    for i, word in enumerate(words):
        p = out_back((t - i * 0.09) / 0.35)
        if p <= 0: continue
        layer = Image.new("RGBA", (x1 - x0, h)); d = ImageDraw.Draw(layer)
        d.rounded_rectangle((0, 0, x1 - x0 - 1, h - 1), 34, fill=(28, 28, 30), outline=(52, 52, 56), width=2)
        n = int(clamp((t - 0.3 - i * 0.42) / 0.3) * len(word))
        if n: d.text((60, h / 2), word[:n], font=font("Bold", 104), fill=(245, 245, 247), anchor="lm")
        s = p * (1 + 0.6 * fly); yy = y + i * (h + gap) - (1 - p) * 60
        r = layer.resize((max(1, int(layer.width * s)), max(1, int(h * s))), Image.BICUBIC)
        if fly: r.putalpha(r.getchannel("A").point(lambda a: int(a * (1 - fly))))
        frame.paste(r, (int(W / 2 - r.width / 2), int(yy + h / 2 - r.height / 2)), r)

def glow(frame, a):
    g = Image.new("L", (W // 4, H // 4)); ImageDraw.Draw(g).ellipse((W // 8 - 150, H // 4 - 80, W // 8 + 150, H // 4 + 120), fill=int(255 * a))
    frame.paste((120, 170, 255), (0, 0), g.filter(ImageFilter.GaussianBlur(28)).resize((W, H), Image.BICUBIC))

def ending(frame, t):
    glow(frame, 0.55 * out_cubic((t - 0.6) / 0.6))
    logo = Image.open(f"{VS}/logo.png").convert("RGBA"); s = out_back(t / 0.45, 2.2) * 0.26
    if s > 0.01:
        r = logo.resize((int(logo.width * s), int(logo.height * s)), Image.BICUBIC)
        frame.paste(r, (int(W / 2 - 230 - r.width / 2), int(H * 0.45 - r.height / 2)), r)
    d = ImageDraw.Draw(frame); a = out_cubic((t - 0.15) / 0.4)
    d.text((W / 2 - 150 + (1 - a) * 80, H * 0.45), "HypeDE", font=font("Bold", 120), fill=tuple(int(245 * a) for _ in range(3)), anchor="lm")
    b = out_cubic((t - 0.7) / 0.4)
    d.text((W / 2, H * 0.56), "MORE INFO ON:", font=font("Medium", 34), fill=tuple(int(220 * b) for _ in range(3)), anchor="mm")
    d.text((W / 2, H * 0.6 + (1 - b) * 30), "hypede.xyz", font=font("Bold", 64), fill=tuple(int(255 * b) for _ in range(3)), anchor="mm")

# Крупные планы: (начало, длина, кадр(τ) или снимок, cx, cy, z от→до, курсор [(τ, x, y, нажатие)]).
SHOTS = [
    (3.5, 1.0, "still:glass-photo", 0.47, 0.72, 1.08, 1.14, [(0, 700, 760, 0), (0.6, 30, 1050, 0), (0.75, 30, 1050, 1), (1, 30, 1050, 0)]),
    (4.5, 1.0, ("launcher", 0.9, 2.6), 0.18, 0.66, 1.0, 1.1, None),
    (5.5, 1.0, ("glass", 0.15, 1.6), 0.18, 0.62, 1.0, 1.08, None),
    (6.5, 1.0, ("glass", 2.0, 3.3), 0.84, 0.84, 1.12, 1.2, None),
    (7.5, 1.0, ("quick", 1.2, 3.0), 0.84, 0.84, 1.15, 1.22, [(0, 1700, 1000, 0), (0.25, 1452, 878, 0), (0.32, 1452, 878, 1), (1, 1452, 878, 0)]),
    (8.5, 1.0, ("clip", 0.3, 1.9), 0.5, 0.5, 1.3, 1.4, None),
    (9.5, 0.5, "still:photo-kuangsi", 0.55, 0.5, 1.25, 1.1, None),
    (10.0, 0.5, "still:photo-apostles", 0.6, 0.45, 1.25, 1.1, None),
    (10.5, 0.5, "still:photo-gullfoss", 0.5, 0.45, 1.25, 1.1, None),
    (11.0, 0.5, "still:theme-neon", 0.5, 0.35, 1.2, 1.05, None),
    (11.5, 0.5, "still:theme-sakura", 0.17, 0.62, 1.5, 1.35, None),
    (12.0, 0.5, "still:theme-ember", 0.17, 0.62, 1.5, 1.35, None),
    (12.5, 1.0, ("lock", 0.3, 2.8), 0.5, 0.42, 1.35, 1.25, None),
    (13.5, 1.0, "still:settings-assistant", 0.55, 0.4, 1.8, 1.95, [(0, 1250, 640, 0), (1, 1050, 470, 0)]),
]

def shot(f, spec, t):
    t0, dur, src, cx, cy, z0, z1, cur = spec; p = (t - t0) / dur
    img = still(src[6:]) if isinstance(src, str) else seg(src[0], lerp(src[1], src[2], p))
    punch = 1 + 0.12 * (1 - out_cubic((t - t0) / 0.25))  # удар при склейке
    im, to = closeup(img, cx, cy, lerp(z0, z1, in_out(p)) * punch)
    f.paste(im)
    if cur:
        k = bisect.bisect_right([c[0] for c in cur], p) - 1; a, b = cur[k], cur[min(k + 1, len(cur) - 1)]
        q = in_out((p - a[0]) / max(1e-6, b[0] - a[0])); x, y = to(lerp(a[1], b[1], q), lerp(a[2], b[2], q))
        cursor(f, x, y, lerp(a[3], b[3], q))

def scene_lunaria(t):
    f = Image.new("RGB", (W, H), (0, 0, 0))
    if t < 2.0:
        tiles(f, t)
    elif t < 3.5:  # наезд на ноутбук, к полке
        p = in_out((t - 2.0) / 1.5); lw = lerp(1750, 2500, p) * (1 + 0.06 * (1 - out_cubic((t - 2.0) / 0.3)))
        im = laptop(LAPTOP[0]); s = lw / im.width
        place(f, im, W / 2, lerp(980, 1150, p) - (44 + 1053) * s, lw)
    elif t < 14.5:
        shot(f, next(s for s in SHOTS if s[0] <= t < s[0] + s[1]), t)
    elif t < 15.5:  # отъезд: ноутбук целиком
        p = out_cubic((t - 14.5) / 0.6); lw = lerp(1500, 1000, p)
        im = laptop(LAPTOP[1]); place(f, im, W / 2, H / 2 - im.height * lw / im.width / 2, lw)
    else:
        ending(f, t - 15.5)
    return f

# Курсор поверх записи anim: (τ, x, y, нажатие) в координатах экрана 1920×1080.
def clicks(*pts):
    out = [(0.0, 900, 700, 0)]
    for tau, x, y in pts:
        out += [(tau - 0.45, x, y, 0), (tau - 0.05, x, y, 1), (tau + 0.1, x, y, 0)]
    return out
ANIM_CURSOR = clicks((0.6, 28, 1053), (2.0, 365, 400), (3.6, 343, 460), (5.4, 90, 398), (6.8, 305, 400),
                     (8.0, 28, 1053), (8.6, 890, 1053), (10.8, 983, 1053), (13.2, 983, 1053), (14.8, 983, 1053),
                     (16.4, 1840, 1053), (18.0, 1760, 1053), (19.6, 1760, 1053))

@functools.lru_cache(maxsize=1)
def eyes(size):
    im = Image.new("RGBA", (140, 140)); ImageDraw.Draw(im).text((0, 0), "👀", font=ImageFont.truetype("/usr/share/fonts/noto/NotoColorEmoji.ttf", 109), embedded_color=True)
    return im.crop(im.getbbox()).resize((size, size), Image.LANCZOS)

# Запись экрана во всю ширину, над ней — подпись в две строки, как в обзорах.
def recording(f, tau, y=None, head=("HypeDE 0.7", "animations")):
    h = W * 1080 // 1920; y = (H - h) // 2 + 40 if y is None else y
    f.paste(seg("anim", tau).resize((W, h), Image.BICUBIC), (0, y))
    k = W / 1920; ts = [c[0] for c in ANIM_CURSOR]; i = bisect.bisect_right(ts, tau) - 1
    a, b = ANIM_CURSOR[i], ANIM_CURSOR[min(i + 1, len(ANIM_CURSOR) - 1)]
    q = in_out((tau - a[0]) / max(1e-6, b[0] - a[0]))
    cursor(f, lerp(a[1], b[1], q) * k, y + lerp(a[2], b[2], q) * k, lerp(a[3], b[3], q), size=30)
    d = ImageDraw.Draw(f); fnt = font("Medium", 54)
    d.text((W / 2, y - 200), head[0], font=fnt, fill=(255, 255, 255), anchor="mm")
    w2 = fnt.getlength(head[1]) + 16 + 54; x2 = W / 2 - w2 / 2
    d.text((x2, y - 130), head[1], font=fnt, fill=(255, 255, 255), anchor="lm")
    e = eyes(54); f.paste(e, (int(x2 + w2 - 54), int(y - 130 - 27)), e)

def scene_anim(t):
    f = Image.new("RGB", (W, H)); recording(f, min(t, 20.4)); return f

# Смесь: плашки и наезд на ноутбук, затем запись анимаций (лучшие отрезки),
# отъезд и логотип.
def scene_mix(t):
    f = Image.new("RGB", (W, H))
    if t < 3.5:
        return scene_lunaria(t)
    if t < 10.0:
        recording(f, 0.4 + (t - 3.5))           # лаунчер и папки
    elif t < 16.0:
        recording(f, 10.6 + (t - 10.0))         # окна: пружина и «джинн»
    elif t < 17.0:
        return scene_lunaria(14.5 + (t - 16.0))
    else:
        ending(f, t - 17.0)
    if t - 3.5 < 0.15 or 0 <= t - 10.0 < 0.15:  # вспышка на склейке
        f = Image.blend(f, Image.new("RGB", (W, H), (255, 255, 255)), 0.5 * (1 - min(abs(t - 3.5), abs(t - 10.0)) / 0.15))
    return f

def scene(t):
    f = {"lunaria": scene_lunaria, "anim": scene_anim, "mix": scene_mix}[MODE](t)
    if t > DUR - 0.4:
        f = Image.blend(f, Image.new("RGB", (W, H)), (t - DUR + 0.4) / 0.4)
    return f

def render(i):
    path = f"{OUT}/{i:05d}.jpg"
    if not os.path.exists(path):
        scene(i / FPS).save(path, quality=93)

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    with Pool(4) as pool:
        pool.map(render, range(int(DUR * FPS)), chunksize=8)
