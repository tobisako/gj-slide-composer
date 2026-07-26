// Design (theme) application for a SINGLE slide.
// Shared by the live preview (renderer) and the file edit (main -> claude), so
// what the user previews is byte-for-byte the CSS that lands in the HTML file.
//
// A theme is applied by tagging one slide element with data-gjs-theme="<id>" and
// adding a scoped <style> block. Nothing else in the deck is touched, and both
// are trivially removable — which is what makes "this page only" safe.
(function (root, factory) {
  var api = factory(root.GJDesignData || (typeof require !== 'undefined' ? require('./designs-data.js') : { groups: [], designs: [] }));
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.GJDesigns = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DATA) {

  var ATTR = 'data-gjs-theme';
  var byId = {};
  DATA.designs.forEach(function (d) { byId[d.id] = d; });

  // Rules use :where() (zero specificity) + !important: importance beats the
  // deck's own specificity without us having to out-specify unknown selectors.
  function themeCSS(d) {
    if (typeof d === 'string') d = byId[d];
    if (!d) return '';
    var s = '[' + ATTR + '="' + d.id + '"]';
    var w = function (sel) { return s + ' :where(' + sel + ')'; };
    var L = [
      '/* GJ design: ' + d.name + ' (' + d.id + ') */',
      s + '{background:' + d.bg + ' !important;color:' + d.ink + ' !important;}',
      w('p,li,td,th,dd,dt,figcaption,small,label,span,div') + '{color:' + d.ink + ' !important;}',
      w('h1,h2,h3,h4,h5,h6') + '{color:' + d.heading + ' !important;}',
      w('strong,b,em,mark,a,.accent,[class*="accent"],[class*="highlight"]') + '{color:' + d.accent + ' !important;}',
      w('[class*="card"],[class*="box"],[class*="panel"],[class*="tile"],[class*="note"],[class*="bd"]') +
        '{background:' + d.surface + ' !important;border-color:' + d.border + ' !important;}',
      w('hr,table,thead,tbody,tr,td,th,[class*="divider"],[class*="line"]') + '{border-color:' + d.border + ' !important;}',
      w('li::marker') + '{color:' + d.accent + ' !important;}',
      // section header bar / footer follow the GridJapan slide convention (.sh / .sf)
      s + ' :where(.sh,header,[class*="header"]){background:' + d.bar + ' !important;border-color:' + d.border + ' !important;}',
      s + ' :where(.sh,header,[class*="header"]) :where(h1,h2,h3,h4,span,p,small,div){color:' + d.onBar + ' !important;}',
      s + ' :where(.sf,footer,[class*="footer"],[class*="src"],[class*="note"]){color:' + d.inkSub + ' !important;background:transparent !important;}'
    ];
    if (d.radius) L.push(w('[class*="card"],[class*="box"],[class*="panel"],[class*="tile"]') + '{border-radius:' + d.radius + ' !important;}');
    return L.join('\n');
  }

  function styleTag(d) {
    if (typeof d === 'string') d = byId[d];
    if (!d) return '';
    return '<style ' + ATTR + '-css="' + d.id + '">\n' + themeCSS(d) + '\n</style>';
  }

  return {
    ATTR: ATTR,
    groups: DATA.groups,
    designs: DATA.designs,
    get: function (id) { return byId[id] || null; },
    themeCSS: themeCSS,
    styleTag: styleTag
  };
});
