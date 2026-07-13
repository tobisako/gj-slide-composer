// Shared builder for an isolated single-slide HTML document.
// Works as a CommonJS module (main process) AND as a browser global (renderer),
// so live preview and exported output use the exact same isolation rules.
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SlideDoc = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  // CSS that neutralises the host deck's fit/scale/hide behaviour and pins the
  // single extracted slide element to fill its own design canvas (w x h).
  function overrideCSS(w, h, fit) {
    var base =
      'html,body{margin:0 !important;padding:0 !important;border:0 !important;background:transparent !important;' +
      'overflow:hidden !important;width:' + w + 'px !important;height:' + h + 'px !important;display:block !important;}' +
      '.gjs-stage{position:relative !important;width:' + w + 'px !important;height:' + h + 'px !important;' +
      'overflow:hidden !important;transform:none !important;box-sizing:border-box !important;display:block !important;' +
      'left:0 !important;top:0 !important;margin:0 !important;}';
    if (!fit) {
      // page fallback (non-slide document): show contents at natural size, scrollable stage
      return 'html,body{margin:0 !important;padding:0 !important;background:#fff;}' +
        '.gjs-stage{position:relative;width:' + w + 'px;min-height:' + h + 'px;overflow:hidden;box-sizing:border-box;}';
    }
    // force the single slide child to fill the canvas, undoing deck-stage transforms
    // (position:fixed / scale) and Template-B hiding (display:none / visibility:hidden)
    base +=
      '.gjs-stage>*{inset:auto !important;top:0 !important;left:0 !important;right:auto !important;bottom:auto !important;' +
      'position:relative !important;margin:0 !important;transform:none !important;visibility:visible !important;' +
      'opacity:1 !important;display:block !important;width:' + w + 'px !important;height:' + h + 'px !important;' +
      'max-width:none !important;max-height:none !important;min-width:0 !important;min-height:0 !important;' +
      'float:none !important;box-sizing:border-box !important;}';
    return base;
  }

  function esc(s) { return String(s == null ? '' : s); }

  // opts: { headHTML, bodyHTML, w, h, fit(bool), baseHref(optional) }
  function buildSrcdoc(opts) {
    var w = opts.w || 1280, h = opts.h || 720;
    var fit = opts.fit !== false;
    var base = opts.baseHref ? '<base href="' + esc(opts.baseHref) + '">' : '';
    return '<!doctype html><html lang="ja"><head><meta charset="utf-8">' +
      base +
      esc(opts.headHTML || '') +
      '<style>' + overrideCSS(w, h, fit) + '</style>' +
      '</head><body><div class="gjs-stage">' + esc(opts.bodyHTML || '') + '</div></body></html>';
  }

  return { overrideCSS: overrideCSS, buildSrcdoc: buildSrcdoc };
});
