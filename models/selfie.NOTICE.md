# selfie_segmenter.onnx (background remover, Person mode)

Served at `/models/v1/selfie/selfie_segmenter.onnx`, sha256 `71dff79dcb68e5510189eba8147f098d5a65981cb625d209e62cc64a2181d671`,
440,321 bytes. Made by Localkit on 2026-12-16 from Google's `selfie_segmenter.tflite` (249,537 bytes, sha256
`191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b`, fetched from MediaPipe's model storage on 2026-12-15).

- **Weights:** MediaPipe Selfie Segmentation, general model (256 × 256), by Tingbo Hou, Siargey Pisarchyk and
  Karthik Raveendran, Google. Apache License, Version 2.0, as its model card states ("LICENSED UNDER Apache License,
  Version 2.0", card dated May 6, 2021; PDF sha256 `ef2e8d350891ba71699ac1e079658e697fc8d48c0f9253922990e907ecdade60`,
  from storage.googleapis.com/mediapipe-assets). The file's own build name is
  `selfiesegmentation_mlkit-256x256-2021_01_19-v1215`, the 249 KB, 256 × 256 general model that card describes.
  Full licence text: `licenses/third-party/mediapipe-f8ef212-LICENSE.txt` (google-ai-edge/mediapipe at v0.10.35,
  commit f8ef212d5c962c0e853db7e59d217056b187084b).
- **Conversion:** `scripts/models/selfie-tflite-to-onnx.py`, written for Localkit (same licence as Localkit). It maps
  the file's 11 operators one to one and widens its fp16 weights to fp32; no weight is changed otherwise. Checked
  against MediaPipe's own runtime (@mediapipe/tasks-vision 1.4.0, Apache-2.0, run once outside the repo): on 7
  pictures, the largest difference in any pixel was 0.0022 and the masks agree on 99.98% or more (IoU of pixels over 0.5).
- **Changes:** converted from TFLite to ONNX as above. Localkit does not train or tune it.

No MediaPipe code is used: Localkit's wrapper (`engines/bgmask/`) is its own. Listed on the site's /licenses page.
