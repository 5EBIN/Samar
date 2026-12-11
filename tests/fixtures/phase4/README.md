# Phase 4 gate samples

Used only by the pre-launch gate (`tests/gate/models.spec.ts`), never shipped.

- `product.jpg` and `product.mask.png`: a product-style shot and its true mask, made by `make.py`
  (`python3 -I tests/fixtures/phase4/make.py`). The background remover's output is scored by mask overlap.
- `speech-en.wav` and `speech-en.txt` (not here yet): a short spoken English clip, 16 kHz mono, about 20 seconds,
  and its exact transcript. Speech to text is scored by word error rate. It needs a real recording, ideally Sebin's
  own or a public-domain clip he picks; nothing on this machine can make speech.
