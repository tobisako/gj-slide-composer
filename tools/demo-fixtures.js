'use strict';
// Sample decks used by the demo recorders.
//
// Six decks, six deliberately different tastes — cyber, cute/pop, plain business,
// editorial, retro, minimal. Each taste brings its own CSS, its own layout
// archetypes and its own palettes (taken from the bundled design catalog), so the
// thumbnail grid in the demos does not read as one template recoloured.
// Content is invented; nothing here comes from the vault.
const fs = require('fs');
const path = require('path');

const DESIGNS = require('../designs.js');
const DECOS = require('../decos.js');

function rng(seed) { // deterministic: a deck always regenerates identically
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pal = (ids) => ids.map((i) => DESIGNS.get(i)).filter(Boolean);
const rgba = (hex, a) => {
  const h = String(hex).replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
};
const B = 'デモ資料 ／ GJ Slide Composer';
const esc = (s) => String(s).replace(/<[^>]*>/g, '');

// ================================================================ taste: cyber
const CYBER = {
  pool: pal(['pds-cyberpunk-outline', 'pds-scifi-holographic-data', 'pds-aurora-neon-glow',
    'pds-dark-neon-miami', 'pds-glassmorphism', 'pds-architectural-blueprint']),
  css: `
  section.sl{background:var(--bg);color:var(--ink);font-family:'Hiragino Kaku Gothic ProN',sans-serif}
  .glow{position:absolute;border-radius:50%;filter:blur(38px);z-index:0}
  .mesh{position:absolute;inset:-2px;z-index:0;
    background-image:linear-gradient(var(--gl) 1px,transparent 1px),linear-gradient(90deg,var(--gl) 1px,transparent 1px);
    background-size:48px 48px;mask-image:radial-gradient(120% 90% at 50% 40%,#000 35%,transparent 100%)}
  .scan{position:absolute;inset:0;z-index:3;opacity:.3;
    background:repeating-linear-gradient(180deg,rgba(255,255,255,.055) 0 1px,transparent 1px 3px)}
  .kick{font:700 15px/1 ui-monospace,Menlo,monospace;letter-spacing:.3em;color:var(--p);text-transform:uppercase}
  h1{margin:0;font-size:74px;line-height:1.1;font-weight:800;
    background:linear-gradient(92deg,#fff 18%,var(--p) 62%,var(--s));-webkit-background-clip:text;color:transparent;
    filter:drop-shadow(0 0 26px var(--gp))}
  h2{margin:0;font-size:42px;font-weight:800;color:#fff;text-shadow:0 0 24px var(--gp)}
  .lede{font-size:22px;line-height:1.75;color:var(--sub);margin:18px 0 0}
  li{font-size:21px;line-height:1.6;padding:16px 0 16px 30px;position:relative;border-bottom:1px solid var(--hair)}
  li:before{content:"";position:absolute;left:2px;top:26px;width:12px;height:12px;background:var(--p);
    box-shadow:0 0 14px var(--gp);transform:rotate(45deg)}
  .glass{background:var(--pan);border:1px solid var(--hair);border-radius:16px}
  .num{font:800 62px/1 ui-monospace,Menlo,monospace;background:linear-gradient(180deg,var(--p),var(--s));
    -webkit-background-clip:text;color:transparent}
  .tag{font:700 12px/1 ui-monospace,Menlo,monospace;letter-spacing:.2em;color:var(--bg);background:var(--p);
    padding:7px 11px;border-radius:3px}
  .hud{position:absolute;z-index:4;font:600 13px/1 ui-monospace,Menlo,monospace;letter-spacing:.22em;color:var(--p)}
  .sf{position:absolute;font-size:13px;color:var(--sub);z-index:4}
  .huge{position:absolute;font:800 380px/1 ui-monospace,Menlo,monospace;color:transparent;
    -webkit-text-stroke:2px var(--hair);z-index:1}`,
  vars: (d) => ['--bg:' + d.bg, '--ink:' + d.ink, '--p:' + d.primary, '--s:' + d.secondary,
    '--sub:' + rgba(d.ink, .68), '--hair:' + rgba(d.primary, .28), '--pan:' + rgba(d.primary, .07),
    '--gp:' + rgba(d.primary, .45), '--gl:' + rgba(d.primary, .1)].join(';'),
  back: (d, r) => '<div class="mesh"></div>' +
    '<div class="glow" style="left:' + Math.round(-160 + r() * 240) + 'px;top:' + Math.round(-190 + r() * 180) + 'px;width:520px;height:520px;background:' + rgba(d.primary, .5) + '"></div>' +
    '<div class="glow" style="right:' + Math.round(-200 + r() * 200) + 'px;bottom:' + Math.round(-220 + r() * 200) + 'px;width:600px;height:600px;background:' + rgba(d.secondary, .42) + '"></div>' +
    '<div class="scan"></div>',
  layouts: {
    hero: (d, r, c) => `
    <div style="position:absolute;left:0;top:0;width:7px;height:100%;z-index:2;background:linear-gradient(180deg,var(--p),var(--s))"></div>
    <div class="huge" style="right:-58px;bottom:-140px">${c.ghost || 'AI'}</div>
    <div style="position:absolute;left:44px;top:96px;bottom:150px;z-index:4;width:790px;display:flex;flex-direction:column;justify-content:center">
      <div class="kick">${c.kick}</div><h1 style="margin-top:22px">${c.title}</h1>
      <p class="lede" style="max-width:620px">${c.lede}</p></div>
    <div style="position:absolute;left:0;right:0;bottom:0;height:118px;z-index:4;display:flex;align-items:center;
      border-top:1px solid var(--hair);background:${rgba(d.bg, .55)}">
      ${(c.strip || ['SCAN', 'PICK', 'EXPORT']).map((t, i) => `<div style="flex:1;padding:0 30px;border-left:${i ? '1px solid var(--hair)' : '0'}">
        <div class="num" style="font-size:24px">${String(i + 1).padStart(2, '0')}</div>
        <div style="font-size:16px;color:var(--sub);margin-top:6px">${t}</div></div>`).join('')}</div>
    <div class="hud" style="right:38px;top:40px">${c.hud || 'SYSTEM // ONLINE'}</div>`,
    band: (d, r, c) => `
    <div style="position:absolute;left:0;top:0;width:100%;height:172px;z-index:2;
      background:linear-gradient(100deg,${d.primary},${d.secondary});display:flex;align-items:center;padding:0 56px">
      <div><div style="font:700 13px/1 ui-monospace,Menlo,monospace;letter-spacing:.28em;color:${rgba(d.bg, .85)}">${c.kick}</div>
      <h2 style="margin-top:12px;color:${d.bg};text-shadow:none;font-size:38px">${c.title}</h2></div>
      <div style="margin-left:auto;font:800 15px ui-monospace,Menlo,monospace;letter-spacing:.2em;color:${rgba(d.bg, .8)}">${c.tag || ''}</div></div>
    <div style="position:absolute;left:0;right:0;top:200px;bottom:64px;z-index:2;display:flex;gap:3px">
      ${(c.cards || []).map((x, i) => `<div class="glass" style="flex:1;border-radius:0;padding:44px 32px;display:flex;
        flex-direction:column;justify-content:center;background:${rgba(i % 2 ? d.secondary : d.primary, .07)}">
        <div class="num">${x[0]}</div><div style="font-size:20px;line-height:1.7;margin-top:16px">${x[1]}</div></div>`).join('')}</div>
    <div style="position:absolute;left:0;right:0;bottom:0;height:64px;z-index:4;display:flex;align-items:center;
      padding:0 56px;border-top:1px solid var(--hair)"><span class="hud" style="position:static">${c.hud || ''}</span>
      <span class="sf" style="position:static;margin-left:auto">${c.brand}</span></div>`,
    rail: (d, r, c) => `
    <div style="position:absolute;left:0;top:0;width:96px;height:100%;z-index:2;background:${rgba(d.secondary, .14)};
      border-right:1px solid var(--hair)"><div style="position:absolute;left:34px;bottom:44px;writing-mode:vertical-rl;
      transform:rotate(180deg);font:700 13px ui-monospace,Menlo,monospace;letter-spacing:.34em;color:var(--p)">${c.hud || 'DATA'}</div></div>
    <div style="position:absolute;left:158px;right:64px;top:74px;bottom:74px;z-index:4;display:flex;flex-direction:column;justify-content:center">
      <h2>${c.title}</h2><p class="lede" style="max-width:700px">${c.lede}</p>
      <ul style="margin:26px 0 0;padding:0;list-style:none">${(c.items || []).map((t) => '<li>' + t + '</li>').join('')}</ul></div>
    <div class="sf" style="right:96px;bottom:34px">${c.brand}</div>`,
    tiles: (d, r, c) => `
    <div style="position:absolute;inset:0;z-index:2;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:2px">
      ${(c.cards || []).slice(0, 4).map((x, i) => `<div style="padding:56px 46px;background:${rgba(i % 3 === 0 ? d.primary : d.secondary, .08 + (i % 2) * .05)};
        border:1px solid ${rgba(d.primary, .16)};display:flex;flex-direction:column;justify-content:center">
        <div class="num" style="font-size:${44 + (i % 2) * 14}px">${x[0]}</div>
        <div style="font-size:20px;line-height:1.65;margin-top:12px">${x[1]}</div></div>`).join('')}</div>
    <div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:5;background:var(--bg);
      border:1px solid var(--hair);border-radius:999px;padding:14px 30px">
      <span style="font:800 22px/1 'Hiragino Kaku Gothic ProN',sans-serif;color:#fff">${c.title}</span></div>
    <div class="hud" style="left:40px;top:32px">${c.hud || 'GRID'}</div>`
  }
};

// ================================================================ taste: cute / pop
const CUTE = {
  pool: pal(['pds-pastel-soft-ui', 'pds-claymorphism', 'beautiful-daisy-days', 'beautiful-coral',
    'beautiful-playful', 'beautiful-sakura-chroma', 'pds-memphis-pop-pattern']),
  css: `
  section.sl{background:var(--bg);color:var(--ink);
    font-family:'Hiragino Maru Gothic ProN','ヒラギノ丸ゴ ProN','Hiragino Kaku Gothic ProN',sans-serif}
  .dots{position:absolute;inset:0;z-index:0;opacity:.5;
    background-image:radial-gradient(var(--p) 2.5px,transparent 2.6px);background-size:26px 26px}
  .blob{position:absolute;z-index:0;border-radius:48% 52% 44% 56%/54% 46% 54% 46%}
  h1{margin:0;font-size:66px;line-height:1.22;font-weight:800;color:var(--ink);letter-spacing:.01em}
  h1 em{font-style:normal;background:linear-gradient(transparent 58%,var(--hl) 58%)}
  h2{margin:0;font-size:40px;line-height:1.3;font-weight:800;color:var(--ink)}
  .lede{font-size:22px;line-height:1.85;color:var(--sub);margin:16px 0 0}
  .bubble{background:#fff;border:3px solid var(--ink);border-radius:26px;box-shadow:7px 7px 0 var(--p);padding:26px 28px}
  .pill{display:inline-block;background:var(--p);color:var(--ink);border:3px solid var(--ink);border-radius:999px;
    padding:8px 18px;font-weight:800;font-size:16px}
  .sticker{position:absolute;background:var(--s);border:3px solid var(--ink);border-radius:18px;
    display:flex;align-items:center;justify-content:center;font-weight:800;color:var(--ink);z-index:4}
  .num{font:800 56px/1 'Hiragino Maru Gothic ProN',sans-serif;color:var(--p);-webkit-text-stroke:2px var(--ink)}
  li{font-size:21px;line-height:1.7;padding:14px 0 14px 40px;position:relative}
  li:before{content:"";position:absolute;left:4px;top:18px;width:20px;height:20px;border-radius:50%;
    background:var(--p);border:3px solid var(--ink)}
  .sf{position:absolute;font-size:14px;color:var(--sub);z-index:4;font-weight:700}`,
  vars: (d) => ['--bg:' + d.bg, '--ink:#2b2430', '--p:' + d.primary, '--s:' + d.secondary,
    '--sub:#5b5260', '--hl:' + rgba(d.primary, .55)].join(';'),
  back: (d, r) => '<div class="dots"></div>' +
    '<div class="blob" style="left:' + Math.round(-120 + r() * 120) + 'px;top:' + Math.round(-90 + r() * 90) + 'px;width:340px;height:320px;background:' + rgba(d.primary, .45) + '"></div>' +
    '<div class="blob" style="right:' + Math.round(-140 + r() * 120) + 'px;bottom:' + Math.round(-150 + r() * 120) + 'px;width:420px;height:380px;background:' + rgba(d.secondary, .5) + '"></div>',
  layouts: {
    hero: (d, r, c) => `
    <div class="sticker" style="right:64px;top:64px;width:126px;height:126px;transform:rotate(12deg);font-size:20px;text-align:center;line-height:1.3">${(c.tag || 'NEW').replace(/ /g, '<br>')}</div>
    <div style="position:absolute;left:64px;top:80px;bottom:150px;right:230px;z-index:3;display:flex;flex-direction:column;justify-content:center">
      <span class="pill" style="align-self:flex-start;margin-bottom:22px">${c.kick}</span>
      <h1>${c.title}</h1><p class="lede">${c.lede}</p></div>
    <div style="position:absolute;left:0;right:0;bottom:0;height:120px;z-index:3;background:var(--p);
      border-top:3px solid var(--ink);display:flex;align-items:center;gap:34px;padding:0 64px">
      ${(c.strip || []).map((t) => '<span style="font-weight:800;font-size:19px;color:var(--ink)">' + t + '</span>').join('<span style="opacity:.5">●</span>')}
      <span class="sf" style="position:static;margin-left:auto;color:var(--ink)">${c.brand}</span></div>`,
    bubbles: (d, r, c) => `
    <div style="position:absolute;left:56px;right:56px;top:62px;z-index:3">
      <span class="pill">${c.tag || 'POINT'}</span><h2 style="margin-top:20px">${c.title}</h2></div>
    <div style="position:absolute;left:56px;right:56px;top:220px;bottom:96px;z-index:3;display:flex;gap:24px">
      ${(c.cards || []).map((x, i) => `<div class="bubble" style="flex:1;transform:rotate(${i % 2 ? 1.4 : -1.4}deg);
        display:flex;flex-direction:column;justify-content:center">
        <div class="num">${x[0]}</div><div style="font-size:20px;line-height:1.75;margin-top:14px;font-weight:700">${x[1]}</div></div>`).join('')}</div>
    <div class="sticker" style="left:22px;bottom:26px;width:96px;height:52px;transform:rotate(-8deg);font-size:15px">${c.hud || 'CHECK!'}</div>
    <div class="sf" style="right:60px;bottom:34px">${c.brand}</div>`,
    split: (d, r, c) => `
    <div style="position:absolute;right:0;top:0;width:44%;height:100%;z-index:2;background:var(--s);
      border-left:3px solid var(--ink)"></div>
    <div class="sticker" style="right:38%;top:50%;width:104px;height:104px;transform:translateY(-50%) rotate(-10deg);border-radius:50%;font-size:17px">${c.hud || 'HELLO'}</div>
    <div style="position:absolute;left:60px;width:46%;top:70px;bottom:70px;z-index:3;display:flex;flex-direction:column;justify-content:center">
      <h2>${c.title}</h2><p class="lede">${c.lede}</p>
      <ul style="margin:18px 0 0;padding:0;list-style:none">${(c.items || []).map((t) => '<li>' + t + '</li>').join('')}</ul></div>
    <div class="sf" style="left:64px;bottom:30px">${c.brand}</div>`,
    steps: (d, r, c) => `
    <div style="position:absolute;left:0;right:0;top:0;height:118px;z-index:3;background:var(--p);
      border-bottom:3px solid var(--ink);display:flex;align-items:center;padding:0 60px">
      <h2 style="font-size:34px">${c.title}</h2></div>
    <div style="position:absolute;left:48px;right:48px;top:160px;bottom:70px;z-index:3;display:grid;
      grid-template-columns:1fr 1fr;gap:22px">
      ${(c.cards || []).slice(0, 4).map((x, i) => `<div class="bubble" style="display:flex;align-items:center;gap:20px;
        box-shadow:6px 6px 0 ${i % 2 ? 'var(--s)' : 'var(--p)'}">
        <div class="num" style="font-size:44px">${x[0]}</div>
        <div style="font-size:19px;line-height:1.7;font-weight:700">${x[1]}</div></div>`).join('')}</div>
    <div class="sf" style="right:56px;bottom:26px">${c.brand}</div>`
  }
};

// ================================================================ taste: plain business
const BIZ = {
  pool: pal(['ppt-serious-blue-academic', 'beautiful-blue-professional', 'pds-swiss-international',
    'beamer-annarbor-beaver', 'ppt-corporate-profile-generic', 'beautiful-long-table']),
  css: `
  section.sl{background:#fff;color:#1a1a1a;font-family:'Hiragino Kaku Gothic ProN','Yu Gothic',sans-serif}
  .hd{position:absolute;left:0;right:0;top:0;height:96px;border-bottom:2px solid var(--p);
    display:flex;align-items:flex-end;padding:0 56px 14px}
  .hd .no{font:700 13px/1 'Yu Gothic',sans-serif;color:var(--p);letter-spacing:.14em;margin-right:14px}
  h1{margin:0;font-size:44px;line-height:1.4;font-weight:700;color:#1a1a1a}
  h2{margin:0;font-size:29px;line-height:1.4;font-weight:700;color:#1a1a1a}
  .lede{font-size:20px;line-height:1.9;color:#333;margin:0}
  .box{border:1px solid #d3d8de;background:#fbfcfd}
  .kv{width:100%;border-collapse:collapse;font-size:19px}
  .kv th{background:var(--tint);border:1px solid #d3d8de;padding:14px 16px;text-align:left;width:230px;font-weight:700;color:#1a1a1a}
  .kv td{border:1px solid #d3d8de;padding:14px 16px;color:#333}
  li{font-size:20px;line-height:1.9;margin-left:22px}
  li::marker{color:var(--p)}
  .lbl{display:inline-block;border:1px solid var(--p);color:var(--p);font-size:13px;font-weight:700;
    padding:4px 10px;letter-spacing:.08em}
  .sf{position:absolute;left:56px;bottom:26px;font-size:12px;color:#8a92a0}
  .pg{position:absolute;right:56px;bottom:26px;font-size:12px;color:#8a92a0}
  .rule{position:absolute;left:56px;right:56px;height:1px;background:#e3e7ec}`,
  vars: (d) => ['--p:' + (d.dark ? d.primary : d.heading), '--tint:' + rgba(d.primary, .07)].join(';'),
  back: () => '',
  layouts: {
    cover: (d, r, c) => `
    <div style="position:absolute;left:0;top:0;width:14px;height:100%;background:var(--p)"></div>
    <div style="position:absolute;left:96px;right:96px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center">
      <span class="lbl">${c.tag || '社内資料'}</span>
      <h1 style="margin-top:26px;font-size:46px">${c.title}</h1>
      <div style="width:96px;height:3px;background:var(--p);margin:26px 0"></div>
      <p class="lede" style="max-width:720px">${c.lede}</p>
      <div style="margin-top:40px;font-size:16px;color:#555;line-height:2">
        ${(c.meta || [['作成', '2026-07-26'], ['区分', 'デモ（架空）']]).map(([k, v]) => k + '：' + v).join('　／　')}</div></div>
    <div class="sf">${c.brand}</div>`,
    table: (d, r, c) => `
    <div class="hd"><span class="no">${c.no || '01'}</span><h2>${c.title}</h2>
      <span class="lbl" style="margin-left:auto">${c.tag || ''}</span></div>
    <div style="position:absolute;left:56px;right:56px;top:132px;bottom:78px;display:flex;flex-direction:column;justify-content:flex-start;gap:22px">
      <p class="lede">${c.lede}</p>
      <table class="kv">${(c.rows || []).map(([k, v]) => '<tr><th>' + k + '</th><td>' + v + '</td></tr>').join('')}</table>
      ${c.note ? '<div style="font-size:15px;color:#8a92a0">※ ' + c.note + '</div>' : ''}</div>
    <div class="sf">${c.brand}</div><div class="pg">${c.pg || ''}</div>`,
    bullets: (d, r, c) => `
    <div class="hd"><span class="no">${c.no || '02'}</span><h2>${c.title}</h2>
      <span class="lbl" style="margin-left:auto">${c.tag || ''}</span></div>
    <div style="position:absolute;left:56px;right:56px;top:140px;bottom:78px">
      <p class="lede" style="margin-bottom:22px">${c.lede}</p>
      <ol>${(c.items || []).map((t) => '<li>' + t + '</li>').join('')}</ol>
      <div class="box" style="margin-top:28px;padding:20px 22px;font-size:18px;line-height:1.8;color:#333">
        <b>補足</b>：${c.note || 'デモ用に用意した架空の内容です。'}</div></div>
    <div class="sf">${c.brand}</div><div class="pg">${c.pg || ''}</div>`,
    grid2: (d, r, c) => `
    <div class="hd"><span class="no">${c.no || '03'}</span><h2>${c.title}</h2></div>
    <div style="position:absolute;left:56px;right:56px;top:136px;bottom:78px;display:grid;
      grid-template-columns:1fr 1fr;gap:20px">
      ${(c.cards || []).slice(0, 4).map((x) => `<div class="box" style="padding:24px 26px">
        <div style="font-size:15px;color:var(--p);font-weight:700;letter-spacing:.06em">${x[0]}</div>
        <div style="font-size:19px;line-height:1.8;margin-top:10px;color:#333">${x[1]}</div></div>`).join('')}</div>
    <div class="sf">${c.brand}</div><div class="pg">${c.pg || ''}</div>`
  }
};

// ================================================================ taste: editorial
const EDIT = {
  pool: pal(['pds-editorial-magazine', 'beautiful-editorial-forest', 'beautiful-soft-editorial',
    'beautiful-emerald-editorial', 'beautiful-editorial-tri-tone', 'beautiful-broadside']),
  css: `
  section.sl{background:var(--bg);color:var(--ink);font-family:'Hiragino Mincho ProN','Yu Mincho',serif}
  .kick{font:700 13px/1 'Helvetica Neue',sans-serif;letter-spacing:.34em;text-transform:uppercase;color:var(--p)}
  h1{margin:0;font-size:72px;line-height:1.18;font-weight:600;letter-spacing:.01em}
  h2{margin:0;font-size:42px;line-height:1.32;font-weight:600}
  .lede{font-size:21px;line-height:2.05;color:var(--sub);margin:20px 0 0}
  .drop:first-letter{float:left;font-size:88px;line-height:.82;padding:6px 14px 0 0;color:var(--p);font-weight:600}
  .col{column-gap:44px;font-size:19px;line-height:2.1;color:var(--ink)}
  .hr{height:1px;background:var(--ink);opacity:.85}
  .cap{font:400 15px/1.7 'Helvetica Neue',sans-serif;color:var(--sub)}
  .qt{font-size:34px;line-height:1.7;font-weight:600}
  .fig{background:var(--tint);border:1px solid var(--hair);display:flex;align-items:center;justify-content:center}
  .sf{position:absolute;font:400 13px 'Helvetica Neue',sans-serif;color:var(--sub);letter-spacing:.06em}
  .fol{position:absolute;font:700 13px 'Helvetica Neue',sans-serif;letter-spacing:.2em;color:var(--p)}`,
  vars: (d) => ['--bg:' + d.bg, '--ink:' + (d.dark ? '#f2efe9' : '#1a1a1a'), '--p:' + d.primary,
    '--sub:' + (d.dark ? rgba('#f2efe9', .62) : '#5c5c5c'), '--tint:' + rgba(d.primary, .08),
    '--hair:' + rgba(d.dark ? '#ffffff' : '#000000', .18)].join(';'),
  back: () => '',
  layouts: {
    cover: (d, r, c) => `
    <div class="fol" style="left:56px;top:44px">${c.kick}</div>
    <div class="hr" style="position:absolute;left:56px;right:56px;top:78px"></div>
    <div style="position:absolute;left:56px;right:340px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center">
      <h1>${c.title}</h1>
      <div class="hr" style="width:120px;margin:30px 0"></div>
      <p class="lede" style="max-width:620px">${c.lede}</p></div>
    <div class="fig" style="position:absolute;right:56px;top:150px;bottom:150px;width:240px">
      <span style="font:600 120px 'Hiragino Mincho ProN',serif;color:var(--p);opacity:.5">${c.ghost || '特'}</span></div>
    <div class="sf" style="left:56px;bottom:34px">${c.brand}</div>`,
    article: (d, r, c) => `
    <div class="fol" style="left:56px;top:44px">${c.tag || 'FEATURE'}</div>
    <div class="hr" style="position:absolute;left:56px;right:56px;top:74px"></div>
    <div style="position:absolute;left:56px;right:56px;top:114px;bottom:76px">
      <h2 style="max-width:820px">${c.title}</h2>
      <div class="col drop" style="margin-top:26px;column-count:2">${(c.body || []).join('</p><p style="margin:0 0 14px">')}</div></div>
    <div class="hr" style="position:absolute;left:56px;right:56px;bottom:60px"></div>
    <div class="sf" style="left:56px;bottom:30px">${c.brand}</div>
    <div class="sf" style="right:56px;bottom:30px">${c.pg || ''}</div>`,
    quote: (d, r, c) => `
    <div style="position:absolute;left:0;top:0;width:38%;height:100%;background:var(--tint);border-right:1px solid var(--hair)"></div>
    <div style="position:absolute;left:56px;width:30%;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center">
      <div class="kick">${c.tag || 'VOICE'}</div>
      <div class="qt" style="margin-top:20px">${c.title}</div>
      <div class="cap" style="margin-top:22px">${c.lede}</div></div>
    <div style="position:absolute;left:46%;right:56px;top:96px;bottom:96px;display:flex;flex-direction:column;justify-content:center;gap:26px">
      ${(c.items || []).map((t, i) => `<div><div class="kick">${String(i + 1).padStart(2, '0')}</div>
        <div style="font-size:22px;line-height:1.8;margin-top:8px">${t}</div>
        <div class="hr" style="margin-top:18px;opacity:.25"></div></div>`).join('')}</div>
    <div class="sf" style="right:56px;bottom:30px">${c.brand}</div>`,
    gallery: (d, r, c) => `
    <div class="fol" style="left:56px;top:44px">${c.tag || 'INDEX'}</div>
    <div class="hr" style="position:absolute;left:56px;right:56px;top:74px"></div>
    <h2 style="position:absolute;left:56px;top:108px;font-size:34px">${c.title}</h2>
    <div style="position:absolute;left:56px;right:56px;top:186px;bottom:76px;display:grid;
      grid-template-columns:repeat(3,1fr);gap:26px">
      ${(c.cards || []).slice(0, 3).map((x) => `<div style="display:flex;flex-direction:column">
        <div class="fig" style="flex:1;min-height:150px"><span style="font:600 64px 'Hiragino Mincho ProN',serif;color:var(--p);opacity:.45">${x[0]}</span></div>
        <div style="font-size:19px;line-height:1.8;margin-top:14px">${x[1]}</div></div>`).join('')}</div>
    <div class="sf" style="left:56px;bottom:30px">${c.brand}</div>`
  }
};

// ================================================================ taste: retro
const RETRO = {
  pool: pal(['pds-retro-y2k', 'pds-vaporwave', 'beautiful-retro-zine', 'beautiful-8-bit-orbit',
    'beautiful-retro-windows', 'pds-dark-neon-miami']),
  css: `
  section.sl{background:var(--bg);color:var(--ink);font-family:'Hiragino Kaku Gothic ProN',sans-serif}
  .sun{position:absolute;left:50%;transform:translateX(-50%);border-radius:50% 50% 0 0;z-index:0}
  .persp{position:absolute;left:-10%;right:-10%;bottom:0;height:46%;z-index:0;
    background-image:repeating-linear-gradient(90deg,var(--gl) 0 2px,transparent 2px 78px),
      repeating-linear-gradient(0deg,var(--gl) 0 2px,transparent 2px 46px);
    transform:perspective(420px) rotateX(58deg);transform-origin:bottom}
  h1{margin:0;font-size:70px;line-height:1.12;font-weight:900;letter-spacing:.02em;color:#fff;
    text-shadow:4px 4px 0 var(--p), 8px 8px 0 var(--s)}
  h2{margin:0;font-size:40px;line-height:1.28;font-weight:900;color:#fff;text-shadow:3px 3px 0 var(--p)}
  .chrome{font:900 15px/1 'Helvetica Neue',sans-serif;letter-spacing:.4em;text-transform:uppercase;color:var(--p)}
  .lede{font-size:21px;line-height:1.8;color:var(--sub);margin:18px 0 0}
  .win{background:var(--pan);border:3px solid #fff;box-shadow:9px 9px 0 var(--p)}
  .wbar{background:var(--p);color:var(--bg);font:900 15px/1 'Helvetica Neue',sans-serif;letter-spacing:.1em;
    padding:9px 12px;display:flex;align-items:center;gap:8px}
  .num{font:900 60px/1 'Helvetica Neue',sans-serif;color:var(--s);-webkit-text-stroke:2px #fff}
  li{font-size:20px;line-height:1.7;padding:12px 0 12px 34px;position:relative;color:var(--ink)}
  li:before{content:"▶";position:absolute;left:2px;top:12px;color:var(--p);font-size:16px}
  .sf{position:absolute;font:700 13px 'Helvetica Neue',sans-serif;letter-spacing:.1em;color:var(--sub);z-index:4}`,
  vars: (d) => ['--bg:' + d.bg, '--ink:' + (d.dark ? '#f4f2ff' : '#1a1a1a'), '--p:' + d.primary,
    '--s:' + d.secondary, '--sub:' + rgba(d.dark ? '#f4f2ff' : '#1a1a1a', .72),
    '--pan:' + rgba(d.dark ? '#ffffff' : '#000000', .07), '--gl:' + rgba(d.primary, .38)].join(';'),
  back: (d) => '<div class="sun" style="top:60px;width:420px;height:210px;background:linear-gradient(180deg,' +
    d.secondary + ',' + d.primary + ')"></div><div class="persp"></div>',
  layouts: {
    hero: (d, r, c) => `
    <div style="position:absolute;left:56px;right:56px;top:300px;z-index:3">
      <div class="chrome">${c.kick}</div><h1 style="margin-top:16px">${c.title}</h1>
      <p class="lede" style="max-width:640px">${c.lede}</p></div>
    <div class="sf" style="left:60px;bottom:34px">${c.brand}</div>
    <div class="chrome" style="position:absolute;right:56px;top:44px;z-index:4">${c.hud || '★ 1998 ★'}</div>`,
    windows: (d, r, c) => `
    <div style="position:absolute;left:44px;right:44px;top:56px;z-index:3">
      <h2>${c.title}</h2></div>
    <div style="position:absolute;left:44px;right:44px;top:170px;bottom:80px;z-index:3;display:flex;gap:26px">
      ${(c.cards || []).map((x, i) => `<div class="win" style="flex:1;transform:rotate(${i % 2 ? .8 : -.8}deg);display:flex;flex-direction:column">
        <div class="wbar">■ ${x[0]}</div>
        <div style="padding:24px 22px;font-size:19px;line-height:1.75;flex:1;display:flex;align-items:center">${x[1]}</div></div>`).join('')}</div>
    <div class="sf" style="right:56px;bottom:32px">${c.brand}</div>`,
    listwin: (d, r, c) => `
    <div class="win" style="position:absolute;left:52px;top:70px;bottom:70px;width:52%;z-index:3;display:flex;flex-direction:column">
      <div class="wbar">■ ${c.tag || 'MENU'}</div>
      <div style="padding:20px 26px"><ul style="margin:0;padding:0;list-style:none">${(c.items || []).map((t) => '<li>' + t + '</li>').join('')}</ul></div></div>
    <div style="position:absolute;right:52px;width:36%;top:70px;bottom:70px;z-index:3;display:flex;flex-direction:column;justify-content:center">
      <div class="chrome">${c.kick || 'INFO'}</div><h2 style="margin-top:14px;font-size:34px">${c.title}</h2>
      <p class="lede">${c.lede}</p></div>
    <div class="sf" style="left:56px;bottom:32px">${c.brand}</div>`,
    bignum: (d, r, c) => `
    <div style="position:absolute;left:0;right:0;top:64px;z-index:3;text-align:center">
      <div class="chrome">${c.kick || 'RESULT'}</div><h2 style="margin-top:12px">${c.title}</h2></div>
    <div style="position:absolute;left:56px;right:56px;top:230px;bottom:90px;z-index:3;display:flex;gap:22px;align-items:stretch">
      ${(c.cards || []).map((x) => `<div class="win" style="flex:1;display:flex;flex-direction:column;justify-content:center;align-items:center;padding:26px">
        <div class="num">${x[0]}</div>
        <div style="font-size:18px;line-height:1.7;margin-top:12px;text-align:center">${x[1]}</div></div>`).join('')}</div>
    <div class="sf" style="left:56px;bottom:34px">${c.brand}</div>`
  }
};

// ================================================================ taste: minimal
const MIN = {
  pool: pal(['pds-nordic-minimalism', 'pds-monochrome-minimal', 'beautiful-capsule', 'beautiful-mat',
    'beautiful-vellum', 'beautiful-soft-editorial']),
  css: `
  section.sl{background:var(--bg);color:var(--ink);font-family:'Hiragino Kaku Gothic ProN',sans-serif}
  h1{margin:0;font-size:52px;line-height:1.4;font-weight:400;letter-spacing:.02em}
  h2{margin:0;font-size:30px;line-height:1.5;font-weight:500;letter-spacing:.02em}
  .kick{font:500 12px/1 'Helvetica Neue',sans-serif;letter-spacing:.32em;text-transform:uppercase;color:var(--p)}
  .lede{font-size:19px;line-height:2.1;color:var(--sub);margin:18px 0 0;font-weight:300}
  .hair{height:1px;background:var(--hair)}
  li{font-size:19px;line-height:2;padding:18px 0;border-bottom:1px solid var(--hair);
    display:flex;gap:20px;font-weight:300}
  li b{font-weight:500;color:var(--p);min-width:34px;font-family:'Helvetica Neue',sans-serif}
  .dot{width:7px;height:7px;border-radius:50%;background:var(--p)}
  .sf{position:absolute;font-size:12px;color:var(--sub);letter-spacing:.08em;font-weight:300}`,
  vars: (d) => ['--bg:' + d.bg, '--ink:' + (d.dark ? '#efefef' : '#26241f'), '--p:' + d.primary,
    '--sub:' + rgba(d.dark ? '#efefef' : '#26241f', .58), '--hair:' + rgba(d.dark ? '#ffffff' : '#000000', .13)].join(';'),
  back: () => '',
  layouts: {
    cover: (d, r, c) => `
    <div style="position:absolute;left:110px;top:0;bottom:0;right:110px;display:flex;flex-direction:column;justify-content:center">
      <div style="display:flex;align-items:center;gap:14px"><span class="dot"></span><span class="kick">${c.kick}</span></div>
      <h1 style="margin-top:34px;max-width:720px">${c.title}</h1>
      <div class="hair" style="width:64px;margin:38px 0"></div>
      <p class="lede" style="max-width:560px">${c.lede}</p></div>
    <div class="sf" style="left:110px;bottom:44px">${c.brand}</div>`,
    list: (d, r, c) => `
    <div style="position:absolute;left:110px;right:110px;top:88px;bottom:88px;display:flex;flex-direction:column">
      <span class="kick">${c.tag || 'LIST'}</span>
      <h2 style="margin-top:16px">${c.title}</h2>
      <ul style="margin:34px 0 0;padding:0;list-style:none">
        ${(c.items || []).map((t, i) => '<li><b>' + String(i + 1).padStart(2, '0') + '</b><span>' + t + '</span></li>').join('')}</ul></div>
    <div class="sf" style="left:110px;bottom:44px">${c.brand}</div>`,
    two: (d, r, c) => `
    <div style="position:absolute;left:110px;width:34%;top:88px;bottom:88px;display:flex;flex-direction:column;justify-content:center">
      <span class="kick">${c.tag || 'NOTE'}</span><h2 style="margin-top:16px">${c.title}</h2>
      <p class="lede">${c.lede}</p></div>
    <div class="hair" style="position:absolute;left:52%;top:88px;bottom:88px;width:1px;height:auto"></div>
    <div style="position:absolute;left:57%;right:110px;top:88px;bottom:88px;display:flex;flex-direction:column;justify-content:center;gap:30px">
      ${(c.cards || []).map((x) => `<div><div style="font:500 15px 'Helvetica Neue',sans-serif;color:var(--p);letter-spacing:.1em">${x[0]}</div>
        <div style="font-size:19px;line-height:2;margin-top:8px;font-weight:300">${x[1]}</div></div>`).join('')}</div>
    <div class="sf" style="right:110px;bottom:44px">${c.brand}</div>`,
    stat: (d, r, c) => `
    <div style="position:absolute;left:110px;right:110px;top:96px;bottom:96px;display:flex;flex-direction:column">
      <span class="kick">${c.tag || 'FIGURES'}</span>
      <h2 style="margin-top:16px">${c.title}</h2>
      <div style="margin-top:auto;display:flex;gap:70px;align-items:flex-end">
        ${(c.cards || []).map((x) => `<div><div style="font:300 62px/1 'Helvetica Neue',sans-serif;color:var(--ink)">${x[0]}</div>
          <div style="font-size:16px;color:var(--sub);margin-top:12px;font-weight:300">${x[1]}</div></div>`).join('')}</div>
      <div class="hair" style="margin-top:34px"></div></div>
    <div class="sf" style="left:110px;bottom:44px">${c.brand}</div>`
  }
};

// ================================================================ assembly
const BASE_CSS = `*{box-sizing:border-box}
  body{margin:0;background:#111}
  deck-stage{display:block}
  section.sl{width:1080px;height:720px;position:relative;display:block;overflow:hidden;isolation:isolate}
  ul{margin:0;padding:0;list-style:none}`;

function deckOf(taste, title, slides, seed, opts) {
  opts = opts || {};
  const r = rng(seed);
  const secs = slides.map((c) => {
    const d = taste.pool[Math.floor(r() * taste.pool.length)];
    const kinds = Object.keys(taste.layouts);
    const kind = c.kind && taste.layouts[c.kind] ? c.kind : kinds[Math.floor(r() * kinds.length)];
    const deco = opts.deco === false ? '' : DECOS.layerHTML(DECOS.scatter({
      seed: Math.floor(r() * 1e9), colors: [d.primary, d.secondary, d.heading],
      allowed: d.deco, dark: !!d.dark, count: opts.decoCount == null ? 2 + Math.floor(r() * 3) : opts.decoCount,
      w: 1080, h: 720
    }));
    return '<section class="sl" data-screen-label="' + esc(c.title).slice(0, 40) + '"' +
      (deco ? ' data-gjs-deco="on"' : '') + ' style="' + taste.vars(d) + '">' +
      deco + (taste.back(d, r) || '') + taste.layouts[kind](d, r, Object.assign({ brand: B }, c)) + '</section>';
  });
  return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>${BASE_CSS}${taste.css}</style>
<style>${DECOS.CSS}</style></head>
<body><deck-stage>
${secs.join('\n')}
</deck-stage></body></html>`;
}

function build(root) {
  const w = (rel, html) => {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, html, 'utf8');
  };

  // 01 サイバー
  w('01_サービス紹介.html', deckOf(CYBER, 'サービス紹介', [
    { kind: 'hero', kick: 'SLIDE COMPOSER', ghost: '01', hud: 'DECK // ASSEMBLY',
      title: 'スライドを<br>1枚単位で組み直す', lede: '複数のHTMLスライドから必要な1枚だけを拾い、1つのファイルにまとめ直すためのデモ資料です。',
      strip: ['SCAN', 'PICK', 'EXPORT'] },
    { kind: 'rail', hud: 'PROBLEM', title: '資料が増えるほど探せなくなる', lede: 'デモ用に用意した課題の一覧です。',
      items: ['過去のデッキがフォルダに散らばる', '使いたいのは1枚だけなのに開き直す', 'コピペで体裁が崩れる'] },
    { kind: 'band', kick: 'SOLUTION', tag: '03 FEATURES', hud: 'MODULES // 3', title: '3つの機能でまとめ直す',
      cards: [['01', '全スライドをサムネイルで一覧表示'], ['02', '欲しい1枚だけをトレイへ集める'], ['03', '1ファイルのHTMLに書き出す']] },
    { kind: 'tiles', hud: 'FLOW // 04', title: '4ステップ',
      cards: [['01', 'フォルダを選ぶ'], ['02', 'サムネイルから選抜する'], ['03', '並び順を整える'], ['04', 'HTMLに出力する']] },
    { kind: 'band', kick: 'OUTPUT', tag: 'SINGLE FILE', hud: 'RESULT', title: '成果物は1ファイル',
      cards: [['1', 'ファイルで完結する'], ['0', '追加インストール不要'], ['∞', '組み替えは何度でも']] }
  ], 7311));

  // 02 キュート・ポップ
  w('02_はじめてガイド.html', deckOf(CUTE, 'はじめてガイド', [
    { kind: 'hero', kick: 'はじめてガイド', tag: 'START HERE', strip: ['えらぶ', 'あつめる', 'だす'],
      title: 'はじめての<br><em>スライド組み直し</em>', lede: 'むずかしい設定はありません。3ステップでできます。' },
    { kind: 'steps', title: 'やることは4つだけ',
      cards: [['1', 'フォルダをえらぶ'], ['2', '使いたい1枚をさがす'], ['3', '右のトレイにドラッグ'], ['4', '出力ボタンを押す']] },
    { kind: 'bubbles', tag: 'POINT', hud: 'CHECK!', title: 'ここがうれしい',
      cards: [['♪', 'デッキを開き直さなくていい'], ['◎', '体裁がくずれない'], ['✓', '1ファイルで渡せる']] },
    { kind: 'split', title: 'よくある質問', lede: 'デモ用に用意した架空のQ&Aです。', hud: 'Q & A',
      items: ['元のファイルは変わりますか？ → 変わりません', '順番はあとで変えられますか？ → できます', '画像も入りますか？ → 埋め込まれます'] }
  ], 5150));

  // 03 事務的・ビジネス
  w('資料/03_四半期レビュー.html', deckOf(BIZ, '四半期レビュー', [
    { kind: 'cover', tag: '社内資料', title: '2026年度 第3四半期レビュー',
      lede: '本資料はデモ用に作成したものであり、記載の数値・固有名詞はすべて架空です。',
      meta: [['作成', '2026-07-26'], ['部署', 'デモ推進室'], ['区分', '架空']] },
    { kind: 'table', no: '01', tag: '実績', pg: '1 / 4', title: '実績サマリ（架空）',
      lede: 'デモ用に用意した架空の実績です。',
      rows: [['作成デッキ数', '128 件（前期比 +18 件）'], ['再利用スライド数', '42 枚'], ['削減工数', '月あたり 15 時間'], ['対象部署', '3 部署']],
      note: '数値はすべて架空。出典の記載が必要な資料では、この行に一次情報を書く。' },
    { kind: 'bullets', no: '02', tag: '課題', pg: '2 / 4', title: '課題と対応方針',
      lede: 'デモ用に用意した架空の課題です。',
      items: ['テンプレートが複数系統に分かれている', '出力ファイルの命名規則が統一されていない', '共有手順が部署ごとに異なる'],
      note: '対応の優先順位は次回会議で決定する（架空）。' },
    { kind: 'grid2', no: '03', pg: '3 / 4', title: '次期の実施項目（架空）',
      cards: [['項目 1', 'テンプレートの統合'], ['項目 2', '命名規則の策定'], ['項目 3', '共有手順の標準化'], ['項目 4', '運用ルールの周知']] }
  ], 4242, { decoCount: 0, deco: false }));

  // 04 エディトリアル
  w('資料/勉強会/04_HTMLスライド入門.html', deckOf(EDIT, 'HTMLスライド入門', [
    { kind: 'cover', kick: 'WORKSHOP 04', ghost: '組', title: 'HTMLで<br>スライドを組む',
      lede: '勉強会用のデモ資料です。記載の内容はすべて架空の例です。' },
    { kind: 'article', tag: 'BASICS', pg: '01', title: '固定サイズのcanvasという考え方',
      body: ['スライドは紙と同じで、まず版面の大きさを決めるところから始まります。ここでは1080×720を例にします。',
        '版面が決まれば、あとは要素をその中に置いていくだけです。画面に合わせて伸縮させるのは、表示するときの仕事に任せます。',
        '印刷やPDFに回すことを考えるなら、1枚＝1ページで割り切れる構造にしておくと後が楽になります。'] },
    { kind: 'quote', tag: 'VOICE', title: '「1枚だけ<br>抜き出せる」', lede: 'デモ用に用意した架空のコメントです。',
      items: ['版面が同じなら、混ぜても崩れない', '出典はそのページに書いておく', '本文は18px以上を下限にする'] },
    { kind: 'gallery', tag: 'INDEX', title: '押さえておく3点',
      cards: [['一', '版面のサイズを決める'], ['二', 'ページ送りを付ける'], ['三', '印刷設定を書く']] }
  ], 999, { decoCount: 0, deco: false }));

  // 05 レトロ
  w('05_イベント告知.html', deckOf(RETRO, 'イベント告知', [
    { kind: 'hero', kick: 'DEMO NIGHT', hud: '★ DEMO ONLY ★', title: 'スライド<br>組み直しナイト',
      lede: 'デモ用の架空イベントです。実際の開催予定はありません。' },
    { kind: 'windows', title: 'タイムテーブル（架空）',
      cards: [['19:00', 'スキャンして眺める'], ['19:30', '1枚ずつ拾う'], ['20:00', '出力して見せ合う']] },
    { kind: 'bignum', kick: 'NUMBERS', title: '数字で見る（すべて架空）',
      cards: [['128', 'デッキ'], ['2545', 'スライド'], ['5', '分で1本']] },
    { kind: 'listwin', tag: 'RULES', kick: 'NOTICE', title: '持ち物と注意', lede: 'デモ用に用意した架空の注意事項です。',
      items: ['ノートPCを持参', '素材は各自のフォルダに用意', '出力先はデスクトップ', '架空のイベントです'] }
  ], 8080));

  // 06 ミニマル
  w('資料/06_運用メモ.html', deckOf(MIN, '運用メモ', [
    { kind: 'cover', kick: 'INTERNAL NOTE', title: '運用メモ：<br>スライドの置き場所',
      lede: 'デモ用の架空メモです。実際の運用ルールではありません。' },
    { kind: 'list', tag: 'RULES', title: '決めておくこと',
      items: ['素材は1フォルダにまとめる', '出力は日付を頭に付ける', '再利用したら元の場所を残す', '数値には出典を書く'] },
    { kind: 'two', tag: 'NOTE', title: '迷ったときの判断', lede: 'デモ用に用意した架空の指針です。',
      cards: [['原則', '1枚で意味が通るようにする'], ['例外', '連続で見せる前提のものは分けない'], ['確認', '出典が書けるかを先に見る']] },
    { kind: 'stat', tag: 'FIGURES', title: '記録（すべて架空）',
      cards: [['128', 'デッキ'], ['42', '再利用'], ['15h', '月あたり削減']] }
  ], 606, { decoCount: 1 }));

  fs.writeFileSync(path.join(root, '01_サービス紹介.md'),
    '# 01_サービス紹介 の背景\n\n- 想定読者: 初めてこのツールを触る社内メンバー\n- トーン: 説明的すぎず、機能が伝わればよい\n- 数値・社名はすべて架空（デモ用）\n', 'utf8');
  return root;
}

// ---------------------------------------------------------------- real decks
// Copies of the user's own slide HTMLs (with their assets). Originals are never
// touched — everything happens on the copies inside the demo workspace.
const REAL = [
  ['draft/AIネタスライド/超知能AI/260706-超知能AIは人類を滅ぼすか_手作りスライド.html', '実スライド/AIネタ'],
  ['draft/AIネタスライド/リスキリング/260708-AI時代のリスキリング.html', '実スライド/AIネタ'],
  ['draft/GridJapan宣伝スライド/GridAIの取り組み/260710-GridAIの取り組み.html', '実スライド/宣伝'],
  ['output/マカセテAIシリーズ/260606-営業用のプレゼンテーション資料/01_セールスデッキ.html', '実スライド/営業']
];

function copyDeck(vault, rel, destDir) {
  const src = path.join(vault, rel);
  if (!fs.existsSync(src)) return null;
  fs.mkdirSync(destDir, { recursive: true });
  const dst = path.join(destDir, path.basename(rel));
  fs.copyFileSync(src, dst);
  const assets = path.join(path.dirname(src), 'assets');
  if (fs.existsSync(assets)) fs.cpSync(assets, path.join(destDir, 'assets'), { recursive: true });
  return dst;
}

function buildReal(root, vault) {
  const out = [];
  for (const [rel, sub] of REAL) {
    const own = path.basename(rel).replace(/\.html?$/i, '');
    const d = copyDeck(vault, rel, path.join(root, sub, own));
    if (d) out.push(d);
  }
  return out;
}

// One deck, many looks: the same copy with a different bundled design applied to
// every slide. Writes exactly what the app writes (attribute + scoped <style>).
function buildVariants(root, vault, designs, themeIds) {
  const src = path.join(vault, REAL[0][0]);
  if (!fs.existsSync(src)) return [];
  const dir = path.join(root, 'バリエーション');
  fs.mkdirSync(dir, { recursive: true });
  const assets = path.join(path.dirname(src), 'assets');
  if (fs.existsSync(assets)) fs.cpSync(assets, path.join(dir, 'assets'), { recursive: true });
  const base = fs.readFileSync(src, 'utf8');
  const made = [];
  themeIds.forEach((id, i) => {
    const d = designs.get(id);
    if (!d) return;
    let html = base
      .replace(/\s+data-gjs-theme="[^"]*"/g, '')
      .replace(/<style data-gjs-theme-css="[^"]*">[\s\S]*?<\/style>\s*/g, '');
    html = html.replace(/<section\b/g, '<section data-gjs-theme="' + d.id + '"');
    html = html.replace('</head>', designs.styleTag(d) + '\n</head>');
    const p = path.join(dir, String(i + 1).padStart(2, '0') + '_' + d.name.replace(/[\/\\:*?"<>|]/g, '-') + '版.html');
    fs.writeFileSync(p, html, 'utf8');
    made.push(p);
  });
  return made;
}

module.exports = { build, buildReal, buildVariants, REAL, tastes: { CYBER, CUTE, BIZ, EDIT, RETRO, MIN } };
