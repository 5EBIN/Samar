// The PaddleOCR files the site serves (models.lock.json), apart from the engine so the page can fetch them ahead of
// use without loading the runtime.
import lock from '@/models.lock.json';

const f = (name: keyof typeof lock.ppocr.files, size: number) => ({ url: `${lock.ppocr.path}${name}`, sha256: lock.ppocr.files[name], size });
export const PP_FILES = {
  det: f('det.onnx', 4_748_769),
  rec: { latin: f('rec-latin.onnx', 7_855_803), deva: f('rec-deva.onnx', 7_936_806) },
  dict: { latin: f('dict-latin.txt', 1_417), deva: f('dict-deva.txt', 1_944) },
};
/** Every file, in the order a card needs them; the dictionaries are tiny. */
export const PP_ALL = [PP_FILES.det, PP_FILES.rec.latin, PP_FILES.dict.latin, PP_FILES.rec.deva, PP_FILES.dict.deva];
/** Bytes of the one-time download. */
export const PP_BYTES = PP_ALL.reduce((n, x) => n + x.size, 0);
