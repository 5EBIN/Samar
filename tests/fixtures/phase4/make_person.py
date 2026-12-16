# Drawn head-and-shoulders pictures for the background remover's Person mode tests (round 13). Synthetic on purpose:
# no photo of a real person (Sebin, 2026-12-13). Needs Pillow; run outside the repo's own dependencies:
#   python3 tests/fixtures/phase4/make_person.py <out-dir>
# writes p0..p5.png (256 x 256). p2 and p5 are committed as person-drawn-a.png and person-drawn-b.png. Their
# *.mediapipe.png masks are MediaPipe's own output for the same pixels (scripts/models/selfie-reference.mjs).
from PIL import Image, ImageDraw, ImageFilter
import random, sys
def person(seed, bg):
    r=random.Random(seed); im=Image.new('RGB',(256,256),bg); d=ImageDraw.Draw(im)
    # background clutter
    for _ in range(12):
        x,y=r.randrange(256),r.randrange(256); d.rectangle([x,y,x+r.randrange(10,60),y+r.randrange(10,60)],fill=tuple(r.randrange(256) for _ in range(3)))
    shirt=tuple(r.randrange(40,200) for _ in range(3)); skin=r.choice([(224,172,105),(141,85,36),(255,219,172),(198,134,66)])
    cx=128+r.randrange(-20,20)
    d.ellipse([cx-95,170,cx+95,330],fill=shirt)                      # shoulders
    d.rectangle([cx-22,140,cx+22,185],fill=skin)                      # neck
    d.ellipse([cx-48,50,cx+48,165],fill=skin)                         # face
    d.chord([cx-52,38,cx+52,130],180,360,fill=(40,25,15))             # hair
    for ex in (-18,18): d.ellipse([cx+ex-7,95,cx+ex+7,103],fill=(30,30,30))
    d.arc([cx-18,120,cx+18,145],20,160,fill=(120,40,40),width=3)
    d.polygon([(cx,100),(cx-6,125),(cx+6,125)],fill=tuple(max(0,c-30) for c in skin))
    return im.filter(ImageFilter.GaussianBlur(1))
out = sys.argv[1] if len(sys.argv) > 1 else '.'
for i in range(6):
    person(i,[(200,220,240),(90,120,90),(240,240,230),(60,60,70),(180,150,120),(255,255,255)][i]).save(f'{out}/p{i}.png')
