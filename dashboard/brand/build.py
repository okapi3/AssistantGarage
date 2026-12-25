"""公式キャラクター素材（source/）から、ダッシュボード用の画像を作る開発用スクリプト。

使い方: python3 dashboard/brand/build.py   （Pillow が必要。出力は dashboard/public/admin/brand/）
- faces.png は 3×2 のマス（各 512px）。並びは 通常・笑顔・心配 / 考え中・眠い・お仕事完了。
- 瞬き用のコマ（face-blink）は「通常」の黒目を塗りつぶし、閉じた目の線を描いて作る。
"""
from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
OUT = ROOT.parent / 'public' / 'admin' / 'brand'
CELL = 512
MOODS = ['normal', 'smile', 'concern', 'thinking', 'sleepy', 'done']
LINE = (14, 24, 56, 255)  # 輪郭の紺
PUPILS = [(207, 223), (345, 230)]  # 「通常」のマス内の黒目のおおよその中心


def cells():
    sheet = Image.open(ROOT / 'source' / 'faces.png').convert('RGBA')
    return {m: sheet.crop(((i % 3) * CELL, (i // 3) * CELL, (i % 3 + 1) * CELL, (i // 3 + 1) * CELL)) for i, m in enumerate(MOODS)}


def dark(p):
    return p[3] > 200 and p[0] + p[1] + p[2] < 200


def blob(im, seed):
    """seed の近くの暗い画素から、つながった暗い領域（黒目）を集める。"""
    px, (w, h) = im.load(), im.size
    sx, sy = min(((x, y) for x in range(seed[0] - 12, seed[0] + 13) for y in range(seed[1] - 12, seed[1] + 13) if dark(px[x, y])),
                 key=lambda q: (q[0] - seed[0]) ** 2 + (q[1] - seed[1]) ** 2)
    seen, todo = {(sx, sy)}, deque([(sx, sy)])
    while todo:
        x, y = todo.popleft()
        for q in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if q not in seen and 0 <= q[0] < w and 0 <= q[1] < h and px[q][3] > 120 and px[q][0] + px[q][1] + px[q][2] < 360:
                seen.add(q)
                todo.append(q)
    if len(seen) > 4000:
        raise SystemExit(f'黒目の領域が大きすぎる（{len(seen)}px）。PUPILS を見直す')
    return seen


def blink(normal):
    im = normal.copy()
    px = im.load()
    for seed in PUPILS:
        area = blob(im, seed)
        xs, ys = [p[0] for p in area], [p[1] for p in area]
        hole = {(x + dx, y + dy) for x, y in area for dx in range(-3, 4) for dy in range(-3, 4)}
        # 外周から一層ずつ、既知の隣の色の平均で埋める（青い模様の境目もおおよそ保つ）
        while hole:
            layer = {}
            for x, y in hole:
                known = [px[q] for q in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1), (x + 1, y + 1), (x - 1, y - 1), (x + 1, y - 1), (x - 1, y + 1))
                         if q not in hole]
                if known:
                    layer[(x, y)] = tuple(round(sum(c[k] for c in known) / len(known)) for k in range(3)) + (255,)
            for q, c in layer.items():
                px[q] = c
            hole -= layer.keys()
        cx, cy, w = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2 + 4, (max(xs) - min(xs)) * 1.5
        big = Image.new('RGBA', (CELL * 4, CELL * 4))
        ImageDraw.Draw(big).arc([(cx - w / 2) * 4, (cy - w / 3) * 4, (cx + w / 2) * 4, (cy + w / 3) * 4], 25, 155, fill=LINE, width=36)
        im.alpha_composite(big.resize((CELL, CELL), Image.LANCZOS))
    return im


def save(im, name, size, **kw):
    im = im.resize((size, round(im.height * size / im.width)), Image.LANCZOS) if im.width != size else im
    path = OUT / name
    if name.endswith('.webp'):
        im.save(path, 'WEBP', quality=88, method=6, **kw)
    else:
        im.save(path, 'PNG', optimize=True, **kw)
    print(f'{name}  {im.width}x{im.height}  {path.stat().st_size // 1024} KB')


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    faces = cells()
    for mood, im in faces.items():
        save(im, f'face-{mood}.webp', 256)
    save(blink(faces['normal']), 'face-blink.webp', 256)

    full = Image.open(ROOT / 'source' / 'asista.png').convert('RGBA')
    l, t, r, b = full.getchannel('A').point(lambda v: 255 if v > 16 else 0).getbbox()
    pad = 24
    full = full.crop((l - pad, t - pad, r + pad, b + pad))
    save(full, 'asista-full.webp', 560)

    head = faces['normal'].crop((44, 0, 488, 444))
    save(head, 'icon-32.png', 32)
    save(head, 'icon-192.png', 192)
    touch = Image.new('RGBA', (180, 180), (234, 241, 249, 255))
    touch.alpha_composite(head.resize((150, 150), Image.LANCZOS), (15, 18))
    save(touch.convert('RGB'), 'apple-touch-icon.png', 180)


if __name__ == '__main__':
    main()
