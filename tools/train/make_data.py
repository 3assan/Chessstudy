"""Generate training squares for the diagram reader.

Draws chess squares the way printed books do: many piece designs, white or hatched/grey dark
squares, scan blur, noise, thresholding and small misalignment of the square grid.
Output: data.npz with X (N, 32, 32) uint8 and y (N,) class index (see CLASSES).

Usage: python3 make_data.py PIECE_DIR N OUT
PIECE_DIR holds one folder per piece set with wK.svg ... bP.svg (for example lichess's public/piece).
"""
import io, os, random, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import cairosvg

CLASSES = ['empty', 'P', 'N', 'B', 'R', 'Q', 'K', 'p', 'n', 'b', 'r', 'q', 'k']
# piece designs that look like printed diagrams (outline or solid black and white pieces)
SETS = ['merida', 'alpha', 'leipzig', 'cburnett', 'chess7', 'maestro', 'companion', 'cardinal', 'governor',
        'fresca', 'kosal', 'pirouetti', 'tatiana', 'staunty', 'california', 'riohacha', 'mpchess', 'dubrovny',
        'celtic', 'gioco', 'icpieces', 'chessnut', 'cooke', 'chessboart', 'caliente', 'monarchy', 'kiwen-suwi']
R = 96  # render size of one square before scaling down

def load_sets(piece_dir):
    sets = {}
    for name in SETS:
        d = os.path.join(piece_dir, name)
        if not os.path.isdir(d):
            continue
        imgs = {}
        for c in 'wb':
            for p in 'KQRBNP':
                f = os.path.join(d, f'{c}{p}.svg')
                if not os.path.exists(f):
                    break
                png = cairosvg.svg2png(url=f, output_width=R, output_height=R)
                im = Image.open(io.BytesIO(png)).convert('LA')
                imgs[p if c == 'w' else p.lower()] = im
        if len(imgs) == 12:
            sets[name] = imgs
    return sets

def dark_square(rng):
    kind = rng.random()
    im = Image.new('L', (R, R), 255)
    d = ImageDraw.Draw(im)
    if kind < 0.6:  # diagonal hatching, the usual print style
        step = rng.uniform(7, 20)
        width = rng.choice([2, 3, 4, 4, 5, 6])
        tone = rng.randint(0, 70)
        direction = rng.choice([1, -1])
        for k in np.arange(-R, 2 * R, step):
            if direction == 1:
                d.line([(k, 0), (k + R, R)], fill=tone, width=width)
            else:
                d.line([(k, R), (k + R, 0)], fill=tone, width=width)
    elif kind < 0.85:  # flat grey
        im.paste(rng.randint(120, 215), (0, 0, R, R))
    elif kind < 0.93:  # dots
        step = rng.randint(6, 12)
        for yy in range(0, R, step):
            for xx in range((yy // step % 2) * step // 2, R, step):
                d.ellipse([xx, yy, xx + 2, yy + 2], fill=rng.randint(0, 100))
    else:  # no shading at all
        pass
    return im

def light_square(rng):
    return Image.new('L', (R, R), rng.randint(225, 255))

def square(rng, sets, label, is_dark, style):
    bg = dark_square(rng) if is_dark and style['shade'] else light_square(rng)
    if label != 'empty':
        im = sets[style['set']][label]
        s = rng.uniform(0.72, 1.0)
        size = int(R * s)
        piece = im.resize((size, size), Image.LANCZOS)
        if style['ink']:  # ink spread in print: thicker dark lines
            l, a = piece.split()
            piece = Image.merge('LA', (l.filter(ImageFilter.MinFilter(style['ink'])), a.filter(ImageFilter.MaxFilter(style['ink']))))
        if style['bw']:  # print-like: pure black and white piece
            l, a = piece.split()
            l = l.point(lambda v: 0 if v < 140 else 255)
            piece = Image.merge('LA', (l, a))
        ox = int((R - size) / 2 + rng.uniform(-0.06, 0.06) * R)
        oy = int((R - size) / 2 + rng.uniform(-0.06, 0.06) * R)
        bg.paste(piece.convert('L'), (ox, oy), piece.split()[1])
    return bg

def sample(rng, sets):
    style = {'set': rng.choice(list(sets)), 'bw': rng.random() < 0.6, 'shade': rng.random() < 0.9,
             'ink': rng.choice([0, 0, 3, 3, 5])}
    labels = [rng.choice(CLASSES[1:]) if rng.random() < 0.55 else 'empty' for _ in range(9)]
    first_dark = rng.random() < 0.5
    tile = Image.new('L', (3 * R, 3 * R), 255)
    for i in range(9):
        r, c = divmod(i, 3)
        tile.paste(square(rng, sets, labels[i], ((r + c) % 2 == 1) ^ first_dark, style), (c * R, r * R))
    # the board's frame next to edge squares
    if rng.random() < 0.15:
        d = ImageDraw.Draw(tile)
        t = rng.randint(2, 6)
        side = rng.randrange(4)
        if side == 0: d.rectangle([0, 2 * R, 3 * R, 2 * R + t], fill=0)
        elif side == 1: d.rectangle([0, R - t, 3 * R, R], fill=0)
        elif side == 2: d.rectangle([R - t, 0, R, 3 * R], fill=0)
        else: d.rectangle([2 * R, 0, 2 * R + t, 3 * R], fill=0)
    # the grid found on a page is never exact: crop the centre square with a little misalignment
    j = 0.07 * R
    x0 = R + rng.uniform(-j, j); y0 = R + rng.uniform(-j, j); sz = R * rng.uniform(0.94, 1.06)
    crop = tile.crop((int(x0), int(y0), int(x0 + sz), int(y0 + sz)))
    # scan effects
    if rng.random() < 0.5:
        crop = crop.filter(ImageFilter.GaussianBlur(rng.uniform(0.3, 1.6)))
    small = crop.resize((rng.choice([18, 22, 26, 32, 40]),) * 2, Image.BILINEAR).resize((32, 32), Image.BILINEAR)
    a = np.asarray(small, dtype=np.float32)
    a = a + rng.uniform(0, 10) * np.random.default_rng(rng.randint(0, 1 << 30)).standard_normal(a.shape)
    if rng.random() < 0.3:
        a = np.where(a < rng.uniform(100, 180), 0, 255)
    contrast = rng.uniform(0.7, 1.0)
    a = 255 - (255 - a) * contrast
    return np.clip(a, 0, 255).astype(np.uint8), CLASSES.index(labels[4])

def main():
    piece_dir, n, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
    seed = int(sys.argv[4]) if len(sys.argv) > 4 else 1
    rng = random.Random(seed)
    sets = load_sets(piece_dir)
    print('piece sets:', len(sets))
    X = np.zeros((n, 32, 32), np.uint8); y = np.zeros(n, np.int64)
    for i in range(n):
        X[i], y[i] = sample(rng, sets)
        if i % 10000 == 0:
            print(i, flush=True)
    np.savez_compressed(out, X=X, y=y)

if __name__ == '__main__':
    main()
