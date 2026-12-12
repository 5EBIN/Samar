// Localkit Trusted Types default policy. It runs only for sinks that get a plain string:
// - Script URLs: only same-origin /vendor/*.js|.mjs, Next's own /_next/static chunks and /sw.js
//   (Next's runtime sets script.src and calls new Worker with plain strings, so this part stays).
// - HTML: always refused. The app writes HTML only as TrustedHTML from DOMPurify's own policy (core/trusted-html.ts).
// - Script text (eval-like sinks): always refused.
(function () {
  'use strict';
  var tt = window.trustedTypes;
  if (!tt || !tt.createPolicy) return;
  var SCRIPT_PATHS = [
    /^\/vendor\/[a-z0-9.-]+\/\d+\.\d+\.\d+(?:[\w.-]*)\/[\w.\/-]+\.m?js$/,
    /^\/_next\/static\/[\w.\/~-]+\.js$/,
    /^\/sw\.js$/
  ];
  function scriptUrl(input) {
    var s = String(input);
    var u;
    try { u = new URL(s, location.href); } catch (e) { u = null; }
    if (!u || u.origin !== location.origin || u.search || u.hash || s.indexOf('..') >= 0 || u.pathname.indexOf('..') >= 0) throw new TypeError('Blocked script URL: ' + s);
    for (var i = 0; i < SCRIPT_PATHS.length; i++) if (SCRIPT_PATHS[i].test(u.pathname)) return s;
    throw new TypeError('Blocked script URL: ' + s);
  }
  var policy = tt.createPolicy('default', {
    createHTML: function () { throw new TypeError('Blocked: raw HTML is never written; use DOMPurify\'s TrustedHTML'); },
    createScriptURL: scriptUrl,
    createScript: function () { throw new TypeError('Blocked: script text is never allowed'); }
  });
  Object.defineProperty(window, '__lkTT', { value: Object.freeze({ policy: policy, scriptUrl: scriptUrl }), writable: false, configurable: false });
})();
