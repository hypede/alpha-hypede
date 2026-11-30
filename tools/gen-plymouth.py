#!/usr/bin/env python3
"""Картинки заставки загрузки HypeDE (Plymouth): data/plymouth/hypede/*.png.

Нужны rsvg-convert и Pillow.  Запуск: python3 tools/gen-plymouth.py
"""

import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "apps/common"))
from shapes import STEP, SHAPES, frame  # noqa: E402
OUT = ROOT / "data/plymouth/hypede"
SCALE = 4  # рисуем крупнее и уменьшаем — так края гладкие
FRAMES = 72  # кадров фигур: по 50 мс, круг 3,6 с
SHAPE = 44  # их размер


def svg_png(svg: Path, size: int, color: str | None = None) -> Image.Image:
    text = svg.read_text()
    if color:
        text = text.replace("<svg ", f'<svg fill="{color}" ', 1)
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "in.svg"
        src.write_text(text)
        dst = Path(tmp) / "out.png"
        subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), "-o", str(dst), str(src)], check=True)
        return Image.open(dst).convert("RGBA")


def circle(size: int, rgba) -> Image.Image:
    big = Image.new("RGBA", (size * SCALE, size * SCALE))
    ImageDraw.Draw(big).ellipse((0, 0, size * SCALE - 1, size * SCALE - 1), fill=rgba)
    return big.resize((size, size), Image.LANCZOS)


def rounded(w: int, h: int, r: int, fill, outline=None) -> Image.Image:
    big = Image.new("RGBA", (w * SCALE, h * SCALE))
    ImageDraw.Draw(big).rounded_rectangle((0, 0, w * SCALE - 1, h * SCALE - 1), r * SCALE, fill=fill,
                                          outline=outline, width=2 * SCALE if outline else 0)
    return big.resize((w, h), Image.LANCZOS)


def wordmark(height: int) -> Image.Image:
    """Название «HypeDE»: «Hype» белым, «DE» фиолетовым, как в branding/hypede-wordmark.svg.
    Шрифт — Roboto Bold через fontconfig (если его нет, fontconfig даст замену)."""
    path = subprocess.run(["fc-match", "-f", "%{file}", "Roboto:bold"], capture_output=True, text=True, check=True).stdout
    font = ImageFont.truetype(path, height * SCALE)
    parts = (("Hype", (245, 242, 255, 255)), ("DE", (178, 140, 255, 255)))
    widths = [font.getlength(text) for text, _ in parts]
    ascent, descent = font.getmetrics()
    big = Image.new("RGBA", (int(sum(widths)) + 2 * SCALE, ascent + descent))
    draw, x = ImageDraw.Draw(big), 0
    for (text, color), w in zip(parts, widths):
        draw.text((x, 0), text, font=font, fill=color)
        x += w
    big = big.crop(big.getbbox())
    return big.resize((big.width // SCALE, big.height // SCALE), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    # Логотип с мягким свечением.
    logo = svg_png(ROOT / "branding/hypede-logo.svg", 136)
    glow = Image.new("RGBA", (220, 220))
    glow.alpha_composite(logo, (42, 42))
    halo = glow.copy().filter(ImageFilter.GaussianBlur(18))
    halo.putalpha(halo.getchannel("A").point(lambda a: int(a * 0.45)))
    out = Image.new("RGBA", (220, 220))
    out.alpha_composite(halo)
    out.alpha_composite(glow)
    out.save(OUT / "logo.png")
    # Перетекающие фигуры под логотипом, как индикатор загрузки в оболочке:
    # кадры на полный круг фигур, за круг — ровно один оборот, поэтому
    # анимация замыкается без скачка.
    cycle = STEP * len(SHAPES)
    for k in range(FRAMES):
        ms = k * cycle / FRAMES
        points, color = frame(SHAPE * SCALE, ms, "dark", turn=cycle)
        big = Image.new("RGBA", (SHAPE * SCALE, SHAPE * SCALE))
        ImageDraw.Draw(big).polygon(points, fill=color + (255,))
        big.resize((SHAPE, SHAPE), Image.LANCZOS).save(OUT / f"shape-{k:02d}.png")
    # Название, которое в конце загрузки выезжает из-за логотипа.
    wordmark(56).save(OUT / "wordmark.png")
    # Поле пароля, точки ввода и замок.
    rounded(380, 52, 26, (255, 255, 255, 26), (255, 255, 255, 60)).save(OUT / "entry.png")
    circle(10, (255, 255, 255, 235)).save(OUT / "bullet.png")
    svg_png(ROOT / "data/icons/HypeDE/symbolic/system-lock-screen-symbolic.svg", 22, "#ffffff").save(OUT / "lock.png")
    print("готово:", ", ".join(sorted(p.name for p in OUT.glob("*.png"))))


if __name__ == "__main__":
    main()
