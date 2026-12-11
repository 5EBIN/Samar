// Localkit: classic-script bridge for pdfjs-dist __VERSION__ (ESM only since v4).
// The legacy runtime loads engines with <script src> and reads window.pdfjsLib on load,
// so this file defines window.pdfjsLib synchronously and imports the real module on first use.
// isEvalSupported:false is always forced; pdf.js 6 no longer has an eval path, but we keep the flag.
(function () {
  'use strict';
  if (window.pdfjsLib) return;
  var BASE = '/vendor/pdfjs-dist/__VERSION__/';
  var WORKER_RE = /^\/vendor\/pdfjs-dist\/[\w.-]+\/pdf\.worker\.min\.mjs$/;
  var workerSrc = BASE + 'pdf.worker.min.mjs';
  var mod = null;
  var load = function () { return mod || (mod = import('/vendor/pdfjs-dist/__VERSION__/pdf.min.mjs')); };
  var options = {};
  Object.defineProperty(options, 'workerSrc', {
    get: function () { return workerSrc; },
    set: function (v) { if (WORKER_RE.test(String(v)) && String(v).indexOf('..') < 0) workerSrc = String(v); },
    enumerable: true
  });
  var api = {
    version: '__VERSION__',
    GlobalWorkerOptions: Object.seal(options),
    getDocument: function (src) {
      var params = Object.assign({}, src, {
        isEvalSupported: false,
        enableScripting: false,
        wasmUrl: BASE + 'wasm/',
        iccUrl: BASE + 'iccs/',
        cMapUrl: BASE + 'cmaps/',
        cMapPacked: true,
        standardFontDataUrl: BASE + 'standard_fonts/'
      });
      var task = null;
      var promise = load().then(function (m) {
        m.GlobalWorkerOptions.workerSrc = workerSrc;
        task = m.getDocument(params);
        return task.promise;
      });
      return { promise: promise, destroy: function () { return task ? task.destroy() : Promise.resolve(); } };
    }
  };
  Object.defineProperty(window, 'pdfjsLib', { value: Object.freeze(api), writable: false, configurable: false });
})();
