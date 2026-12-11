import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const root = path.dirname(__filename);
const assetsDir = path.join(root, 'assets');
const tplPath = path.join(root, 'template.html');
const outPath = path.join(root, 'STARBUFF_Q101_WebDriver.html');

const forceVector = process.argv.includes('--vector-only');

// Exact 84-key geometry matching template.html GRID & RAW_ROWS (1376x768)
const GRID = {
  rowY: [206, 274, 342, 410, 477, 545, 616],
  xLTop: 107.0,
  xRTop: 1272.0,
  xLBot: 88.0,
  xRBot: 1289.0
};

const ROWS = [
  [
    ['ESC',1],['F1',1],['F2',1],['F3',1],['F4',1],['F5',1],['F6',1],['F7',1],
    ['F8',1],['F9',1],['F10',1],['F11',1],['F12',1],['PRT',1],['INS',1],['DEL',1]
  ],
  [
    ['~',1],['1',1],['2',1],['3',1],['4',1],['5',1],['6',1],['7',1],
    ['8',1],['9',1],['0',1],['-',1],['=',1],['BACK',2],['HOME',1]
  ],
  [
    ['TAB',1.5],['Q',1],['W',1],['E',1],['R',1],['T',1],['Y',1],['U',1],
    ['I',1],['O',1],['P',1],['[',1],[']',1],['\\',1.5],['END',1]
  ],
  [
    ['CAPS',1.75],['A',1],['S',1],['D',1],['F',1],['G',1],['H',1],['J',1],
    ['K',1],['L',1],[';',1],["'",1],['ENTER',2.25],['PGUP',1]
  ],
  [
    ['SHIFT',2.25],['Z',1],['X',1],['C',1],['V',1],['B',1],['N',1],['M',1],
    [',',1],['.',1],['/',1],['SHIFT',1.75],['↑',1],['PGDN',1]
  ],
  [
    ['CTRL',1.25],['WIN',1.25],['ALT',1.25],['',6.25],['ALT',1],['FN',1],
    ['CTRL',1],['←',1],['↓',1],['→',1]
  ]
];

function escXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildKeyQuads() {
  const keys = [];
  const totalY = GRID.rowY[6] - GRID.rowY[0];
  ROWS.forEach((row, r) => {
    const y0 = GRID.rowY[r];
    const y1 = GRID.rowY[r + 1];
    const t0 = (y0 - GRID.rowY[0]) / totalY;
    const t1 = (y1 - GRID.rowY[0]) / totalY;
    const xl0 = GRID.xLTop + (GRID.xLBot - GRID.xLTop) * t0;
    const xr0 = GRID.xRTop + (GRID.xRBot - GRID.xRTop) * t0;
    const xl1 = GRID.xLTop + (GRID.xLBot - GRID.xLTop) * t1;
    const xr1 = GRID.xRTop + (GRID.xRBot - GRID.xRTop) * t1;
    let u = 0;
    row.forEach(([label, w]) => {
      const u0 = u / 16.0;
      const u1 = (u + w) / 16.0;
      const p0 = [xl0 + (xr0 - xl0) * u0, y0];
      const p1 = [xl0 + (xr0 - xl0) * u1, y0];
      const p2 = [xl1 + (xr1 - xl1) * u1, y1];
      const p3 = [xl1 + (xr1 - xl1) * u0, y1];
      const cx = (p0[0] + p1[0] + p2[0] + p3[0]) * 0.25;
      const cy = (p0[1] + p1[1] + p2[1] + p3[1]) * 0.25;
      keys.push({ label, w, p0, p1, p2, p3, cx, cy });
      u += w;
    });
  });
  return keys;
}

function insetQuad(k, padX, padY) {
  const { p0, p1, p2, p3 } = k;
  return [
    [p0[0] + padX, p0[1] + padY],
    [p1[0] - padX, p1[1] + padY],
    [p2[0] - padX, p2[1] - padY],
    [p3[0] + padX, p3[1] - padY]
  ];
}

function polyStr(pts) {
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

function generateVectorKeyboardSvg(variant) {
  const keys = buildKeyQuads();
  const isWire = variant === 'wireframe';
  const isBare = variant === 'barebone';
  const isLit = variant === 'lit';

  const bg = '#000000';
  const chassisOuter = '58,176 1318,176 1340,646 36,646';
  const chassisInner = '96,198 1280,198 1299,624 77,624';
  const sideBarPoly = '78,358 87,358 83,480 74,480';

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="1376" height="768" viewBox="0 0 1376 768">`);
  parts.push(`<defs>`);
  parts.push(`<linearGradient id="chassisGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#22252e"/><stop offset="50%" stop-color="#181a21"/><stop offset="100%" stop-color="#101218"/></linearGradient>`);
  parts.push(`<linearGradient id="capGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#282c36"/><stop offset="100%" stop-color="#191c23"/></linearGradient>`);
  parts.push(`<linearGradient id="litCapGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#7ef2ff"/><stop offset="100%" stop-color="#19c8e8"/></linearGradient>`);
  parts.push(`<radialGradient id="switchLed" cx="50%" cy="42%" r="60%"><stop offset="0%" stop-color="#d4fbff" stop-opacity="1"/><stop offset="55%" stop-color="#4ce6ff" stop-opacity="0.88"/><stop offset="100%" stop-color="#0b6f8a" stop-opacity="0.25"/></radialGradient>`);
  parts.push(`</defs>`);
  parts.push(`<rect width="1376" height="768" fill="${bg}"/>`);

  if (isWire) {
    parts.push(`<polygon points="${chassisOuter}" fill="none" stroke="#3be8ff" stroke-opacity="0.52" stroke-width="2"/>`);
    parts.push(`<polygon points="${chassisInner}" fill="none" stroke="#3be8ff" stroke-opacity="0.28" stroke-width="1.2"/>`);
    parts.push(`<polygon points="${sideBarPoly}" fill="#4ce6ff" fill-opacity="0.32" stroke="#7df5ff" stroke-width="1.2"/>`);
  } else {
    parts.push(`<polygon points="${chassisOuter}" fill="url(#chassisGrad)" stroke="#323746" stroke-width="2"/>`);
    parts.push(`<polygon points="${chassisInner}" fill="#0a0c10" stroke="#252935" stroke-width="1.4"/>`);
    parts.push(`<polygon points="${sideBarPoly}" fill="${isLit ? '#68f0ff' : '#1b1f28'}" stroke="#303646" stroke-width="1"/>`);
  }

  for (const k of keys) {
    const outer = insetQuad(k, 3.2, 3.2);
    const top = insetQuad(k, 8.5, 7.5);
    if (isWire) {
      parts.push(`<polygon points="${polyStr(outer)}" fill="#071a22" fill-opacity="0.35" stroke="#48e5ff" stroke-opacity="0.58" stroke-width="1.15"/>`);
      parts.push(`<polygon points="${polyStr(top)}" fill="none" stroke="#8ff7ff" stroke-opacity="0.28" stroke-width="0.9"/>`);
      if (k.label) {
        const fs = k.label.length > 3 ? 11 : 13;
        parts.push(`<text x="${k.cx.toFixed(1)}" y="${(k.cy + 4).toFixed(1)}" text-anchor="middle" fill="#a8f7ff" fill-opacity="0.72" font-family="Segoe UI, sans-serif" font-size="${fs}" font-weight="600">${escXml(k.label)}</text>`);
      }
    } else if (isBare) {
      parts.push(`<polygon points="${polyStr(outer)}" fill="#14171f" stroke="#252a36" stroke-width="1"/>`);
      // Mechanical switch housing + cross stem
      const sw = 24;
      const sh = 24;
      parts.push(`<rect x="${(k.cx - sw / 2).toFixed(1)}" y="${(k.cy - sh / 2).toFixed(1)}" width="${sw}" height="${sh}" rx="4" fill="#1e232e" stroke="#363d4f" stroke-width="1.2"/>`);
      parts.push(`<rect x="${(k.cx - 8).toFixed(1)}" y="${(k.cy - 2).toFixed(1)}" width="16" height="4" rx="1.2" fill="#4f5a72"/>`);
      parts.push(`<rect x="${(k.cx - 2).toFixed(1)}" y="${(k.cy - 8).toFixed(1)}" width="4" height="16" rx="1.2" fill="#4f5a72"/>`);
      parts.push(`<circle cx="${k.cx.toFixed(1)}" cy="${(k.cy - 7).toFixed(1)}" r="2.2" fill="#6b768f"/>`);
    } else if (isLit) {
      parts.push(`<polygon points="${polyStr(outer)}" fill="url(#switchLed)" stroke="#6af2ff" stroke-opacity="0.82" stroke-width="1.2"/>`);
      parts.push(`<polygon points="${polyStr(top)}" fill="url(#litCapGrad)" fill-opacity="0.78" stroke="#c8fbff" stroke-opacity="0.55" stroke-width="0.9"/>`);
      if (k.label) {
        const fs = k.label.length > 3 ? 11 : 13;
        parts.push(`<text x="${k.cx.toFixed(1)}" y="${(k.cy + 4).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-family="Segoe UI, sans-serif" font-size="${fs}" font-weight="700">${escXml(k.label)}</text>`);
      }
    } else {
      // Unlit translucent dark polycarbonate keycaps
      parts.push(`<polygon points="${polyStr(outer)}" fill="#171a22" stroke="#2a2f3d" stroke-width="1.2"/>`);
      parts.push(`<polygon points="${polyStr(top)}" fill="url(#capGrad)" stroke="#383e50" stroke-width="0.95"/>`);
      if (k.label) {
        const fs = k.label.length > 3 ? 11 : 13;
        parts.push(`<text x="${k.cx.toFixed(1)}" y="${(k.cy + 4).toFixed(1)}" text-anchor="middle" fill="#8f98aa" font-family="Segoe UI, sans-serif" font-size="${fs}" font-weight="600">${escXml(k.label)}</text>`);
      }
    }
  }

  parts.push(`</svg>`);
  return 'data:image/svg+xml;base64,' + Buffer.from(parts.join(''), 'utf8').toString('base64');
}

function generateHeroSplashSvg() {
  const keys = buildKeyQuads();
  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="388" viewBox="20 164 1336 492">`);
  parts.push(`<defs><linearGradient id="hg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2c313d"/><stop offset="45%" stop-color="#16181f"/><stop offset="100%" stop-color="#07080b"/></linearGradient></defs>`);
  parts.push(`<polygon points="58,176 1318,176 1340,646 36,646" fill="url(#hg)" stroke="#555e73" stroke-opacity="0.7" stroke-width="2.2"/>`);
  parts.push(`<polygon points="96,198 1280,198 1299,624 77,624" fill="#090b0f" stroke="#2d3240" stroke-width="1.5"/>`);
  parts.push(`<polygon points="78,358 87,358 83,480 74,480" fill="#c7d2e4" fill-opacity="0.35"/>`);
  for (const k of keys) {
    const outer = insetQuad(k, 3.2, 3.2);
    const top = insetQuad(k, 8.5, 7.5);
    parts.push(`<polygon points="${polyStr(outer)}" fill="#151820" stroke="#2d3240" stroke-width="1.2"/>`);
    parts.push(`<polygon points="${polyStr(top)}" fill="#20242f" stroke="#3f4659" stroke-width="0.9"/>`);
  }
  parts.push(`</svg>`);
  return 'data:image/svg+xml;base64,' + Buffer.from(parts.join(''), 'utf8').toString('base64');
}

function loadAssetOrFallback(filename, mime, fallbackFn) {
  const full = path.join(assetsDir, filename);
  if ((!forceVector || !fallbackFn) && fs.existsSync(full)) {
    const buf = fs.readFileSync(full);
    return { uri: `data:${mime};base64,` + buf.toString('base64'), mode: 'photo' };
  }
  if (fallbackFn) {
    return { uri: fallbackFn(), mode: 'vector-fallback' };
  }
  throw new Error(`Required asset missing: ${full}`);
}

const barebone  = loadAssetOrFallback('01_barebone.jpg',          'image/jpeg', () => generateVectorKeyboardSvg('barebone'));
const unlit     = loadAssetOrFallback('02_transparent_unlit.jpg', 'image/jpeg', () => generateVectorKeyboardSvg('unlit'));
const lit       = loadAssetOrFallback('03_ice_cyan_lit.jpg',      'image/jpeg', () => generateVectorKeyboardSvg('lit'));
const wireframe = loadAssetOrFallback('04_wireframe_xray.jpg',    'image/jpeg', () => generateVectorKeyboardSvg('wireframe'));
const heroKb    = loadAssetOrFallback('05_hero_splash_kb.png',    'image/png',  () => generateHeroSplashSvg());
const brandLogo = loadAssetOrFallback('meow_logo_white.png',      'image/png',  null);
const brandIcon = loadAssetOrFallback('meow_icon_white.png',      'image/png',  null);
const brandFont = loadAssetOrFallback('LogoSCUnboundedSans-latin.woff2', 'font/woff2', null);

let html = fs.readFileSync(tplPath, 'utf8');
html = html.replaceAll('__BASE64_BAREBONE__',   barebone.uri);
html = html.replaceAll('__BASE64_UNLIT__',      unlit.uri);
html = html.replaceAll('__BASE64_LIT__',        lit.uri);
html = html.replaceAll('__BASE64_WIREFRAME__',  wireframe.uri);
html = html.replaceAll('__BASE64_BRAND_LOGO__', brandLogo.uri);
html = html.replaceAll('__BASE64_BRAND_ICON__', brandIcon.uri);
html = html.replaceAll('__BASE64_BRAND_FONT__', brandFont.uri);
html = html.replaceAll('__BASE64_HERO_KB__',    heroKb.uri);
html = html.replace('__INLINE_ONEMORETHINK_TABS_ENGINE__', () =>
  fs.readFileSync(path.join(assetsDir, 'onemorethink-tabs-engine.js'), 'utf8')
);

fs.writeFileSync(outPath, html, 'utf8');
const sizeMB = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(2);
const modeSummary = [barebone, unlit, lit, wireframe, heroKb].every(x => x.mode === 'photo')
  ? 'real-photo'
  : 'vector-fallback';
console.log(`Built ${outPath} (${sizeMB} MB, mode=${modeSummary}) successfully!`);
