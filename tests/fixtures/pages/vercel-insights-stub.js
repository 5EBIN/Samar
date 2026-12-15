// TEST-ONLY stand-in for Vercel's /_vercel/insights/script.js. It is not Vercel's code. The test server serves it at
// that path (scripts/serve-with-headers.mjs, only with --test-pages); the build never contains it, and on Vercel the
// real script answers instead. It copies the documented behaviour that matters for our privacy tests:
//  - reads the window.vaq queue that public/va-init.js fills, including beforeSend;
//  - on load, and on every history.pushState/replaceState and popstate, makes a page-view event of location.href;
//  - window.va('event', {...}) makes a custom event;
//  - passes each event through beforeSend (null drops it) and POSTs the rest as JSON to /_vercel/insights/view or /event,
//    with the page's referrer, as the real script does.
(function () {
  var beforeSend = null, last = null;
  function send(event) {
    if (beforeSend) { try { event = beforeSend(event); } catch (e) { event = null; } }
    if (!event) return;
    var body = JSON.stringify({ o: event.url, r: document.referrer, ts: Date.now(), en: event.name, ed: event.data, sv: 'test-stub' });
    fetch('/_vercel/insights/' + (event.type === 'pageview' ? 'view' : 'event'), { method: 'POST', body: body, keepalive: true, headers: { 'Content-Type': 'text/plain' } });
  }
  function pageview() { if (location.href === last) return; last = location.href; send({ type: 'pageview', url: location.href }); }
  function handle(args) {
    if (args[0] === 'beforeSend') beforeSend = args[1];
    else if (args[0] === 'event') send({ type: 'event', url: location.href, name: args[1] && args[1].name, data: args[1] && args[1].data });
  }
  (window.vaq || []).forEach(handle);
  window.vaq = [];
  window.va = function () { handle(Array.prototype.slice.call(arguments)); };
  ['pushState', 'replaceState'].forEach(function (m) {
    var orig = history[m];
    history[m] = function () { var r = orig.apply(this, arguments); pageview(); return r; };
  });
  addEventListener('popstate', pageview);
  addEventListener('hashchange', function () { last = null; pageview(); });
  pageview();
})();
