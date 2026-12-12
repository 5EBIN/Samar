// Localkit entry for Next's bundled workers (copied to /vendor/localkit/1.0.0/worker-boot.js by scripts/vendor.mjs).
// Turbopack starts a worker with /_next/static/chunks/turbopack-worker-<hash>.js#params=<chunk list>, and that bootstrap
// loads the chunks with importScripts. The site's CSP requires Trusted Types for scripts, and a worker starts with no
// policy, so those calls were refused and no tool's worker could start (found in a real Chromium, 2026-12-12).
// The page's default policy (public/tt-policy.js) checks the chunk list and sends the worker here instead, with the
// bootstrap's name in ?boot= and the same #params. This file creates the worker's default policy first, then runs
// Turbopack's unchanged bootstrap, which reads #params from this worker's own address.
(function () {
  'use strict';
  var tt = self.trustedTypes;
  var boot = new URL(self.location.href).searchParams.get('boot') || '';
  if (!/^turbopack-worker-[\w-]{1,64}$/.test(boot)) throw new TypeError('Blocked worker bootstrap: ' + boot);
  var OK = [
    /^\/_next\/static\/[\w.\/~-]+\.js$/,
    /^\/vendor\/[a-z0-9.-]+\/\d+\.\d+\.\d+(?:[\w.-]*)\/[\w.\/-]+\.m?js$/
  ];
  if (tt && tt.createPolicy) {
    tt.createPolicy('default', {
      createScriptURL: function (s) {
        var str = String(s);
        var u = new URL(str, self.location.href);
        if (u.origin !== self.location.origin || u.search || u.hash || str.indexOf('..') >= 0 || u.pathname.indexOf('..') >= 0) throw new TypeError('Blocked script URL: ' + s);
        for (var i = 0; i < OK.length; i++) if (OK[i].test(u.pathname)) return u.href;
        throw new TypeError('Blocked script URL: ' + s);
      },
      createScript: function () { throw new TypeError('Blocked: script text is never allowed'); },
      createHTML: function () { throw new TypeError('Blocked: HTML is never allowed in a worker'); }
    });
  }
  importScripts('/_next/static/chunks/' + boot + '.js');
})();
