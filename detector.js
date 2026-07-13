// Detector script — injected (as a string) into a hidden BrowserWindow that has
// already rendered a source slide HTML. It locates slide elements across all the
// GridJapan template families, measures the design canvas, and returns
// JSON-serializable data used to rebuild each slide in isolation.
//
// Returns: { ok, mode, canvasW, canvasH, count, headHTML, slides:[{index,label,w,h,bodyHTML}] }

const DETECTOR_SRC = String.raw`(function () {
  try {
    var EXCLUDE = { SCRIPT:1, STYLE:1, TEMPLATE:1, LINK:1, META:1, NOSCRIPT:1, BASE:1 };

    function clean(s){ return (s||'').replace(/\s+/g,' ').trim(); }

    function textLabel(el, i) {
      if (el.getAttribute) {
        var dsl = el.getAttribute('data-screen-label') || el.getAttribute('data-label') || el.getAttribute('aria-label');
        if (dsl && clean(dsl)) return clean(dsl).slice(0, 70);
      }
      var h = el.querySelector && el.querySelector('h1,h2,h3,.title,.sh h2,.headline,[class*="title"],[class*="heading"]');
      if (h && clean(h.textContent)) return clean(h.textContent).slice(0, 70);
      var t = clean(el.textContent);
      if (t) return t.slice(0, 60);
      return 'スライド ' + (i + 1);
    }

    function collectHead() {
      var parts = [];
      document.querySelectorAll('style, link[rel~="stylesheet"], link[rel="preconnect"], link[rel="dns-prefetch"]').forEach(function (n) {
        parts.push(n.outerHTML);
      });
      return parts.join('\n');
    }

    function stripScripts(html){ return (html||'').replace(/<script[\s\S]*?<\/script>/gi, ''); }

    // ---- 1) locate slide elements (priority order) ----
    var slides = [], mode = '';

    var deckStages = Array.prototype.slice.call(document.querySelectorAll('deck-stage'));
    if (deckStages.length) {
      mode = 'deck-stage';
      deckStages.forEach(function (ds) {
        Array.prototype.slice.call(ds.children).forEach(function (c) {
          if (!EXCLUDE[c.tagName] && !c.hasAttribute('data-gjs-ignore')) slides.push(c);
        });
      });
    }

    if (!slides.length) {
      var cls = Array.prototype.slice.call(document.querySelectorAll('.slide')).filter(function (el) {
        return el.classList.contains('slide') && !el.closest('[data-gjs-ignore]');
      });
      if (cls.length) { mode = 'class-slide'; slides = cls; }
    }

    if (!slides.length) {
      var vp = Array.prototype.slice.call(document.querySelectorAll('#deck-viewport > *, .deck-viewport > *, .deck > *'))
        .filter(function (el) { return !EXCLUDE[el.tagName]; });
      if (vp.length) { mode = 'viewport-child'; slides = vp; }
    }

    if (!slides.length) {
      var secs = Array.prototype.slice.call(document.querySelectorAll('section[data-screen-label], section.slide, main > section, body > section'));
      if (secs.length) { mode = 'section'; slides = secs; }
    }

    if (!slides.length) {
      mode = 'page';
      slides = [document.body];
    }

    // ---- 2) measure the design canvas (uniform per file) ----
    var canvasW = 0, canvasH = 0;
    for (var k = 0; k < slides.length; k++) {
      if (slides[k].offsetWidth > 0 && slides[k].offsetHeight > 0) {
        canvasW = slides[k].offsetWidth; canvasH = slides[k].offsetHeight; break;
      }
    }
    if (!canvasW) {
      // everything hidden (e.g. Template B .slide{display:none}); reveal one to measure
      var el0 = slides[0], prev = el0.getAttribute('style') || '';
      try {
        el0.style.setProperty('display', 'block', 'important');
        el0.style.setProperty('visibility', 'hidden', 'important');
        el0.style.setProperty('position', 'static', 'important');
        canvasW = el0.offsetWidth; canvasH = el0.offsetHeight;
      } catch (e) {}
      if (prev) el0.setAttribute('style', prev); else el0.removeAttribute('style');
    }
    if (!canvasW || !canvasH) { canvasW = 1280; canvasH = 720; }

    var headHTML = collectHead();

    // ---- 3) serialize each slide ----
    var out = slides.map(function (el, i) {
      var w = el.offsetWidth, h = el.offsetHeight;
      if (mode === 'page') { w = el.scrollWidth || canvasW; h = el.scrollHeight || canvasH; }
      if (!w) w = canvasW;
      if (!h) h = canvasH;
      return {
        index: i,
        label: textLabel(el, i),
        w: Math.round(w),
        h: Math.round(h),
        bodyHTML: stripScripts(el.outerHTML)
      };
    });

    return { ok: true, mode: mode, canvasW: Math.round(canvasW), canvasH: Math.round(canvasH), count: out.length, headHTML: headHTML, slides: out };
  } catch (err) {
    return { ok: false, error: String((err && err.stack) || err) };
  }
})();`;

module.exports = { DETECTOR_SRC };
