# Makes the OCR test images (tests/unit/tools/ocr.test.ts). Run: python3 -I tests/fixtures/ocr/make.py
# Needs Pillow built with raqm (Arabic joining and Devanagari shaping). Fonts: DejaVu Sans (Latin, Arabic),
# GNU FreeSans (Devanagari). The images are test data only; no font is shipped.
import random, pathlib
from PIL import Image, ImageDraw, ImageFont, ImageFilter

OUT = pathlib.Path(__file__).parent
DEJAVU = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
FREESANS = '/usr/share/fonts/truetype/freefont/FreeSans.ttf'
EN = ['INVOICE 1042', 'Date: 08 December 2026', 'Total due: AED 1,250.00', 'Thank you for your business']
AR = ['فاتورة رقم ١٠٤٢', 'المبلغ المستحق ألف ومئتان وخمسون درهم', 'شكرا لتعاملكم معنا']
HI = ['नमस्ते दुनिया', 'कुल राशि एक हज़ार रुपये', 'धन्यवाद']

def page(lines, font, size, direction=None, lang=None, w=1100):
    f = ImageFont.truetype(font, size)
    h = 80 + len(lines) * int(size * 1.9)
    im = Image.new('L', (w, h), 255)
    d = ImageDraw.Draw(im)
    y = 40
    for s in lines:
        kw = {'direction': direction, 'language': lang} if direction else {}
        if direction == 'rtl':
            box = d.textbbox((0, 0), s, font=f, **kw)
            d.text((w - 50 - (box[2] - box[0]), y), s, font=f, fill=0, **kw)
        else:
            d.text((50, y), s, font=f, fill=0, **kw)
        y += int(size * 1.9)
    return im

def scanlike(im, seed):
    rnd = random.Random(seed)
    px = im.load()
    for _ in range(im.width * im.height // 60):
        x, y = rnd.randrange(im.width), rnd.randrange(im.height)
        px[x, y] = max(0, min(255, px[x, y] - rnd.randrange(30, 90)))
    return im.filter(ImageFilter.GaussianBlur(0.6))

import os
ONLY = os.environ.get('ONLY', '').split(',') if os.environ.get('ONLY') else None
def save(im, name):
    if ONLY is None or name in ONLY: im.save(OUT / name, optimize=True)

save(page(EN, DEJAVU, 40), 'english.png')
save(page(AR, DEJAVU, 44, 'rtl', 'ar'), 'arabic.png')
save(page(HI, FREESANS, 48, 'ltr', 'hi'), 'hindi.png')
# A scanned page fed in sideways: turned 90 degrees, a further 2 degree skew, speckle and blur.
rot = scanlike(page(EN, DEJAVU, 40), 7).rotate(92, expand=True, fillcolor=245)
save(rot, 'rotated-scan.png')
save(scanlike(Image.new('L', (1100, 1400), 250), 11), 'blank.png')

# Group 10: two columns (read one after the other, not across), a ruled table (rows kept, page flagged), and a
# photo-like page (tilted 3 degrees, lit from one side, grainy) for the clean-up.
def columns():
    f = ImageFont.truetype(DEJAVU, 30)
    left = ['Opening hours', 'Monday to Friday', 'from nine to five.', 'Closed on Sundays.']
    right = ['Parking is free', 'behind the building', 'for two hours.', 'Ask at reception.']
    im = Image.new('L', (1400, 420), 255); d = ImageDraw.Draw(im)
    for i, (a, b) in enumerate(zip(left, right)):
        d.text((60, 50 + i * 80), a, font=f, fill=0); d.text((760, 50 + i * 80), b, font=f, fill=0)
    return im
def table():
    f = ImageFont.truetype(DEJAVU, 28)
    rows = [['Item', 'Qty', 'Price'], ['Coffee beans', '2', '45.00'], ['Milk', '6', '12.50'], ['Sugar', '1', '8.25'], ['Cups', '50', '30.00']]
    xs, h = [60, 560, 800, 1100], 70
    im = Image.new('L', (1160, 120 + len(rows) * h), 255); d = ImageDraw.Draw(im)
    d.text((60, 20), 'Order summary', font=f, fill=0)
    top = 90
    for r in range(len(rows) + 1): d.line([(xs[0], top + r * h), (xs[-1], top + r * h)], fill=0, width=2)
    for x in xs: d.line([(x, top), (x, top + len(rows) * h)], fill=0, width=2)
    for r, row in enumerate(rows):
        for c, t in enumerate(row): d.text((xs[c] + 20, top + r * h + 18), t, font=f, fill=0)
    return im
def photo():
    im = page(EN, DEJAVU, 34, w=1100).rotate(3, expand=True, fillcolor=255, resample=Image.BICUBIC)
    rnd = random.Random(5); px = im.load(); w, h = im.size
    for y in range(h):
        for x in range(w):
            light = 0.55 + 0.45 * x / w   # dark on the left, as if lit from the right
            px[x, y] = max(0, min(255, int(px[x, y] * light) + rnd.randrange(-14, 15)))
    return im.filter(ImageFilter.GaussianBlur(0.8))
save(columns(), 'columns.png')
save(table(), 'table.png')
save(photo(), 'photo.png')
