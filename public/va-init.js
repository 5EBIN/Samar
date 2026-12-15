// Vercel Web Analytics, page views only (Sebin, 2026-12-15; docs/DECISIONS.md). Runs before /_vercel/insights/script.js
// (both are deferred, so they run in document order). It sets up the queue that Vercel's script reads and registers
// beforeSend, which Vercel's script calls with every event before sending it:
//  - anything but a page view (custom events) is dropped;
//  - the reported address is cut to origin + path: no query string, no hash;
//  - an address on another origin is dropped;
//  - nothing is sent when the browser sends Global Privacy Control (the privacy page, section 7, promises this).
// No tool writes user content into the address (tests/e2e/analytics.spec.ts checks this), so the path is only the route.
(function () {
  if (window.va) return;
  window.va = function () { (window.vaq = window.vaq || []).push(Array.prototype.slice.call(arguments)); };
  window.va('beforeSend', function (event) {
    if (navigator.globalPrivacyControl === true) return null;
    if (!event || event.type !== 'pageview' || typeof event.url !== 'string') return null;
    var u;
    try { u = new URL(event.url, location.href); } catch (e) { return null; }
    if (u.origin !== location.origin) return null;
    return { type: 'pageview', url: u.origin + u.pathname };
  });
})();
