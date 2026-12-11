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

page(EN, DEJAVU, 40).save(OUT / 'english.png', optimize=True)
page(AR, DEJAVU, 44, 'rtl', 'ar').save(OUT / 'arabic.png', optimize=True)
page(HI, FREESANS, 48, 'ltr', 'hi').save(OUT / 'hindi.png', optimize=True)
# A scanned page fed in sideways: turned 90 degrees, a further 2 degree skew, speckle and blur.
rot = scanlike(page(EN, DEJAVU, 40), 7).rotate(92, expand=True, fillcolor=245)
rot.save(OUT / 'rotated-scan.png', optimize=True)
scanlike(Image.new('L', (1100, 1400), 250), 11).save(OUT / 'blank.png', optimize=True)
