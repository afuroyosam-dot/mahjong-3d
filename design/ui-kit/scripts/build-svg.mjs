/* Build Illustrator-friendly SVG 1.1 UI kit from captured layout JSON. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const KIT = path.join(ROOT, 'design/ui-kit');
const PHASES = ['lobby', 'install', 'room', 'wash', 'play', 'settings', 'score'];
const PHASE_LABEL = {
  lobby: '大廳', install: '加到主畫面教學', room: '房間等人', wash: '洗牌',
  play: '打牌', settings: '設定', score: '結算／點數'
};
const DEVICES = ['iphone-land', 'iphone-port', 'android-land', 'desktop'];

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function parseColor(c) {
  if (!c || c === 'transparent' || c === 'rgba(0, 0, 0, 0)') return null;
  const m = String(c).match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/);
  if (!m) return { hex: '#000000', a: 1 };
  const hex = '#' + [m[1], m[2], m[3]].map(n => Math.round(+n).toString(16).padStart(2, '0')).join('');
  return { hex, a: m[4] == null ? 1 : +m[4] };
}

function radiusOf(r, w, h) {
  if (!r) return 0;
  const n = parseFloat(String(r).split(' ')[0]) || 0;
  return Math.max(0, Math.min(n, w / 2, h / 2));
}

function fontOf(node) {
  const f = node.font || '';
  const w = +node.weight || 500;
  if (/Noto Serif TC|Songti TC|PMingLiU|serif/i.test(f) && !/Noto Sans TC/i.test(f.split(',')[0])) {
    return { family: 'Noto Serif TC', weight: 900 };
  }
  return { family: 'Noto Sans TC', weight: w >= 700 ? 700 : 500 };
}

function gid(node, i, prefix) {
  const base = node.id || (node.cls ? node.cls.split(/\s+/)[0] : node.tag) || 'el';
  return `${prefix}${base}_${i}`.replace(/[^A-Za-z0-9_\-]/g, '_');
}

function shadowRects(node) {
  const sh = node.shadow || '';
  if (!sh || sh === 'none') return '';
  const r = radiusOf(node.radius, node.w, node.h);
  const out = [];
  if (/rgb\(28,\s*138,\s*98\)|#1c8a62/i.test(sh) || /0px 6px 0px/.test(sh) || /0px 4px 0px/.test(sh)) {
    const jade2 = /0px 9px/.test(sh) || /0px 6px 0px rgb\(15/.test(sh) ? 9 : 6;
    const jade = /0px 4px/.test(sh) && !/0px 6px 0px rgb\(28/.test(sh) ? 4 : 6;
    out.push(`<rect x="${node.x}" y="${node.y + jade2}" width="${node.w}" height="${node.h}" rx="${r}" fill="#0f5f43"/>`);
    out.push(`<rect x="${node.x}" y="${node.y + jade}" width="${node.w}" height="${node.h}" rx="${r}" fill="#1c8a62"/>`);
  } else if (/rgb\(109,\s*16,\s*24\)|#6d1018/i.test(sh)) {
    out.push(`<rect x="${node.x}" y="${node.y + 4}" width="${node.w}" height="${node.h}" rx="${r}" fill="#6d1018"/>`);
  } else if (/rgb\(42,\s*12,\s*20\)|#2a0c14/i.test(sh)) {
    out.push(`<rect x="${node.x}" y="${node.y + 6}" width="${node.w}" height="${node.h}" rx="${r}" fill="#2a0c14"/>`);
  } else if (/0px 3px 0px/.test(sh) || /0px 2px 0px/.test(sh)) {
    out.push(`<rect x="${node.x}" y="${node.y + 3}" width="${node.w}" height="${node.h}" rx="${r}" fill="#000000" fill-opacity="0.45"/>`);
  }
  return out.join('');
}

function isTileFace(node) {
  return node.tag === 'i' && node.cls !== 'av' && node.cls !== 'spav' && node.w >= 16 && node.h >= 20;
}

function shouldDrawShape(node) {
  if (isTileFace(node)) return true;
  if (node.inputType === 'range') return false;
  const bg = parseColor(node.bg);
  const hasBg = bg && bg.a > 0.04;
  const grad = node.bgImage && node.bgImage !== 'none' && node.bgImage !== 'atlas';
  return hasBg || grad || (node.shadow && node.shadow !== 'none');
}

function shapeFill(node) {
  if (isTileFace(node)) return { hex: '#fbf3df', a: 1 };
  if (node.bgImage && /linear-gradient/.test(node.bgImage)) {
    if (/247,\s*237,\s*216|#f7edd8/i.test(node.bgImage) || node.id === 'scorepop') return { hex: '#f7edd8', a: 1 };
    if (node.id === 'autowait') return { hex: '#2c141b', a: 1 };
  }
  return parseColor(node.bg);
}

function textAnchor(node, rot) {
  if (rot) return 'middle';
  if (node.id === 'copy') return 'start';
  if (node.tag === 'button' || node.align === 'center') return 'middle';
  if (/\b(av|spav|tile|flat|chip|dai|n)\b/.test(node.cls) || node.tag === 'b' || node.tag === 'u') return 'middle';
  if (node.w <= 28 && node.h <= 28) return 'middle';
  if (node.align === 'right' || node.align === 'end') return 'end';
  return 'start';
}

function wrapLines(raw, size, maxW) {
  const src = String(raw || '').split(/\n/);
  const lines = [];
  const limit = Math.max(8, maxW);
  for (const para of src) {
    const chars = [...para];
    let cur = '';
    for (const ch of chars) {
      const next = cur + ch;
      if ([...next].length * size * 0.92 > limit && cur) {
        lines.push(cur);
        cur = ch;
      } else cur = next;
    }
    if (cur) lines.push(cur);
  }
  return lines.length ? lines : [''];
}

function textPos(node, rot) {
  const anchor = textAnchor(node, rot);
  let x = node.x + node.w / 2;
  if (anchor === 'start') x = node.x + Math.max(8, node.padL || 10);
  if (anchor === 'end') x = node.x + node.w - 6;
  const tallLabel = node.tag === 'label' && node.h > node.size * 2.4;
  const y = tallLabel ? node.y + (node.padT || 0) + node.size * 0.95 : node.y + node.h / 2 + node.size * 0.35;
  return { x, y, anchor };
}

function drawText(node, rot) {
  const raw = (node.text || '').trim();
  if (!raw) return '';
  if (node.tag === 'svg' || node.tag === 'path' || node.inputType === 'range') return '';
  const { family, weight } = fontOf(node);
  let fill = parseColor(node.color) || { hex: '#fff6e6', a: 1 };
  const bg = parseColor(node.bg);
  if (bg && bg.a > 0.5) {
    const lum = hex => {
      const n = parseInt(hex.slice(1), 16);
      return (((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11);
    };
    if (Math.abs(lum(fill.hex) - lum(bg.hex)) < 28) fill = { hex: '#fff6e6', a: 1 };
  }
  const { x, y, anchor } = textPos(node, rot);
  const maxW = Math.max(12, node.w - (anchor === 'middle' ? 4 : (node.padL || 8) + 4));
  const canWrap = node.tag !== 'input' && node.tag !== 'select' && node.h >= node.size * 1.85 && [...raw].length * node.size * 0.7 > maxW;
  const lines = canWrap ? wrapLines(raw, node.size, Math.max(maxW, node.size * 2)) : raw.split(/\n/).filter(Boolean);
  const tspans = lines.map((ln, i) => {
    const dy = i === 0 ? 0 : node.size * 1.15;
    return `<tspan x="${x}" dy="${dy}">${esc(ln)}</tspan>`;
  }).join('');
  const text = `<text x="${x}" y="${y - (lines.length - 1) * node.size * 0.55}" text-anchor="${anchor}" font-family="${family}" font-size="${node.size}" font-weight="${weight}" fill="${fill.hex}" fill-opacity="${fill.a}">${tspans}</text>`;
  if (!rot) return text;
  const cx = node.x + node.w / 2, cy = node.y + node.h / 2;
  return `<g transform="rotate(90 ${cx} ${cy})">${text}</g>`;
}

function drawRange(node) {
  const y = node.y + node.h / 2;
  const pct = Math.max(0, Math.min(1, (+node.value || 0) / 100));
  const x1 = node.x + 2, x2 = node.x + node.w - 2;
  const kx = x1 + (x2 - x1) * pct;
  return `<rect x="${x1}" y="${y - 2}" width="${x2 - x1}" height="4" rx="2" fill="#3a0f1a"/>`
    + `<rect x="${x1}" y="${y - 2}" width="${Math.max(4, kx - x1)}" height="4" rx="2" fill="#7eb6ff"/>`
    + `<circle cx="${kx}" cy="${y}" r="7" fill="#7eb6ff"/>`;
}

function drawNode(node, i, rot, prefix) {
  const parts = [];
  parts.push(shadowRects(node));
  if (node.inputType === 'range') {
    parts.push(drawRange(node));
  } else if (shouldDrawShape(node)) {
    const fill = shapeFill(node);
    if (fill) {
      const r = isTileFace(node) ? Math.min(6, node.w / 4) : radiusOf(node.radius, node.w, node.h);
      const stroke = isTileFace(node) && node.w >= 40 ? ' stroke="#ffd86b" stroke-width="3"' : '';
      parts.push(`<rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="${r}" fill="${fill.hex}" fill-opacity="${fill.a}"${stroke}/>`);
    }
  }
  if (node.id === 'copy') {
    parts.push(drawText({ ...node, text: '桌號' }, rot));
  } else if (node.text) {
    parts.push(drawText(node, rot));
  }
  const body = parts.filter(Boolean).join('');
  if (!body) return '';
  return `<g id="${gid(node, i, prefix)}">${body}</g>`;
}

function guides(device, W, H, prefix) {
  const ins = device.insets;
  const rad = device.radius || 0;
  const grid = [];
  for (let x = 0; x <= W; x += 8) grid.push(`<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="#7dffb3" stroke-opacity="0.18" stroke-width="0.4"/>`);
  for (let y = 0; y <= H; y += 8) grid.push(`<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#7dffb3" stroke-opacity="0.18" stroke-width="0.4"/>`);

  let chrome = '';
  if (device.island === 'land') {
    chrome += `<rect x="0" y="${H / 2 - 63}" width="37" height="126" rx="18" fill="#000" fill-opacity="0.55"/>`;
    chrome += `<text x="8" y="${H / 2}" font-family="Noto Sans TC" font-size="9" fill="#ffd86b" transform="rotate(-90 8 ${H / 2})">Dynamic Island</text>`;
    chrome += `<rect x="${W / 2 - 67}" y="${H - 13}" width="134" height="5" rx="2.5" fill="#fff6e6" fill-opacity="0.7"/>`;
  } else if (device.island === 'port') {
    chrome += `<rect x="${W / 2 - 63}" y="11" width="126" height="37" rx="18" fill="#000" fill-opacity="0.55"/>`;
    chrome += `<text x="${W / 2}" y="34" text-anchor="middle" font-family="Noto Sans TC" font-size="10" fill="#ffd86b">Dynamic Island</text>`;
    chrome += `<rect x="0" y="0" width="${W}" height="${ins.t}" fill="#000" fill-opacity="0.28"/>`;
    chrome += `<text x="12" y="18" font-family="Noto Sans TC" font-size="11" fill="#fff6e6">9:41</text>`;
    chrome += `<rect x="${W / 2 - 67}" y="${H - 13}" width="134" height="5" rx="2.5" fill="#fff6e6" fill-opacity="0.7"/>`;
  } else if (device.island === 'android') {
    chrome += `<rect x="0" y="0" width="${W}" height="${ins.t}" fill="#000" fill-opacity="0.35"/>`;
    chrome += `<text x="12" y="16" font-family="Noto Sans TC" font-size="11" fill="#fff6e6">12:00</text>`;
    chrome += `<rect x="${W / 2 - 54}" y="${H - 10}" width="108" height="4" rx="2" fill="#fff6e6" fill-opacity="0.65"/>`;
  }

  const keep = {
    x: Math.max(ins.l + 96, W * 0.18),
    y: Math.max(ins.t + 52, 56),
    w: W - Math.max(ins.l + 96, W * 0.18) - Math.max(ins.r + 96, W * 0.18),
    h: H - Math.max(ins.t + 52, 56) - Math.max(ins.b + 72, 88)
  };

  return `
  <g id="${prefix}GUIDE_grid">${grid.join('')}</g>
  <g id="${prefix}GUIDE_keepout">
    <rect x="${keep.x}" y="${keep.y}" width="${Math.max(40, keep.w)}" height="${Math.max(40, keep.h)}" fill="#ffd86b" fill-opacity="0.06" stroke="#ffd86b" stroke-width="1.2" stroke-dasharray="6 4"/>
    <text x="${keep.x + 8}" y="${keep.y + 16}" font-family="Noto Sans TC" font-size="11" fill="#ffd86b">KEEP-OUT 牌桌／手牌</text>
  </g>
  <g id="${prefix}GUIDE_safearea">
    <rect x="0" y="0" width="${W}" height="${H}" fill="none" stroke="#ff6a5a" stroke-width="1"/>
    <rect x="${ins.l}" y="${ins.t}" width="${W - ins.l - ins.r}" height="${H - ins.t - ins.b}" fill="none" stroke="#7dffb3" stroke-width="1.4" stroke-dasharray="5 3"/>
    ${ins.l ? `<rect x="0" y="0" width="${ins.l}" height="${H}" fill="#ff6a5a" fill-opacity="0.16"/>` : ''}
    ${ins.r ? `<rect x="${W - ins.r}" y="0" width="${ins.r}" height="${H}" fill="#ff6a5a" fill-opacity="0.16"/>` : ''}
    ${ins.t ? `<rect x="0" y="0" width="${W}" height="${ins.t}" fill="#ff6a5a" fill-opacity="0.16"/>` : ''}
    ${ins.b ? `<rect x="0" y="${H - ins.b}" width="${W}" height="${ins.b}" fill="#ff6a5a" fill-opacity="0.16"/>` : ''}
    <text x="${ins.l + 6}" y="${ins.t + 14}" font-family="Noto Sans TC" font-size="10" fill="#7dffb3">SAFE ${ins.l}/${ins.t}/${ins.r}/${ins.b}</text>
  </g>
  <g id="${prefix}GUIDE_device">
    <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="${rad}" fill="none" stroke="#fff6e6" stroke-width="2"/>
    ${chrome}
  </g>`;
}

function artboard(device, phase, layout, imageHref, ox = 0, oy = 0, prefix = '') {
  const W = device.w, H = device.h;
  const rot = !!layout.rot;
  const hud = [];
  layout.nodes.forEach((node, i) => {
    if (node.x + node.w < 0 || node.y + node.h < 0 || node.x > W || node.y > H) return;
    if (['lobby', 'room', 'stage', 'bar', 'dock', 'dockrow', 'seats', 'play', 'acts', 'tingui', 'tingdock', 'tools', 'auto'].includes(node.id) && !shouldDrawShape(node) && !node.text) return;
    const g = drawNode(node, i, rot, prefix);
    if (g) hud.push(g);
  });
  return `
<g id="${prefix}ART_${device.id}_${phase}" transform="translate(${ox} ${oy})">
  <title>${esc(device.label)} · ${esc(PHASE_LABEL[phase])}</title>
  <clipPath id="clip_${device.id}_${phase}"><rect x="0" y="0" width="${W}" height="${H}" rx="${device.radius || 0}"/></clipPath>
  <g clip-path="url(#clip_${device.id}_${phase})">
    <g id="${prefix}BG_table">
      <rect x="0" y="0" width="${W}" height="${H}" fill="#240b13"/>
      <image href="${esc(imageHref)}" xlink:href="${esc(imageHref)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>
    </g>
    <g id="${prefix}HUD">${hud.join('\n')}</g>
    ${guides(device, W, H, prefix)}
  </g>
  <text x="8" y="${H + 16}" font-family="Noto Sans TC" font-size="12" fill="#3a0f1a">${esc(device.label)} / ${esc(PHASE_LABEL[phase])}  ${W}×${H}</text>
</g>`;
}

function svgDoc(w, h, body) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
${body}
</svg>
`;
}

fs.mkdirSync(path.join(KIT, 'screens'), { recursive: true });
const masterParts = [];
let cursorY = 24;
let masterW = 0;

for (const id of DEVICES) {
  for (const phase of PHASES) {
    const jsonPath = path.join(KIT, 'tables', `${id}-${phase}.json`);
    if (!fs.existsSync(jsonPath)) continue;
    const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const device = data.device;
    const screen = svgDoc(device.w, device.h + 24, artboard(device, phase, data.layout, `../tables/${id}-${phase}.png`));
    fs.writeFileSync(path.join(KIT, 'screens', `${id}-${phase}.svg`), screen);
    masterParts.push(artboard(device, phase, data.layout, `tables/${id}-${phase}.png`, 24, cursorY, `${id}_${phase}_`));
    masterW = Math.max(masterW, device.w + 48);
    cursorY += device.h + 48;
  }
}

fs.writeFileSync(path.join(KIT, 'mahjong-ui-kit.svg'), svgDoc(masterW, cursorY, masterParts.join('\n')));
console.log('built svg screens', masterParts.length, 'master', masterW + 'x' + cursorY);
