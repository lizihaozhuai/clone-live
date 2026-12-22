"""
生成 CloneLive 内置的示例参考图（public/presets/*.jpg）。

- 角色示例：若存在 assets/character-sample.jpg，则从该图缩放导出；
- 服装 / 背景 / 风格：由本脚本程序化绘制（渐变 + 几何形状 + 高斯模糊）。

用法：
    python scripts/make-presets.py
        [--out DIR]

依赖：Pillow
"""

from __future__ import annotations

import argparse
import math
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "presets"
SIZE = 1024


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def vgrad(size, top, bottom, mid=None):
    w, h = size
    img = Image.new("RGB", size)
    px = img.load()
    for y in range(h):
        t = y / (h - 1)
        if mid is None:
            c = lerp(top, bottom, t)
        elif t < 0.5:
            c = lerp(top, mid, t * 2)
        else:
            c = lerp(mid, bottom, (t - 0.5) * 2)
        for x in range(w):
            px[x, y] = c
    return img


def radial_glow(img, center, radius, color, strength=255, blur=120):
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cx, cy = center
    d.ellipse([cx - radius, cy - radius, cx + radius, cy + radius], fill=color + (strength,))
    layer = layer.filter(ImageFilter.GaussianBlur(blur))
    return Image.alpha_composite(img.convert("RGBA"), layer)


def grain(img, amount=10):
    w, h = img.size
    noise = Image.effect_noise((w, h), 26).convert("L")
    noise = noise.point(lambda v: 128 + (v - 128) * amount / 100)
    return Image.blend(img.convert("RGB"), Image.merge("RGB", (noise, noise, noise)), 0.045)


def soft_shadow(base, shape_fn, blur=28, offset=(0, 18), opacity=110):
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    shape_fn(d, offset, (0, 0, 0, opacity))
    layer = layer.filter(ImageFilter.GaussianBlur(blur))
    return Image.alpha_composite(base, layer)


def make_character(path: Path, seed=11):
    """数字插画风人物半身像，作为角色替换的示例参考。"""
    rnd = random.Random(seed)
    img = vgrad((SIZE, SIZE), (34, 28, 74), (16, 22, 40), mid=(44, 34, 92)).convert("RGBA")
    img = radial_glow(img, (770, 190), 230, (255, 170, 120), 150, 150)
    img = radial_glow(img, (210, 760), 280, (90, 220, 210), 90, 170)

    # 背景环形装饰
    deco = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    dd = ImageDraw.Draw(deco)
    dd.ellipse([610, -160, 1240, 470], outline=(255, 255, 255, 26), width=3)
    dd.ellipse([-240, 560, 430, 1230], outline=(255, 255, 255, 22), width=3)
    img = Image.alpha_composite(img, deco)

    W = SIZE
    # 衣服 / 肩膀
    def shoulders(d, off, fill):
        ox, oy = off
        d.rounded_rectangle([190 + ox, 690 + oy, 834 + ox, 1120 + oy], radius=230, fill=fill)

    img = soft_shadow(img, shoulders, blur=34, offset=(0, 26), opacity=120)
    layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle([190, 690, 834, 1120], radius=230, fill=(38, 52, 96, 255))
    # 衣服高光与领口
    d.rounded_rectangle([230, 710, 560, 900], radius=140, fill=(52, 70, 126, 140))
    d.polygon([(432, 730), (512, 730), (472, 840)], fill=(245, 240, 250, 230))
    img = Image.alpha_composite(img, layer)

    # 脖子
    neck = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    dn = ImageDraw.Draw(neck)
    dn.rounded_rectangle([438, 610, 586, 760], radius=48, fill=(214, 158, 128, 255))
    img = Image.alpha_composite(img, neck)

    # 头发后层
    hair_back = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    dh = ImageDraw.Draw(hair_back)
    dh.ellipse([330, 200, 700, 700], fill=(24, 20, 34, 255))
    dh.rounded_rectangle([336, 420, 464, 700], radius=80, fill=(24, 20, 34, 255))
    dh.rounded_rectangle([566, 420, 694, 700], radius=80, fill=(24, 20, 34, 255))
    img = Image.alpha_composite(img, hair_back)

    # 脸
    face = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    df = ImageDraw.Draw(face)
    df.ellipse([372, 268, 658, 650], fill=(246, 206, 178, 255))
    # 脸颊投影 / 高光
    df.ellipse([402, 470, 470, 560], fill=(238, 160, 146, 80))
    df.ellipse([560, 470, 628, 560], fill=(238, 160, 146, 80))
    df.ellipse([440, 310, 590, 420], fill=(255, 230, 208, 90))
    img = Image.alpha_composite(img, face)

    # 刘海 / 头顶
    hair_top = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    dt = ImageDraw.Draw(hair_top)
    dt.ellipse([340, 190, 690, 470], fill=(30, 25, 42, 255))
    dt.polygon([(350, 380), (440, 250), (500, 330), (560, 240), (670, 390), (640, 420), (560, 320), (510, 390), (430, 320), (390, 420)], fill=(30, 25, 42, 255))
    # 发丝高光
    dt.arc([400, 220, 640, 420], start=205, end=330, fill=(96, 88, 138, 170), width=8)
    img = Image.alpha_composite(img, hair_top)

    # 五官
    feat = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    df = ImageDraw.Draw(feat)
    # 眉毛
    df.arc([420, 408, 488, 444], start=200, end=340, fill=(52, 38, 44, 255), width=7)
    df.arc([542, 408, 610, 444], start=200, end=340, fill=(52, 38, 44, 255), width=7)
    # 眼睛
    for cx in (455, 575):
        df.ellipse([cx - 26, 454, cx + 26, 480], fill=(250, 246, 240, 255))
        df.ellipse([cx - 12, 455, cx + 12, 479], fill=(88, 64, 82, 255))
        df.ellipse([cx - 6, 459, cx + 6, 473], fill=(38, 28, 44, 255))
        df.ellipse([cx - 4, 457, cx + 2, 463], fill=(255, 255, 255, 235))
        df.arc([cx - 30, 446, cx + 30, 486], start=190, end=350, fill=(40, 30, 40, 255), width=6)
        df.line([(cx + 22, 456), (cx + 32, 452)], fill=(40, 30, 40, 255), width=4)
    # 鼻子
    df.arc([498, 472, 530, 540], start=70, end=160, fill=(198, 140, 120, 200), width=5)
    # 嘴唇
    df.rounded_rectangle([484, 566, 548, 594], radius=14, fill=(196, 92, 104, 255))
    df.line([(492, 578), (540, 578)], fill=(150, 62, 78, 180), width=3)
    # 耳饰
    df.ellipse([336, 500, 364, 528], fill=(255, 214, 130, 255))
    df.ellipse([666, 500, 694, 528], fill=(255, 214, 130, 255))
    img = Image.alpha_composite(img, feat)

    # 轻微柔光 + 颗粒
    img = img.filter(ImageFilter.GaussianBlur(0.4))
    img = grain(img, 10)
    img.convert("RGB").save(path, quality=90)


def make_outfit(path: Path):
    """红色西装外套参考图（虚拟换衣示例）。"""
    img = vgrad((SIZE, SIZE), (252, 240, 232), (233, 214, 206), mid=(246, 230, 222)).convert("RGBA")
    img = radial_glow(img, (780, 170), 280, (255, 214, 190), 120, 150)

    # 背景圆形装饰
    layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse([160, 140, 864, 844], outline=(173, 122, 110, 50), width=3)
    d.ellipse([210, 190, 814, 794], outline=(173, 122, 110, 30), width=2)
    # 衣架挂钩
    d.arc([478, 96, 552, 170], start=160, end=20, fill=(122, 98, 86, 230), width=10)
    d.line([(512, 168), (512, 214)], fill=(122, 98, 86, 230), width=10)
    img = Image.alpha_composite(img, layer)

    # 外套主体
    body = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    db = ImageDraw.Draw(body)
    # 左半
    db.polygon([(512, 224), (330, 286), (236, 420), (268, 850), (512, 890)], fill=(188, 58, 82, 255))
    # 右半
    db.polygon([(512, 224), (694, 286), (788, 420), (756, 850), (512, 890)], fill=(170, 46, 70, 255))
    # 袖子阴影
    db.polygon([(330, 286), (236, 420), (268, 850), (346, 852), (336, 470)], fill=(154, 38, 60, 255))
    db.polygon([(694, 286), (788, 420), (756, 850), (678, 852), (688, 470)], fill=(140, 32, 54, 255))
    # 高光
    db.polygon([(512, 224), (600, 262), (620, 520), (540, 450)], fill=(214, 84, 106, 130))
    # 翻领
    db.polygon([(512, 224), (420, 260), (456, 500), (512, 420)], fill=(214, 84, 106, 255))
    db.polygon([(512, 224), (604, 260), (568, 500), (512, 420)], fill=(198, 70, 94, 255))
    # 内搭
    db.polygon([(474, 300), (550, 300), (512, 560)], fill=(250, 244, 236, 255))
    # 纽扣
    for cy in (560, 650):
        db.ellipse([500, cy, 524, cy + 24], fill=(255, 214, 150, 255))
        db.ellipse([505, cy + 5, 519, cy + 19], fill=(196, 140, 82, 255))
    # 口袋
    db.line([(300, 730), (400, 742)], fill=(120, 26, 44, 255), width=10)
    db.line([(624, 742), (724, 730)], fill=(120, 26, 44, 255), width=10)
    img = Image.alpha_composite(img, body)

    # 柔和投影
    shadow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ds = ImageDraw.Draw(shadow)
    ds.ellipse([240, 880, 790, 960], fill=(90, 50, 50, 70))
    shadow = shadow.filter(ImageFilter.GaussianBlur(26))
    img = Image.alpha_composite(shadow, img) if False else Image.alpha_composite(img, shadow)

    img = img.filter(ImageFilter.GaussianBlur(0.5))
    img = grain(img, 8)
    img.convert("RGB").save(path, quality=90)


def make_background(path: Path):
    """黄昏海滩场景参考图。"""
    img = vgrad((SIZE, SIZE), (38, 84, 156), (252, 184, 138), mid=(116, 168, 212))
    img = radial_glow(img, (660, 480), 240, (255, 214, 150), 170, 110)
    d = ImageDraw.Draw(img)
    # 太阳
    d.ellipse([582, 402, 738, 558], fill=(255, 240, 200))
    # 海面
    for y in range(560, 860):
        t = (y - 560) / 300
        c = lerp((84, 138, 178), (28, 84, 122), t)
        d.line([(0, y), (SIZE, y)], fill=c)
    # 海面高光带
    for i in range(18):
        y = 580 + i * 16
        w = 80 + i * 14
        x = 660 - w // 2 + math.sin(i * 1.7) * 26
        d.line([(x, y), (x + w, y)], fill=(255, 220, 170), width=4)
    # 沙滩
    d.polygon([(0, 840), (SIZE, 760), (SIZE, SIZE), (0, SIZE)], fill=(226, 190, 146))
    d.polygon([(0, 900), (SIZE, 820), (SIZE, SIZE), (0, SIZE)], fill=(206, 166, 120))
    # 椰树剪影（右侧）
    trunk = [(846, 980), (824, 830), (812, 690), (838, 560)]
    for i in range(len(trunk) - 1):
        d.line([trunk[i], trunk[i + 1]], fill=(26, 32, 44), width=26)
    for angle, length in [(-160, 210), (-120, 230), (-80, 250), (-40, 230), (-8, 190), (200, 170)]:
        rad = math.radians(angle)
        ex, ey = 838 + math.cos(rad) * length, 560 + math.sin(rad) * length
        cx, cy = 838 + math.cos(rad) * length * 0.55, 560 + math.sin(rad) * length * 0.55 - 40
        points = []
        for k in range(9):
            t = k / 8
            px = (1 - t) ** 2 * 838 + 2 * (1 - t) * t * cx + t ** 2 * ex
            py = (1 - t) ** 2 * 560 + 2 * (1 - t) * t * cy + t ** 2 * ey
            points.append((px, py))
        for i in range(len(points) - 1):
            w = max(3, int(18 * (1 - i / 10)))
            d.line([points[i], points[i + 1]], fill=(26, 32, 44), width=w)
    # 飞鸟
    for bx, by, s in [(240, 240, 22), (300, 200, 16), (380, 260, 18), (470, 170, 12)]:
        d.arc([bx - s, by - s * 0.5, bx, by + s * 0.3], start=200, end=340, fill=(36, 44, 58), width=5)
        d.arc([bx, by - s * 0.5, bx + s, by + s * 0.3], start=200, end=340, fill=(36, 44, 58), width=5)
    img = img.filter(ImageFilter.GaussianBlur(1.1))
    img = grain(img, 9)
    img.convert("RGB").save(path, quality=90)


def make_style(path: Path, seed=5):
    """水彩画风抽象风景参考图（风格渲染示例）。"""
    rnd = random.Random(seed)
    base = vgrad((SIZE, SIZE), (250, 242, 228), (244, 232, 214))
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    palette = [
        (244, 162, 132),
        (248, 206, 120),
        (112, 184, 196),
        (92, 142, 190),
        (196, 142, 196),
        (120, 188, 152),
    ]
    # 天空大色块
    for _ in range(16):
        x, y = rnd.randint(0, SIZE), rnd.randint(0, 420)
        rx, ry = rnd.randint(120, 280), rnd.randint(70, 170)
        c = rnd.choice(palette)
        d.ellipse([x - rx, y - ry, x + rx, y + ry], fill=c + (46,))
    # 太阳
    d.ellipse([620, 170, 810, 360], fill=(250, 190, 110, 120))
    d.ellipse([666, 216, 764, 314], fill=(255, 216, 140, 150))
    # 远山
    for pts, c, alpha in [
        ([(-40, 720), (260, 380), (560, 720)], (94, 142, 190), 120),
        ([(340, 720), (660, 330), (1080, 720)], (76, 112, 162), 110),
        ([(-40, 820), (300, 560), (620, 820)], (88, 164, 170), 110),
        ([(560, 820), (840, 560), (1100, 820)], (118, 92, 150), 100),
    ]:
        d.polygon(pts, fill=c + (alpha,))
    # 水面
    for i in range(10):
        y = 760 + i * 22
        x0 = rnd.randint(-80, 200)
        x1 = rnd.randint(700, 1100)
        d.line([(x0, y), (x1, y)], fill=rnd.choice(palette) + (70,), width=rnd.randint(6, 18))
    # 前景树影
    d.line([(170, 880), (182, 660)], fill=(60, 72, 98, 150), width=20)
    for _ in range(8):
        x, y = rnd.randint(60, 300), rnd.randint(560, 740)
        r = rnd.randint(30, 70)
        d.ellipse([x - r, y - r, x + r, y + r], fill=(96, 140, 118, 90))
    image = Image.alpha_composite(base.convert("RGBA"), layer).filter(ImageFilter.GaussianBlur(8))
    # 纸纹颗粒 + 水彩斑
    sprinkles = Image.new("RGBA", base.size, (0, 0, 0, 0))
    ds = ImageDraw.Draw(sprinkles)
    for _ in range(120):
        x, y = rnd.randint(0, SIZE), rnd.randint(0, SIZE)
        r = rnd.randint(1, 5)
        ds.ellipse([x - r, y - r, x + r, y + r], fill=rnd.choice(palette) + (rnd.randint(30, 90),))
    image = Image.alpha_composite(image, sprinkles)
    # 白色画纸边框
    frame = ImageDraw.Draw(image)
    frame.rectangle([0, 0, SIZE - 1, SIZE - 1], outline=(250, 244, 234, 255), width=26)
    image = image.convert("RGB")
    image = grain(image, 18)
    image.save(path, quality=90)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(OUT))
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    character_src = ROOT / "assets" / "character-sample.jpg"
    if character_src.exists():
        img = Image.open(character_src).convert("RGB")
        img.thumbnail((1280, 1280), Image.LANCZOS)
        img.save(out / "character-sample.jpg", quality=90, optimize=True)
    else:
        make_character(out / "character-sample.jpg")
    make_outfit(out / "outfit-blazer.jpg")
    make_background(out / "bg-beach.jpg")
    make_style(out / "style-watercolor.jpg")

    for f in sorted(out.glob("*.jpg")):
        print(f"{f.name}: {f.stat().st_size / 1024:.1f} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
