// Decorative objects for a single slide — a JS port of the vault's
// スライドデザインガイド/カタログ生成/objlib.py (42 objects + taste filter + scatter).
// Shared by the live preview (renderer) and the file edit (main -> claude) so the
// markup the user previewed is exactly what gets written into the HTML.
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.GJDecos = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  // ---------------------------------------------------------------- colour utils
  function rgb(h) {
    h = String(h || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
  }
  // python's round(): half-to-even, so ported output matches objlib.py byte for byte
  function rnd(v) {
    var f = Math.floor(v), d = v - f;
    if (d > 0.5) return f + 1;
    if (d < 0.5) return f;
    return (f % 2 === 0) ? f : f + 1;
  }
  function hx(a) {
    return '#' + a.map(function (v) {
      v = Math.max(0, Math.min(255, rnd(v)));
      return (v < 16 ? '0' : '') + v.toString(16).toUpperCase();
    }).join('');
  }
  function lum(h) { var c = rgb(h).map(function (v) { return v / 255; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
  function light(h, p) { return hx(rgb(h).map(function (x) { return x + (255 - x) * p; })); }
  function dark(h, p) { return hx(rgb(h).map(function (x) { return x * (1 - p); })); }
  var fl = Math.floor, tr = Math.trunc, mx = Math.max;

  function svg(inner, s, vb) {
    vb = vb || 100;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 ' + vb + ' ' + vb +
      '" fill="none" style="display:block;overflow:visible">' + inner + '</svg>';
  }

  // ---------------------------------------------------------------- 42 objects
  // each: (s, c1, c2, ink) -> HTML, roughly s x s, origin at 0,0
  var OBJ = {
    blob: function (s, c1) { return '<div style="width:' + s + 'px;height:' + s + 'px;border-radius:46% 54% 60% 40%/50% 46% 54% 50%;background:' + c1 + '"></div>'; },
    orb: function (s, c1) { return '<div style="width:' + s + 'px;height:' + s + 'px;border-radius:50%;background:radial-gradient(circle at 35% 32%,' + light(c1, .5) + ',' + c1 + ' 70%);box-shadow:0 0 ' + fl(s / 3) + 'px ' + c1 + '55"></div>'; },
    hardblock: function (s, c1, c2) { return '<div style="width:' + s + 'px;height:' + s + 'px;background:' + c2 + ';border:' + mx(3, fl(s / 14)) + 'px solid #111;box-shadow:' + fl(s / 9) + 'px ' + fl(s / 9) + 'px 0 #111"></div>'; },
    tri: function (s, c1) { return '<div style="width:0;height:0;border-left:' + fl(s / 2) + 'px solid transparent;border-right:' + fl(s / 2) + 'px solid transparent;border-bottom:' + tr(s * 0.86) + 'px solid ' + c1 + '"></div>'; },
    dot: function (s, c1) { return '<div style="width:' + s + 'px;height:' + s + 'px;border-radius:50%;background:' + c1 + '"></div>'; },
    ring: function (s, c1) { return '<div style="width:' + s + 'px;height:' + s + 'px;border-radius:50%;border:' + mx(3, fl(s / 8)) + 'px solid ' + c1 + '"></div>'; },
    concentric: function (s, c1, c2) {
      return '<div style="width:' + s + 'px;height:' + s + 'px;border-radius:50%;border:' + mx(2, fl(s / 16)) + 'px solid ' + c1 + ';display:flex;align-items:center;justify-content:center">' +
        '<div style="width:' + tr(s * 0.6) + 'px;height:' + tr(s * 0.6) + 'px;border-radius:50%;border:' + mx(2, fl(s / 16)) + 'px solid ' + c2 + '"></div></div>';
    },
    diamond: function (s, c1) { return '<div style="width:' + tr(s * 0.72) + 'px;height:' + tr(s * 0.72) + 'px;background:' + c1 + ';transform:rotate(45deg);margin:' + tr(s * 0.14) + 'px"></div>'; },
    zigzag: function (s, c1) { return svg('<polyline points="5,70 25,30 45,70 65,30 85,70" stroke="' + c1 + '" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>', s); },
    wave: function (s, c1) { return svg('<path d="M5 55 Q22 30 40 55 T75 55 T110 55" stroke="' + c1 + '" stroke-width="9" stroke-linecap="round"/>', s); },
    sparkle: function (s, c1) { return svg('<path d="M50 5 C54 35 65 46 95 50 C65 54 54 65 50 95 C46 65 35 54 5 50 C35 46 46 35 50 5Z" fill="' + c1 + '"/>', s); },
    star5: function (s, c1) {
      var p = [];
      for (var k = 0; k < 5; k++) {
        var a = (-90 + 72 * k) * Math.PI / 180, b = (-90 + 72 * k + 36) * Math.PI / 180;
        p.push((50 + 42 * Math.cos(a)).toFixed(2) + ',' + (50 + 42 * Math.sin(a)).toFixed(2) + ' ' +
          (50 + 17 * Math.cos(b)).toFixed(2) + ',' + (50 + 17 * Math.sin(b)).toFixed(2));
      }
      return svg('<polygon points="' + p.join(' ') + '" fill="' + c1 + '"/>', s);
    },
    burst: function (s, c1, c2) {
      var n = 12, p = [];
      for (var k = 0; k < n * 2; k++) {
        var r = (k % 2 === 0) ? 48 : 33, a = k * 180 / n * Math.PI / 180;
        p.push((50 + r * Math.cos(a)).toFixed(2) + ',' + (50 + r * Math.sin(a)).toFixed(2));
      }
      return svg('<polygon points="' + p.join(' ') + '" fill="' + c2 + '"/><circle cx="50" cy="50" r="20" fill="' + c1 + '"/>', s);
    },
    chip: function (s, c1) {
      var w = tr(s * 1.6), h = mx(20, tr(s * 0.5));
      return '<div style="width:' + w + 'px;height:' + h + 'px;border-radius:' + fl(h / 2) + 'px;background:' + c1 +
        ';display:flex;align-items:center;justify-content:center;color:' + (lum(c1) < .5 ? light(c1, .85) : dark(c1, .6)) +
        ';font:700 ' + mx(10, fl(h / 2)) + 'px system-ui">MINI</div>';
    },
    pill: function (s, c1) {
      var w = tr(s * 1.5), h = mx(16, tr(s * 0.42));
      return '<div style="width:' + w + 'px;height:' + h + 'px;border-radius:' + fl(h / 2) + 'px;border:' + mx(2, fl(h / 8)) + 'px solid ' + c1 + '"></div>';
    },
    ticket: function (s, c1) {
      var w = tr(s * 1.7), h = mx(26, tr(s * 0.62));
      return '<div style="position:relative;width:' + w + 'px;height:' + h + 'px;background:' + c1 + ';border-radius:6px">' +
        '<div style="position:absolute;left:' + tr(w * 0.62) + 'px;top:-5px;width:10px;height:10px;border-radius:50%;background:#fff"></div>' +
        '<div style="position:absolute;left:' + tr(w * 0.62) + 'px;bottom:-5px;width:10px;height:10px;border-radius:50%;background:#fff"></div></div>';
    },
    tape: function (s, c1) {
      var w = tr(s * 1.9), h = mx(20, tr(s * 0.5));
      return '<div style="width:' + w + 'px;height:' + h + 'px;background:' + c1 + ';opacity:.72;clip-path:polygon(3% 0,100% 6%,97% 100%,0 94%)"></div>';
    },
    pin: function (s, c1) { return svg('<circle cx="50" cy="38" r="26" fill="' + c1 + '"/><circle cx="43" cy="31" r="8" fill="' + light(c1, .6) + '"/><rect x="46" y="60" width="8" height="34" rx="4" fill="' + dark(c1, .3) + '"/>', s); },
    clip: function (s, c1) { return svg('<path d="M35 20 v45 a15 15 0 0 0 30 0 v-38 a9 9 0 0 0 -18 0 v40" stroke="' + c1 + '" stroke-width="8" stroke-linecap="round"/>', s); },
    arrow: function (s, c1) { return svg('<path d="M12 50 H80 M60 30 L82 50 L60 70" stroke="' + c1 + '" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>', s); },
    chevron: function (s, c1) { return svg('<path d="M30 20 L60 50 L30 80 M55 20 L85 50 L55 80" stroke="' + c1 + '" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>', s); },
    plus: function (s, c1) { return svg('<path d="M50 15 V85 M15 50 H85" stroke="' + c1 + '" stroke-width="12" stroke-linecap="round"/>', s); },
    cross: function (s, c1) { return svg('<path d="M22 22 L78 78 M78 22 L22 78" stroke="' + c1 + '" stroke-width="12" stroke-linecap="round"/>', s); },
    asterisk: function (s, c1) {
      return svg([0, 60, 120].map(function (a) {
        return '<path d="M50 12 V88" stroke="' + c1 + '" stroke-width="11" stroke-linecap="round" transform="rotate(' + a + ' 50 50)"/>';
      }).join(''), s);
    },
    quote: function (s, c1) { return svg('<text x="8" y="78" font-size="96" font-family="Georgia,serif" font-weight="900" fill="' + c1 + '">&#8220;</text>', s); },
    bubble: function (s, c1) {
      return '<div style="position:relative;width:' + s + 'px;height:' + tr(s * 0.72) + 'px;background:' + c1 + ';border-radius:' + fl(s / 6) + 'px">' +
        '<div style="position:absolute;left:' + fl(s / 5) + 'px;bottom:-' + fl(s / 7) + 'px;width:0;height:0;border-left:' + fl(s / 7) + 'px solid transparent;border-top:' + fl(s / 5) + 'px solid ' + c1 + '"></div></div>';
    },
    ribbon: function (s, c1) {
      var w = tr(s * 1.7), h = mx(22, tr(s * 0.5));
      return '<div style="width:' + w + 'px;height:' + h + 'px;background:' + c1 + ';clip-path:polygon(0 0,100% 0,100% 100%,0 100%,' + fl(h / 2) + 'px 50%)"></div>';
    },
    tag: function (s, c1) { return svg('<path d="M12 40 L55 12 L92 49 L49 92 L12 55 Z" fill="' + c1 + '"/><circle cx="34" cy="40" r="7" fill="#fff"/>', s); },
    dring: function (s, c1) { return '<div style="width:' + s + 'px;height:' + s + 'px;border-radius:50%;border:' + mx(2, fl(s / 12)) + 'px dashed ' + c1 + '"></div>'; },
    cluster: function (s, c1, c2) {
      var d = mx(5, fl(s / 7)), cells = '';
      for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) {
        cells += '<div style="width:' + d + 'px;height:' + d + 'px;border-radius:50%;background:' + ((i + j) % 2 === 0 ? c1 : c2) +
          ';position:absolute;left:' + (i * d * 1.7) + 'px;top:' + (j * d * 1.7) + 'px"></div>';
      }
      return '<div style="position:relative;width:' + s + 'px;height:' + s + 'px">' + cells + '</div>';
    },
    isocube: function (s, c1) { return svg('<path d="M50 12 L88 33 V70 L50 91 L12 70 V33 Z" stroke="' + c1 + '" stroke-width="5"/><path d="M50 12 V50 M50 50 L88 33 M50 50 L12 33" stroke="' + c1 + '" stroke-width="5"/>', s); },
    fan: function (s, c1) {
      var bars = '';
      for (var k = 0; k < 5; k++) bars += '<div style="width:' + mx(4, fl(s / 12)) + 'px;height:' + tr(s * (0.4 + 0.5 * Math.abs(2 - k) / 2)) + 'px;background:' + c1 + '"></div>';
      return '<div style="display:flex;gap:' + mx(2, fl(s / 22)) + 'px;align-items:flex-end;height:' + s + 'px">' + bars + '</div>';
    },
    pane: function (s, c1) { return '<div style="width:' + s + 'px;height:' + s + 'px;background:' + c1 + ';border:' + mx(3, fl(s / 12)) + 'px solid #111"></div>'; },
    half: function (s, c1, c2) { return '<div style="width:' + s + 'px;height:' + fl(s / 2) + 'px;border-radius:' + s + 'px ' + s + 'px 0 0;background:linear-gradient(180deg,' + c2 + ',' + c1 + ')"></div>'; },
    bolt: function (s, c1) { return svg('<path d="M55 8 L28 55 H48 L42 92 L74 40 H52 Z" fill="' + c1 + '"/>', s); },
    check: function (s, c1) { return svg('<path d="M20 52 L42 74 L82 26" stroke="' + c1 + '" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>', s); },
    gem: function (s, c1) { return svg('<path d="M28 20 H72 L92 44 L50 92 L8 44 Z" fill="' + c1 + '"/><path d="M28 20 L50 44 L72 20 M8 44 H92 M50 44 V92" stroke="' + light(c1, .55) + '" stroke-width="3"/>', s); },
    bracket: function (s, c1) { return svg('<path d="M35 15 H18 V85 H35 M65 15 H82 V85 H65" stroke="' + c1 + '" stroke-width="8" stroke-linecap="round"/>', s); },
    flag: function (s, c1, c2) { return svg('<path d="M25 12 V90" stroke="' + c1 + '" stroke-width="7" stroke-linecap="round"/><path d="M28 16 H82 L70 32 L82 48 H28 Z" fill="' + c2 + '"/>', s); },
    gridmini: function (s, c1) {
      var d = mx(4, fl(s / 9)), dots = '';
      for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) {
        dots += '<div style="width:' + d + 'px;height:' + d + 'px;border-radius:50%;background:' + c1 + ';position:absolute;left:' + (i * d * 1.6) + 'px;top:' + (j * d * 1.6) + 'px;opacity:.9"></div>';
      }
      return '<div style="position:relative;width:' + s + 'px;height:' + s + 'px">' + dots + '</div>';
    },
    coin: function (s, c1) { return '<div style="width:' + s + 'px;height:' + s + 'px;border-radius:50%;background:' + c1 + ';border:' + mx(2, fl(s / 12)) + 'px solid ' + light(c1, .5) + ';box-shadow:inset 0 0 ' + fl(s / 5) + 'px ' + dark(c1, .25) + '"></div>'; },
    stripe: function (s, c1) { return '<div style="width:' + tr(s * 1.4) + 'px;height:' + mx(14, fl(s / 3)) + 'px;background:repeating-linear-gradient(45deg,' + c1 + ' 0 8px,transparent 8px 16px)"></div>'; }
  };

  // ---------------------------------------------------------------- taste sets
  var SOFT = ['orb', 'blob', 'half', 'coin', 'cluster', 'wave', 'bubble', 'dring'];
  var LINE = ['ring', 'concentric', 'dring', 'gridmini', 'plus', 'cross', 'chevron', 'bracket', 'wave', 'dot', 'diamond'];
  var ACADEMIC = ['dot', 'ring', 'concentric', 'dring', 'plus', 'cross', 'chevron', 'bracket', 'gridmini', 'diamond'];
  var NEON = ['orb', 'star5', 'sparkle', 'burst', 'bolt', 'dring', 'ring', 'plus', 'cross'];
  var DEFAULT_LIGHT = ['dot', 'ring', 'plus', 'diamond', 'concentric', 'bracket', 'chevron', 'star5'];
  var DEFAULT_DARK = ['dot', 'ring', 'plus', 'diamond', 'concentric', 'bracket', 'chevron', 'sparkle'];

  // margin-leaning anchors on the design canvas (avoid the text block in the middle)
  var ANCHORS = [[42, 104], [120, 150], [26, 306], [64, 486], [158, 568], [1032, 112], [1052, 262], [1008, 150],
    [996, 596], [512, 60], [712, 54], [300, 694], [612, 696], [214, 690], [880, 690]];

  // deterministic PRNG so a seed reproduces the same scatter
  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Build `count` decoration items. `used` are anchor indices already taken, so
  // "add more" never stacks a new object on an existing one.
  function scatter(opts) {
    var rand = mulberry(opts.seed || 1);
    var cols = (opts.colors || []).filter(Boolean);
    if (!cols.length) cols = ['#2f9fde', '#77cbc9', '#19d359'];
    var names = (opts.allowed || []).filter(function (n) { return OBJ[n]; });
    if (!names.length) names = opts.dark ? DEFAULT_DARK : DEFAULT_LIGHT;
    var w = opts.w || 1080, h = opts.h || 720;
    var used = opts.used || [];
    var order = ANCHORS.map(function (_, i) { return i; }).filter(function (i) { return used.indexOf(i) < 0; });
    for (var i = order.length - 1; i > 0; i--) { // fisher-yates with the seeded rng
      var j = Math.floor(rand() * (i + 1));
      var t = order[i]; order[i] = order[j]; order[j] = t;
    }
    var ri = function (lo, hi) { return lo + Math.floor(rand() * (hi - lo + 1)); };
    var pick = function (arr) { return arr[Math.floor(rand() * arr.length)]; };
    var out = [];
    for (var k = 0; k < Math.min(opts.count || 0, order.length); k++) {
      var ai = order[k];
      var ax = ANCHORS[ai][0] / 1080 * w, ay = ANCHORS[ai][1] / 720 * h;
      var x = Math.round(ax + ri(-22, 22)), y = Math.round(ay + ri(-20, 20));
      var s = ri(20, 46), rot = ri(-30, 30);
      var name = pick(names);
      var op = pick([1, 1, 0.92, 0.82]);
      out.push({
        anchor: ai, name: name,
        html: '<div class="gjs-deco" style="left:' + x + 'px;top:' + y + 'px;transform:rotate(' + rot + 'deg);opacity:' + op + '">' +
          OBJ[name](s, pick(cols), pick(cols), '#111') + '</div>'
      });
    }
    return out;
  }

  var LAYER_CLASS = 'gjs-deco-layer';
  var ATTR = 'data-gjs-deco';
  // negative z-index keeps the objects above the slide's own background but behind
  // its text; isolation pins that stacking context to the slide itself
  var CSS = '[' + ATTR + ']{position:relative;isolation:isolate;}\n' +
    '.' + LAYER_CLASS + '{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:-1;}\n' +
    '.' + LAYER_CLASS + ' .gjs-deco{position:absolute;line-height:0;}';

  function layerHTML(items) {
    if (!items || !items.length) return '';
    return '<div class="' + LAYER_CLASS + '" aria-hidden="true">' +
      items.map(function (i) { return i.html; }).join('') + '</div>';
  }
  function styleTag() { return '<style ' + ATTR + '-css="1">\n' + CSS + '\n</style>'; }

  return {
    OBJ: OBJ, ANCHORS: ANCHORS, CSS: CSS, ATTR: ATTR, LAYER_CLASS: LAYER_CLASS,
    MAX: ANCHORS.length,
    sets: { SOFT: SOFT, LINE: LINE, ACADEMIC: ACADEMIC, NEON: NEON },
    defaultSet: function (dark) { return dark ? DEFAULT_DARK : DEFAULT_LIGHT; },
    scatter: scatter, layerHTML: layerHTML, styleTag: styleTag,
    _light: light, _dark: dark, _lum: lum
  };
});
