#!/usr/bin/env python3
# Bundle the GridJapan design catalogs into the app.
#
# Reads the palette JSONs that generate スライドデザインガイド/デザインカタログ_*.html
# and emits designs-data.js (committed, so the app never needs the vault at runtime).
# Colour derivation is ported verbatim from カタログ生成/make_catalog.py so a design
# in this app looks like the same design in the catalogs.
#
#   python3 tools/build-designs.py [--guide <スライドデザインガイドのパス>]

import argparse, colorsys, json, os, re, sys

DEF_GUIDE = os.path.expanduser('~/claude/context/gj-context-vault/スライドデザインガイド')

# ---------------------------------------------------------------- colour utils (make_catalog.py)
def rgb(h):
    h = h.lstrip('#')
    if len(h) == 3: h = ''.join(c * 2 for c in h)
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def hx(t): return '#%02X%02X%02X' % tuple(max(0, min(255, round(v))) for v in t)

def lum(h):
    r, g, b = [v / 255 for v in rgb(h)]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b

def ink_on(h): return '#111111' if lum(h) > 0.60 else '#FFFFFF'

def mix(h, t, p):
    a, b = rgb(h), rgb(t)
    return hx(tuple(x + (y - x) * p for x, y in zip(a, b)))

def ontext(h):
    """白地で読める文字色に。色相・彩度を保ち輝度だけ落とす（相対輝度<=0.40）。"""
    r, g, b = [v / 255 for v in rgb(h)]
    hh, ll, ss = colorsys.rgb_to_hls(r, g, b)
    if ss < 0.12: ss = 0.0
    for _ in range(80):
        rr, gg, bb = colorsys.hls_to_rgb(hh, ll, ss)
        if 0.2126 * rr + 0.7152 * gg + 0.0722 * bb <= 0.40: break
        ll -= 0.02
        if ll < 0.05: break
    rr, gg, bb = colorsys.hls_to_rgb(hh, max(ll, 0.05), ss)
    return hx((rr * 255, gg * 255, bb * 255))

def short(note, limit=90):
    s = re.sub(r'\([^)]*\)', '', note or '')
    s = re.sub(r'#[0-9A-Fa-f]{3,6}', '', s)
    s = re.sub(r'\s+', ' ', s).strip(' .;,')
    if len(s) > limit: s = s[:limit].rstrip() + '…'
    return s

def slug(s):
    s = re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')
    return s or 'x'

# ---------------------------------------------------------------- palette -> design entry
def derive(name, group, prim, sec, bg, note='', idbase=None):
    prim = prim or '#2C2DAA'
    sec = sec or prim
    bg = bg or '#FFFFFF'
    dark = lum(bg) < 0.5
    return {
        'id': group['id'] + '-' + slug(idbase or name),
        'name': name,
        'group': group['id'],
        'primary': prim,
        'secondary': sec,
        'bg': bg,
        'dark': dark,
        'ink': '#F2F2F2' if dark else '#1A1A1A',
        'inkSub': mix('#F2F2F2' if dark else '#1A1A1A', bg, 0.38),
        'heading': mix(prim, '#ffffff', 0.35) if dark else ontext(prim),
        'accent': mix(sec, '#ffffff', 0.35) if dark else ontext(sec),
        'surface': 'rgba(255,255,255,.08)' if dark else '#FFFFFF',
        'border': 'rgba(255,255,255,.24)' if dark else mix(bg, '#000000', 0.16),
        'bar': prim,
        'onBar': ink_on(prim),
        'note': short(note)
    }

GROUPS = [
    {'id': 'pds', 'label': 'モダン/トレンド', 'src': 'corazzon/pptx-design-styles',
     'license': 'MIT（README記載）／ 帰属 TodayCode・corazzon'},
    {'id': 'beautiful', 'label': 'Web/デッキ', 'src': 'zarazhangrui/beautiful-html-templates',
     'license': 'MIT / (c) 2026 Zara Zhang'},
    {'id': 'beamer', 'label': '学術/堅め', 'src': 'wzpan/BeamerStyleSlides',
     'license': 'MIT / (c) 2018 Joseph Pan'},
    {'id': 'ppt', 'label': 'コーポレート', 'src': 'hornhuang/ppt_themes',
     'license': 'MIT / (c) 2022 hornhuang（本家READMEが非原创と自己申告・意匠採用は要出自確認）'}
]
G = {g['id']: g for g in GROUPS}

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--guide', default=DEF_GUIDE)
    ap.add_argument('--out', default=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'designs-data.js'))
    a = ap.parse_args()
    gen = os.path.join(a.guide, 'カタログ生成')
    if not os.path.isdir(gen):
        sys.exit('カタログ生成フォルダが見つかりません: ' + gen)
    rd = lambda *p: json.load(open(os.path.join(gen, *p), encoding='utf-8'))
    sys.path.insert(0, gen)
    import objlib  # taste tables: which decorative objects suit which design

    out = []

    # 1) pptx-design-styles (name / primary / secondary / background / note)
    for r in rd('配色_pptx-design-styles.json'):
        d = derive(r['name'], G['pds'], r.get('primary'), r.get('secondary'), r.get('background'), r.get('note'))
        d['deco'] = objlib.PDS_TASTE.get(r['name']) or objlib.LINE
        out.append(d)

    # 2) beautiful-html-templates — its catalog carries the full design tokens
    #    (--bg/--ink/--a1/--a2/--surf/--bd + fonts), so read those and cross-check
    #    against the palette JSON instead of re-deriving.
    tri = rd('配色_3リポ統合.json')
    beautiful = [r for r in tri if r.get('repo') == 'beautiful']
    cat = open(os.path.join(a.guide, 'デザインカタログ_beautiful-html-templates.html'), encoding='utf-8').read()
    # NB: the style attribute itself contains double quotes (font stacks), so match
    # up to the attribute-closing `">` rather than the first quote.
    blocks = re.findall(r'<section style="(--bg:.*?)">[\s\S]*?<h2>([^<]+)</h2>\s*<span class="tl">([^<]*)<', cat)
    if len(blocks) != len(beautiful):
        sys.exit('beautiful: 件数不一致 catalog=%d palette=%d' % (len(blocks), len(beautiful)))
    for i, (vars_, nm, tl) in enumerate(blocks):
        v = dict(re.findall(r'(--[a-z0-9]+):\s*([^;]+)', vars_))
        pj = beautiful[i]
        if (v.get('--a1', '')).upper() != (pj.get('c1') or '').upper() or (v.get('--bg', '')).upper() != (pj.get('bg') or '').upper():
            sys.exit('beautiful: 対応検証に失敗 #%d %s' % (i, nm))
        d = derive(nm.strip(), G['beautiful'], v.get('--a1'), v.get('--a2'), v.get('--bg'), tl)
        d['ink'] = v.get('--ink', d['ink'])
        d['surface'] = v.get('--surf', d['surface'])
        bd = re.search(r'(#[0-9A-Fa-f]{6,8}|rgba?\([^)]*\))', v.get('--bd', ''))
        if bd: d['border'] = bd.group(1)
        if v.get('--rad'): d['radius'] = v['--rad'].strip()
        d['fonts'] = re.sub(r'\s+', ' ', (v.get('--hf', '') + ' / ' + v.get('--bf', '')).replace('"', '')).strip(' /')
        d['deco'] = objlib.taste_beautiful(nm, d['dark'])
        out.append(d)

    # 3) BeamerStyleSlides (key = "collection/colortheme")
    for r in rd('beamer', '配色_BeamerStyleSlides.json'):
        nm = r['key'].replace('/', ' × ')
        d = derive(nm, G['beamer'], r.get('prim'), r.get('accent1') or r.get('sec'), '#FFFFFF')
        d['deco'] = objlib.BEAMER_TASTE
        out.append(d)

    # 4) ppt_themes — names are Chinese (slug would be empty), so the id and the
    #    latin subtitle come from the English gloss that opens each note.
    for i, r in enumerate(rd('配色_ppt_themes.json')):
        note = r.get('note') or ''
        gloss = re.split(r'[—\-–]', note)[0].strip() if note else ''
        d = derive(r['name'], G['ppt'], r.get('primary'), r.get('secondary'), r.get('background'), note,
                   idbase=(gloss or ('theme-%02d' % (i + 1))))
        if gloss: d['nameEn'] = gloss
        d['deco'] = objlib.taste_hornhuang(r['name'], d['dark'])
        out.append(d)

    seen = {}
    for d in out:
        if d['id'] in seen:
            n = seen[d['id']] = seen[d['id']] + 1
            d['id'] += '-' + str(n)
        else:
            seen[d['id']] = 1

    body = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
    groups = json.dumps(GROUPS, ensure_ascii=False, separators=(',', ':'))
    js = (
        '// GENERATED by tools/build-designs.py — do not edit by hand.\n'
        '// Source: スライドデザインガイド/カタログ生成/配色_*.json（GridJapan デザインカタログと同じ配色データ）\n'
        '// 意匠の出典・ライセンスは各グループの src / license を参照（表示必須）。\n'
        '(function (root, factory) {\n'
        '  var api = factory();\n'
        '  if (typeof module !== "undefined" && module.exports) module.exports = api;\n'
        '  root.GJDesignData = api;\n'
        '})(typeof globalThis !== "undefined" ? globalThis : this, function () {\n'
        '  return { groups: ' + groups + ', designs: ' + body + ' };\n'
        '});\n'
    )
    open(a.out, 'w', encoding='utf-8').write(js)
    per = {}
    for d in out: per[d['group']] = per.get(d['group'], 0) + 1
    print('wrote %s: %d designs %s' % (a.out, len(out), per))

if __name__ == '__main__':
    main()
