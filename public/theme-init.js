// Applies the saved day/night mode before first paint (external file: CSP allows no inline scripts).
(function () {
  try {
    var m = JSON.parse(localStorage.getItem('mode') || 'null');
    if (m === 'night') document.documentElement.dataset.mode = 'night';
  } catch (e) { /* no storage: day mode */ }
})();
