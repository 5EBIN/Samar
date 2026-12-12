// Test-only page script (see eval-csp-probe.html). Same shape as eval-probe.js, but every string is a TrustedScript.
(function () {
  'use strict';
  var out = { violations: [], sinks: {} };
  window.__probeRan = {};
  document.addEventListener('securitypolicyviolation', function (e) {
    out.violations.push({ directive: e.effectiveDirective, blocked: e.blockedURI, sample: e.sample, line: e.lineNumber });
  });
  var p = window.trustedTypes.createPolicy('dompurify', { createScript: function (s) { return s; } });
  function attempt(name, fn) {
    try { fn(); out.sinks[name] = 'no error'; } catch (e) { out.sinks[name] = e && e.name ? e.name : 'error'; }
  }
  attempt('trusted', function () { out.trusted = p.createScript('1') instanceof window.TrustedScript; });
  attempt('eval', function () { (0, eval)(p.createScript('window.__probeRan.eval = 1')); });
  attempt('function', function () { new Function(p.createScript('window.__probeRan.fn = 1'))(); });
  attempt('timeout', function () { setTimeout(p.createScript('window.__probeRan.timeout = 1'), 0); });
  window.__probe = out;
})();
