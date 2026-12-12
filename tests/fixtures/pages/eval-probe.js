// Test-only page script (see eval-probe.html). Each sink tries to set a flag on window.__probeRan; a blocked sink never
// sets it. Results and every securitypolicyviolation event go to window.__probe for the test to read.
(function () {
  'use strict';
  var out = { violations: [], sinks: {} };
  var ran = (window.__probeRan = {});
  document.addEventListener('securitypolicyviolation', function (e) {
    out.violations.push({ directive: e.effectiveDirective, blocked: e.blockedURI, sample: e.sample, line: e.lineNumber });
  });
  function attempt(name, fn) {
    try { fn(); out.sinks[name] = 'no error'; } catch (e) { out.sinks[name] = e && e.name ? e.name : 'error'; }
  }
  attempt('eval', function () { (0, eval)('window.__probeRan.eval = 1'); });
  attempt('function', function () { new Function('window.__probeRan.fn = 1')(); });
  attempt('timeout', function () { setTimeout('window.__probeRan.timeout = 1', 0); });
  attempt('src', function () { document.createElement('script').src = 'https://evil.example/x.js'; ran.src = 1; });
  attempt('legacy', function () { document.createElement('script').src = '/legacy/legacy-runtime.js'; ran.legacy = 1; });
  var d = document.createElement('div');
  attempt('html', function () { d.innerHTML = '<b>x</b>'; ran.html = 1; });
  attempt('adjacent', function () { d.insertAdjacentHTML('beforeend', '<b>x</b>'); ran.adjacent = 1; });
  out.empty = d.innerHTML;
  window.__probe = out;
})();
