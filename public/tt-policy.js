// Localkit Trusted Types default policy (temporary, approved for the legacy phase; remove when the last tool is ported).
// - HTML sinks: everything goes through DOMPurify (loaded just before this file).
// - Script URLs: only same-origin /vendor/*.js|.mjs, /legacy/legacy-runtime.js and regex-worker.js, Next's own /_next/static chunks and /sw.js.
// - Script text (eval-like sinks): always refused.
// - CSS: style attributes and <style> blocks lose any declaration with url(, expression(, @import or behavior:.
(function () {
  'use strict';
  var tt = window.trustedTypes;
  if (!tt || !tt.createPolicy) return;
  var SCRIPT_PATHS = [
    /^\/vendor\/[a-z0-9.-]+\/\d+\.\d+\.\d+(?:[\w.-]*)\/[\w.\/-]+\.m?js$/,
    /^\/legacy\/(?:legacy-runtime|regex-worker)\.js$/,
    /^\/_next\/static\/[\w.\/~-]+\.js$/,
    /^\/sw\.js$/
  ];
  var URI_OK = /^(?:(?:https?|mailto|tel|blob|data):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i;
  function scriptUrl(input) {
    var s = String(input);
    var u;
    try { u = new URL(s, location.href); } catch (e) { u = null; }
    if (!u || u.origin !== location.origin || u.search || u.hash || s.indexOf('..') >= 0 || u.pathname.indexOf('..') >= 0) throw new TypeError('Blocked script URL: ' + s);
    for (var i = 0; i < SCRIPT_PATHS.length; i++) if (SCRIPT_PATHS[i].test(u.pathname)) return s;
    throw new TypeError('Blocked script URL: ' + s);
  }
  // CSS that can fetch or run code: url(), IE expression(), @import, IE behavior: property.
  // (scroll-behavior is a harmless standard property, so only a bare "behavior:" counts.)
  var CSS_BAD = /url\s*\(|expression\s*\(|@import|(?:^|[^\w-])behavior\s*:/i;
  function cleanDeclarations(css) {
    return String(css).split(';').filter(function (d) { return !CSS_BAD.test(d); }).join(';');
  }
  function cleanStylesheet(css) {
    var out = String(css).replace(/@import[^;]*;?/gi, '');
    return out.replace(/\{([^{}]*)\}/g, function (_, body) { return '{' + cleanDeclarations(body) + '}'; });
  }
  var hooked = null;
  function hook(P) {
    if (hooked === P || !P.addHook) return;
    hooked = P;
    P.addHook('uponSanitizeAttribute', function (node, data) {
      if (data.attrName === 'style') data.attrValue = cleanDeclarations(data.attrValue);
    });
    P.addHook('uponSanitizeElement', function (node, data) {
      if (data.tagName === 'style' && CSS_BAD.test(node.textContent || '')) node.textContent = cleanStylesheet(node.textContent);
    });
  }
  function html(input) {
    var P = window.DOMPurify;
    if (!P || !P.sanitize) return '';
    hook(P);
    return P.sanitize(String(input), { ALLOWED_URI_REGEXP: URI_OK, ADD_TAGS: ['canvas'], ADD_ATTR: ['download', 'target'], FORBID_TAGS: ['form', 'object', 'embed'] });
  }
  var policy = tt.createPolicy('default', {
    createHTML: html,
    createScriptURL: scriptUrl,
    createScript: function () { throw new TypeError('Blocked: script text is never allowed'); }
  });
  Object.defineProperty(window, '__lkTT', { value: Object.freeze({ policy: policy, scriptUrl: scriptUrl }), writable: false, configurable: false });
})();
