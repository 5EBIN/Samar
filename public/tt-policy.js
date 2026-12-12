// Localkit Trusted Types default policy. It runs only for sinks that get a plain string:
// - Script URLs: only same-origin /vendor/*.js|.mjs, Next's own /_next/static chunks and /sw.js
//   (Next's runtime sets script.src and calls new Worker with plain strings, so this part stays).
//   One URL may carry a fragment: Turbopack's worker bootstrap, /_next/static/chunks/turbopack-worker-*.js#params=…,
//   whose JSON lists the chunks the worker imports. It passes only if every listed chunk is a same-origin
//   /_next/static/*.js path and the other fields are plain strings or null with no scheme, host or "..". It is then
//   sent to /vendor/localkit/1.0.0/worker-boot.js with the same #params, which gives the worker its own policy first
//   (a worker starts with none, so the bootstrap's importScripts would be refused).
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
  var CHUNK = /^\/_next\/static\/[\w.\/~-]+\.js$/;
  var WORKER_BOOT = '/vendor/localkit/1.0.0/worker-boot.js';
  var BOOT_DIR = '/_next/static/chunks/';
  var BOOTSTRAP = /^\/_next\/static\/chunks\/turbopack-worker-[\w-]+\.js$/;
  function plainField(v) {
    return v === null || (typeof v === 'string' && v.length <= 200 && v.indexOf('..') < 0 && v.indexOf(':') < 0 && v.indexOf('//') < 0 && v.indexOf('\\') < 0);
  }
  // True only for the Turbopack worker bootstrap with a params fragment that names nothing but our own chunks.
  function workerBootstrap(u) {
    if (!BOOTSTRAP.test(u.pathname) || u.hash.indexOf('#params=') !== 0) return false;
    var p;
    try { p = JSON.parse(decodeURIComponent(u.hash.slice(8))); } catch (e) { return false; }
    if (!Array.isArray(p) || p.length < 1 || p.length > 5 || !Array.isArray(p[0]) || p[0].length < 1 || p[0].length > 200) return false;
    for (var i = 0; i < p[0].length; i++) {
      var c = p[0][i];
      if (typeof c !== 'string' || c.indexOf('..') >= 0 || !CHUNK.test(c)) return false;
    }
    for (var j = 1; j < p.length; j++) if (!plainField(p[j])) return false;
    return p.length < 3 || p[2] === null || p[2] === '' || p[2].charAt(0) === '/';
  }
  function scriptUrl(input) {
    var s = String(input);
    var u;
    try { u = new URL(s, location.href); } catch (e) { u = null; }
    if (!u || u.origin !== location.origin || u.search || s.indexOf('..') >= 0 || u.pathname.indexOf('..') >= 0) throw new TypeError('Blocked script URL: ' + s);
    if (u.hash) {
      if (workerBootstrap(u)) return WORKER_BOOT + '?boot=' + u.pathname.slice(BOOT_DIR.length, -3) + u.hash;
      throw new TypeError('Blocked script URL: ' + s);
    }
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
