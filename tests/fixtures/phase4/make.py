# Makes the background-remover gate sample and its true mask (scripts/run-browser-checks.sh, tests/gate/models.spec.ts).
# Run: python3 -I tests/fixtures/phase4/make.py   Test data only.
# A product-style shot: a mug-like object with a handle, on a soft gradient with a floor shadow and light noise.
import random, pathlib
from PIL import Image, ImageDraw, ImageFilter

OUT = pathlib.Path(__file__).parent
W, H = 1024, 768
random.seed(11)

bg = Image.new('RGB', (W, H))
px = bg.load()
for y in range(H):
    for x in range(W):
        t = y / H
        px[x, y] = (int(222 - 40 * t), int(226 - 30 * t), int(232 - 18 * t))

mask = Image.new('L', (W, H), 0)
m = ImageDraw.Draw(mask)
m.rounded_rectangle((380, 230, 620, 600), radius=36, fill=255)           # body
m.ellipse((560, 320, 720, 500), fill=255)                                # handle, outer
m.ellipse((600, 360, 680, 460), fill=0)                                  # handle, hole
m.rounded_rectangle((380, 230, 620, 600), radius=36, fill=255)           # body over the handle's left edge

shadow = Image.new('L', (W, H), 0)
ImageDraw.Draw(shadow).ellipse((340, 575, 720, 640), fill=120)
shadow = shadow.filter(ImageFilter.GaussianBlur(18))
bg = Image.composite(Image.new('RGB', (W, H), (120, 120, 130)), bg, shadow)

obj = Image.new('RGB', (W, H))
op = obj.load()
for y in range(H):
    for x in range(W):
        s = (x - 380) / 340
        op[x, y] = (int(200 - 90 * s), int(52 - 20 * s), int(48 - 16 * s))   # red, shaded left to right
img = Image.composite(obj, bg, mask)

noise = img.load()
for _ in range(W * H // 6):
    x, y = random.randrange(W), random.randrange(H)
    r, g, b = noise[x, y]
    d = random.randint(-8, 8)
    noise[x, y] = (max(0, min(255, r + d)), max(0, min(255, g + d)), max(0, min(255, b + d)))

img.save(OUT / 'product.jpg', quality=90)
mask.save(OUT / 'product.mask.png', optimize=True)
