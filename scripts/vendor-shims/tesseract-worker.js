// Localkit OCR worker entry (copied to /vendor/tesseract.js/__VERSION__/ by scripts/vendor.mjs).
// The page's CSP requires Trusted Types for scripts, and a worker starts with no policy, so tesseract's own
// importScripts calls would be refused. This file creates the worker's default policy first. It allows only the
// self-hosted tesseract worker and core files of the pinned versions, and refuses script text and HTML outright.
(function () {
  'use strict';
  var tt = self.trustedTypes;
  if (!tt || !tt.createPolicy) return;
  var OK = /^\/vendor\/(?:tesseract\.js\/__VERSION__\/worker\.min\.js|tesseract\.js-core\/__CORE__\/tesseract-core-(?:relaxedsimd-|simd-)?lstm\.wasm\.js)$/;
  tt.createPolicy('default', {
    createScriptURL: function (s) {
      var u = new URL(String(s), self.location.href);
      if (u.origin !== self.location.origin || u.search || u.hash || !OK.test(u.pathname)) throw new TypeError('Blocked script URL: ' + s);
      return u.href;
    },
    createScript: function () { throw new TypeError('Blocked: script text is never allowed'); },
    createHTML: function () { throw new TypeError('Blocked: HTML is never allowed in the OCR worker'); }
  });
})();
importScripts('/vendor/tesseract.js/__VERSION__/worker.min.js');
