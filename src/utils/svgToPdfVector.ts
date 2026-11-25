/**
 * Pure TypeScript SVG-to-PDF Vector Stream Converter.
 * Converts WYSIWYG millimeter-unit Print Layout SVG (`buildPageSvgString`) directly into
 * native PDF 1.4 vector operators (`m`, `l`, `c`, `re`, `f`, `S`, `B`, `W n`, `gs`, `BT/ET/Tf/Tm/Tj`)
 * plus embedded DCTDecode JPEG XObjects for raster basemap tiles and chart/logo images.
 */

import {
  dataUrlToUint8Array,
  encodeAscii,
  PDF_MM_TO_PT,
  PdfEmbeddedJpegImage,
  PdfExtGStateEntry,
  PdfVectorPageInput,
} from './pdfBinaryWriter';

interface SvgNode {
  tag: string;
  attrs: Record<string, string>;
  children: SvgNode[];
  textContent: string;
}

interface PdfRgb {
  r: number;
  g: number;
  b: number;
  a: number;
}

function unescapeXml(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(raw)) !== null) {
    attrs[m[1]] = unescapeXml(m[2] !== undefined ? m[2] : m[3] || '');
  }
  return attrs;
}

function parseSvgTree(svgText: string): SvgNode | null {
  const tokenRe = /<(\/)?([a-zA-Z0-9_:-]+)([^>]*?)(\/)?>|([^<]+)/g;
  const stack: SvgNode[] = [];
  let root: SvgNode | null = null;
  let m: RegExpExecArray | null;

  while ((m = tokenRe.exec(svgText)) !== null) {
    if (m[5] !== undefined) {
      if (stack.length > 0) {
        stack[stack.length - 1].textContent += unescapeXml(m[5]);
      }
      continue;
    }
    const isClose = Boolean(m[1]);
    const tag = m[2];
    const attrText = m[3] || '';
    const isSelfClose = Boolean(m[4]);

    if (isClose) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const node: SvgNode = {
      tag,
      attrs: parseAttributes(attrText),
      children: [],
      textContent: '',
    };
    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else if (!root) {
      root = node;
    }
    if (!isSelfClose) {
      stack.push(node);
    }
  }
  return root;
}

const NAMED_COLORS: Record<string, [number, number, number, number]> = {
  white: [255, 255, 255, 1],
  black: [0, 0, 0, 1],
  red: [255, 0, 0, 1],
  green: [0, 128, 0, 1],
  blue: [0, 0, 255, 1],
  transparent: [0, 0, 0, 0],
};

function parseCssColor(raw?: string): PdfRgb | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (!s || s === 'none' || s === 'transparent') return null;

  if (NAMED_COLORS[s]) {
    const [r, g, b, a] = NAMED_COLORS[s];
    return a <= 0 ? null : { r: r / 255, g: g / 255, b: b / 255, a };
  }

  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16) / 255,
        g: parseInt(hex[1] + hex[1], 16) / 255,
        b: parseInt(hex[2] + hex[2], 16) / 255,
        a: 1,
      };
    }
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16) / 255,
        g: parseInt(hex.slice(2, 4), 16) / 255,
        b: parseInt(hex.slice(4, 6), 16) / 255,
        a: 1,
      };
    }
    if (hex.length === 8) {
      const a = parseInt(hex.slice(6, 8), 16) / 255;
      if (a <= 0.001) return null;
      return {
        r: parseInt(hex.slice(0, 2), 16) / 255,
        g: parseInt(hex.slice(2, 4), 16) / 255,
        b: parseInt(hex.slice(4, 6), 16) / 255,
        a,
      };
    }
  }

  const rgbaMatch = s.match(/^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)$/);
  if (rgbaMatch) {
    const a = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1;
    if (a <= 0.001) return null;
    return {
      r: Math.max(0, Math.min(255, Number(rgbaMatch[1]))) / 255,
      g: Math.max(0, Math.min(255, Number(rgbaMatch[2]))) / 255,
      b: Math.max(0, Math.min(255, Number(rgbaMatch[3]))) / 255,
      a: Math.max(0, Math.min(1, a)),
    };
  }

  return null;
}

function parsePointsList(pointsStr?: string): [number, number][] {
  if (!pointsStr) return [];
  const nums = pointsStr.trim().match(/-?\d*\.?\d+(?:e[+-]?\d+)?/gi);
  if (!nums || nums.length < 2) return [];
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = Number(nums[i]);
    const y = Number(nums[i + 1]);
    if (Number.isFinite(x) && Number.isFinite(y)) out.push([x, y]);
  }
  return out;
}

function f4(n: number): string {
  return Number.isFinite(n) ? n.toFixed(4).replace(/\.?0+$/, '') || '0' : '0';
}

function rectPathOps(x: number, y: number, w: number, h: number, rx = 0, ry = 0): string {
  const rxC = Math.min(Math.max(0, rx), w / 2);
  const ryC = Math.min(Math.max(0, ry || rx), h / 2);
  if (rxC <= 0.01 && ryC <= 0.01) {
    return `${f4(x)} ${f4(y)} ${f4(w)} ${f4(h)} re`;
  }
  const k = 0.5522847498;
  const ox = rxC * k;
  const oy = ryC * k;
  const x2 = x + w;
  const y2 = y + h;
  return [
    `${f4(x + rxC)} ${f4(y)} m`,
    `${f4(x2 - rxC)} ${f4(y)} l`,
    `${f4(x2 - rxC + ox)} ${f4(y)} ${f4(x2)} ${f4(y + ryC - oy)} ${f4(x2)} ${f4(y + ryC)} c`,
    `${f4(x2)} ${f4(y2 - ryC)} l`,
    `${f4(x2)} ${f4(y2 - ryC + oy)} ${f4(x2 - rxC + ox)} ${f4(y2)} ${f4(x2 - rxC)} ${f4(y2)} c`,
    `${f4(x + rxC)} ${f4(y2)} l`,
    `${f4(x + rxC - ox)} ${f4(y2)} ${f4(x)} ${f4(y2 - ryC + oy)} ${f4(x)} ${f4(y2 - ryC)} c`,
    `${f4(x)} ${f4(y + ryC)} l`,
    `${f4(x)} ${f4(y + ryC - oy)} ${f4(x + rxC - ox)} ${f4(y)} ${f4(x + rxC)} ${f4(y)} c`,
    `h`,
  ].join(' ');
}

function ellipsePathOps(cx: number, cy: number, rx: number, ry: number): string {
  const k = 0.5522847498;
  const ox = rx * k;
  const oy = ry * k;
  return [
    `${f4(cx + rx)} ${f4(cy)} m`,
    `${f4(cx + rx)} ${f4(cy + oy)} ${f4(cx + ox)} ${f4(cy + ry)} ${f4(cx)} ${f4(cy + ry)} c`,
    `${f4(cx - ox)} ${f4(cy + ry)} ${f4(cx - rx)} ${f4(cy + oy)} ${f4(cx - rx)} ${f4(cy)} c`,
    `${f4(cx - rx)} ${f4(cy - oy)} ${f4(cx - ox)} ${f4(cy - ry)} ${f4(cx)} ${f4(cy - ry)} c`,
    `${f4(cx + ox)} ${f4(cy - ry)} ${f4(cx + rx)} ${f4(cy - oy)} ${f4(cx + rx)} ${f4(cy)} c`,
    `h`,
  ].join(' ');
}

function svgPathDToPdfOps(d: string): string {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[+-]?\d+)?/g);
  if (!tokens || tokens.length === 0) return '';

  const ops: string[] = [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;

  const isCmd = (t: string) => /^[a-zA-Z]$/.test(t);
  const nextNum = () => Number(tokens[i++]);

  while (i < tokens.length) {
    if (isCmd(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') {
        ops.push('h');
        cx = sx;
        cy = sy;
        continue;
      }
    }
    if (i >= tokens.length) break;

    switch (cmd) {
      case 'M': {
        cx = nextNum();
        cy = nextNum();
        sx = cx;
        sy = cy;
        ops.push(`${f4(cx)} ${f4(cy)} m`);
        cmd = 'L';
        break;
      }
      case 'm': {
        cx += nextNum();
        cy += nextNum();
        sx = cx;
        sy = cy;
        ops.push(`${f4(cx)} ${f4(cy)} m`);
        cmd = 'l';
        break;
      }
      case 'L': {
        cx = nextNum();
        cy = nextNum();
        ops.push(`${f4(cx)} ${f4(cy)} l`);
        break;
      }
      case 'l': {
        cx += nextNum();
        cy += nextNum();
        ops.push(`${f4(cx)} ${f4(cy)} l`);
        break;
      }
      case 'H': {
        cx = nextNum();
        ops.push(`${f4(cx)} ${f4(cy)} l`);
        break;
      }
      case 'h': {
        cx += nextNum();
        ops.push(`${f4(cx)} ${f4(cy)} l`);
        break;
      }
      case 'V': {
        cy = nextNum();
        ops.push(`${f4(cx)} ${f4(cy)} l`);
        break;
      }
      case 'v': {
        cy += nextNum();
        ops.push(`${f4(cx)} ${f4(cy)} l`);
        break;
      }
      case 'C': {
        const x1 = nextNum();
        const y1 = nextNum();
        const x2 = nextNum();
        const y2 = nextNum();
        cx = nextNum();
        cy = nextNum();
        ops.push(`${f4(x1)} ${f4(y1)} ${f4(x2)} ${f4(y2)} ${f4(cx)} ${f4(cy)} c`);
        break;
      }
      case 'c': {
        const x1 = cx + nextNum();
        const y1 = cy + nextNum();
        const x2 = cx + nextNum();
        const y2 = cy + nextNum();
        cx += nextNum();
        cy += nextNum();
        ops.push(`${f4(x1)} ${f4(y1)} ${f4(x2)} ${f4(y2)} ${f4(cx)} ${f4(cy)} c`);
        break;
      }
      case 'Q': {
        const qx = nextNum();
        const qy = nextNum();
        const x2 = nextNum();
        const y2 = nextNum();
        const c1x = cx + (2 / 3) * (qx - cx);
        const c1y = cy + (2 / 3) * (qy - cy);
        const c2x = x2 + (2 / 3) * (qx - x2);
        const c2y = y2 + (2 / 3) * (qy - y2);
        cx = x2;
        cy = y2;
        ops.push(`${f4(c1x)} ${f4(c1y)} ${f4(c2x)} ${f4(c2y)} ${f4(cx)} ${f4(cy)} c`);
        break;
      }
      case 'q': {
        const qx = cx + nextNum();
        const qy = cy + nextNum();
        const x2 = cx + nextNum();
        const y2 = cy + nextNum();
        const c1x = cx + (2 / 3) * (qx - cx);
        const c1y = cy + (2 / 3) * (qy - cy);
        const c2x = x2 + (2 / 3) * (qx - x2);
        const c2y = y2 + (2 / 3) * (qy - y2);
        cx = x2;
        cy = y2;
        ops.push(`${f4(c1x)} ${f4(c1y)} ${f4(c2x)} ${f4(c2y)} ${f4(cx)} ${f4(cy)} c`);
        break;
      }
      default: {
        // Consume unrecognized numeric token to avoid infinite loop
        i++;
        break;
      }
    }
  }
  return ops.join(' ');
}

function svgTransformToPdfCmOps(transformStr?: string): string[] {
  if (!transformStr) return [];
  const ops: string[] = [];
  const re = /(translate|scale|rotate)\(\s*([^)]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(transformStr)) !== null) {
    const fn = m[1];
    const args = m[2]
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter(Number.isFinite);
    if (fn === 'translate' && args.length >= 1) {
      const tx = args[0];
      const ty = args[1] ?? 0;
      ops.push(`1 0 0 1 ${f4(tx)} ${f4(ty)} cm`);
    } else if (fn === 'scale' && args.length >= 1) {
      const sx = args[0];
      const sy = args[1] ?? sx;
      ops.push(`${f4(sx)} 0 0 ${f4(sy)} 0 0 cm`);
    } else if (fn === 'rotate' && args.length >= 1) {
      const deg = args[0];
      if (Math.abs(deg) < 1e-6) continue;
      const rad = (deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const cx = args[1] ?? 0;
      const cy = args[2] ?? 0;
      if (cx !== 0 || cy !== 0) {
        ops.push(`1 0 0 1 ${f4(cx)} ${f4(cy)} cm`);
      }
      ops.push(`${f4(cos)} ${f4(sin)} ${f4(-sin)} ${f4(cos)} 0 0 cm`);
      if (cx !== 0 || cy !== 0) {
        ops.push(`1 0 0 1 ${f4(-cx)} ${f4(-cy)} cm`);
      }
    }
  }
  return ops;
}

const WINANSI_SPECIAL: Record<number, number> = {
  0x2013: 0x96, // en dash
  0x2014: 0x97, // em dash
  0x2018: 0x91,
  0x2019: 0x92,
  0x201c: 0x93,
  0x201d: 0x94,
  0x2022: 0x95, // bullet
  0x2026: 0x85, // ellipsis
  0x20ac: 0x80, // euro
};

function sanitizeToWinAnsiLiteral(raw: string): { escapedLiteral: string; approxCharLen: number } {
  // Replace non-WinAnsi symbols cleanly before byte encoding
  const normalized = raw
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u2248/g, '~')
    .replace(/\s+/g, ' ');

  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    let byte = 0x3f; // '?'
    if (code >= 0x20 && code <= 0x7e) {
      byte = code;
    } else if (code >= 0xa0 && code <= 0xff) {
      byte = code;
    } else if (WINANSI_SPECIAL[code] !== undefined) {
      byte = WINANSI_SPECIAL[code];
    }

    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) {
      out += '\\' + String.fromCharCode(byte);
    } else {
      out += String.fromCharCode(byte);
    }
  }
  return { escapedLiteral: out, approxCharLen: normalized.length };
}

function selectPdfFont(
  fontFamily?: string,
  fontWeight?: string,
  fontStyle?: string
): { resource: string; widthFactor: number } {
  const fam = (fontFamily || '').toLowerCase();
  const isMono = fam.includes('mono') || fam.includes('courier');
  const wNum = Number(fontWeight);
  const isBold =
    fontWeight === 'bold' ||
    fontWeight === 'extrabold' ||
    (Number.isFinite(wNum) && wNum >= 600);
  const isItalic = fontStyle === 'italic' || fontStyle === 'oblique';

  if (isMono) {
    return { resource: isBold ? 'F5' : 'F4', widthFactor: 0.6 };
  }
  if (isBold) return { resource: 'F2', widthFactor: 0.56 };
  if (isItalic) return { resource: 'F3', widthFactor: 0.52 };
  return { resource: 'F1', widthFactor: 0.52 };
}

function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = bytes[i + 1];
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    if (i + 3 >= bytes.length) break;
    const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (i + 8 < bytes.length) {
        const height = (bytes[i + 5] << 8) | bytes[i + 6];
        const width = (bytes[i + 7] << 8) | bytes[i + 8];
        if (width > 0 && height > 0) return { width, height };
      }
      break;
    }
    i += 2 + Math.max(2, segLen);
  }
  return null;
}

async function resolveDataUrlToJpegXObject(
  href: string,
  targetBoxWidthMm: number,
  targetBoxHeightMm: number,
  targetDpi: 300 | 600
): Promise<{ pixelWidth: number; pixelHeight: number; jpegBytes: Uint8Array } | null> {
  if (!href || !href.startsWith('data:image/')) return null;

  // Fast path: raw JPEG data URL
  if (href.startsWith('data:image/jpeg') || href.startsWith('data:image/jpg')) {
    const raw = dataUrlToUint8Array(href);
    const dims = parseJpegDimensions(raw);
    if (dims) {
      return { pixelWidth: dims.width, pixelHeight: dims.height, jpegBytes: raw };
    }
  }

  // Browser rasterization path for PNG / SVG data URLs (tiles, SVG charts, logos)
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }

  return await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const natW = img.naturalWidth || 512;
        const natH = img.naturalHeight || 512;
        const desiredW = Math.round((Math.max(10, targetBoxWidthMm) / 25.4) * targetDpi);
        const desiredH = Math.round((Math.max(10, targetBoxHeightMm) / 25.4) * targetDpi);
        let pxW = Math.max(natW, desiredW);
        let pxH = Math.max(natH, desiredH);
        const maxSide = targetDpi >= 600 ? 2400 : 1600;
        const scaleDown = Math.min(1, maxSide / Math.max(pxW, pxH));
        pxW = Math.max(64, Math.round(pxW * scaleDown));
        pxH = Math.max(64, Math.round(pxH * scaleDown));

        // Maintain exact natural aspect ratio
        const ar = natW / Math.max(1, natH);
        if (Math.abs(pxW / pxH - ar) > 0.05) {
          pxH = Math.max(64, Math.round(pxW / ar));
        }

        const canvas = document.createElement('canvas');
        canvas.width = pxW;
        canvas.height = pxH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, pxW, pxH);
        ctx.drawImage(img, 0, 0, pxW, pxH);
        const jpegUrl = canvas.toDataURL('image/jpeg', 0.94);
        resolve({
          pixelWidth: pxW,
          pixelHeight: pxH,
          jpegBytes: dataUrlToUint8Array(jpegUrl),
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = href;
  });
}

export interface SvgToPdfVectorOptions {
  dpi?: 300 | 600;
}

export async function svgStringToPdfPageData(
  svgString: string,
  widthMm: number,
  heightMm: number,
  options: SvgToPdfVectorOptions = {}
): Promise<PdfVectorPageInput> {
  const dpi = options.dpi || 300;
  const tree = parseSvgTree(svgString);
  const clipDefs = new Map<string, SvgNode[]>();
  const patternDefs = new Map<string, { w: number; h: number }>();

  // Pre-collect <defs> clipPaths & patterns
  function collectDefs(node: SvgNode): void {
    if (node.tag === 'clipPath' && node.attrs.id) {
      clipDefs.set(node.attrs.id, node.children);
    } else if (node.tag === 'pattern' && node.attrs.id) {
      patternDefs.set(node.attrs.id, {
        w: Math.max(2, Number(node.attrs.width) || 8),
        h: Math.max(2, Number(node.attrs.height) || 8),
      });
    }
    node.children.forEach(collectDefs);
  }
  if (tree) collectDefs(tree);

  // Pre-collect & decode any <image> nodes
  const imageCache = new Map<string, { pixelWidth: number; pixelHeight: number; jpegBytes: Uint8Array }>();
  const imageJobs: Promise<void>[] = [];
  function collectImages(node: SvgNode): void {
    if (node.tag === 'image') {
      const href = node.attrs.href || node.attrs['xlink:href'] || '';
      if (href && !imageCache.has(href)) {
        const bw = Number(node.attrs.width) || 50;
        const bh = Number(node.attrs.height) || 50;
        imageJobs.push(
          resolveDataUrlToJpegXObject(href, bw, bh, dpi).then((res) => {
            if (res) imageCache.set(href, res);
          })
        );
      }
    }
    node.children.forEach(collectImages);
  }
  if (tree) collectImages(tree);
  await Promise.all(imageJobs);

  const images: PdfEmbeddedJpegImage[] = [];
  const hrefToResName = new Map<string, string>();
  imageCache.forEach((decoded, href) => {
    const resName = `Im${images.length}`;
    hrefToResName.set(href, resName);
    images.push({
      resourceName: resName,
      pixelWidth: decoded.pixelWidth,
      pixelHeight: decoded.pixelHeight,
      jpegBytes: decoded.jpegBytes,
    });
  });

  const extGStates: PdfExtGStateEntry[] = [];
  const alphaToGsName = new Map<string, string>();
  const getGsName = (fillAlpha: number, strokeAlpha: number): string | null => {
    const fa = Math.max(0, Math.min(1, +fillAlpha.toFixed(3)));
    const sa = Math.max(0, Math.min(1, +strokeAlpha.toFixed(3)));
    if (fa >= 0.999 && sa >= 0.999) return null;
    const key = `${fa}_${sa}`;
    const existing = alphaToGsName.get(key);
    if (existing) return existing;
    const name = `GS${extGStates.length}`;
    alphaToGsName.set(key, name);
    extGStates.push({ resourceName: name, fillAlpha: fa, strokeAlpha: sa });
    return name;
  };

  const wPt = +(Math.max(10, widthMm) * PDF_MM_TO_PT).toFixed(4);
  const hPt = +(Math.max(10, heightMm) * PDF_MM_TO_PT).toFixed(4);

  const lines: string[] = [
    // Map SVG millimeter coordinates (top-left origin, Y down) directly onto PDF points
    `${PDF_MM_TO_PT.toFixed(6)} 0 0 ${(-PDF_MM_TO_PT).toFixed(6)} 0 ${hPt} cm`,
    `0 0 ${f4(widthMm)} ${f4(heightMm)} re W n`,
  ];

  const emitShapeNodeOps = (
    node: SvgNode,
    parentOpacity: number
  ): { pathOps: string; nodeOpacity: number } | null => {
    const nodeOp =
      parentOpacity * (node.attrs.opacity !== undefined ? Math.max(0, Number(node.attrs.opacity)) : 1);
    if (node.tag === 'rect') {
      const x = Number(node.attrs.x) || 0;
      const y = Number(node.attrs.y) || 0;
      const w = Number(node.attrs.width) || 0;
      const h = Number(node.attrs.height) || 0;
      if (w <= 0 || h <= 0) return null;
      return {
        pathOps: rectPathOps(x, y, w, h, Number(node.attrs.rx) || 0, Number(node.attrs.ry) || 0),
        nodeOpacity: nodeOp,
      };
    }
    if (node.tag === 'polygon') {
      const pts = parsePointsList(node.attrs.points);
      if (pts.length < 2) return null;
      const ops = pts
        .map(([px, py], idx) => `${f4(px)} ${f4(py)} ${idx === 0 ? 'm' : 'l'}`)
        .join(' ');
      return { pathOps: `${ops} h`, nodeOpacity: nodeOp };
    }
    if (node.tag === 'polyline') {
      const pts = parsePointsList(node.attrs.points);
      if (pts.length < 2) return null;
      const ops = pts
        .map(([px, py], idx) => `${f4(px)} ${f4(py)} ${idx === 0 ? 'm' : 'l'}`)
        .join(' ');
      return { pathOps: ops, nodeOpacity: nodeOp };
    }
    if (node.tag === 'line') {
      const x1 = Number(node.attrs.x1) || 0;
      const y1 = Number(node.attrs.y1) || 0;
      const x2 = Number(node.attrs.x2) || 0;
      const y2 = Number(node.attrs.y2) || 0;
      return {
        pathOps: `${f4(x1)} ${f4(y1)} m ${f4(x2)} ${f4(y2)} l`,
        nodeOpacity: nodeOp,
      };
    }
    if (node.tag === 'circle') {
      const cx = Number(node.attrs.cx) || 0;
      const cy = Number(node.attrs.cy) || 0;
      const r = Number(node.attrs.r) || 0;
      if (r <= 0) return null;
      return { pathOps: ellipsePathOps(cx, cy, r, r), nodeOpacity: nodeOp };
    }
    if (node.tag === 'ellipse') {
      const cx = Number(node.attrs.cx) || 0;
      const cy = Number(node.attrs.cy) || 0;
      const rx = Number(node.attrs.rx) || 0;
      const ry = Number(node.attrs.ry) || 0;
      if (rx <= 0 || ry <= 0) return null;
      return { pathOps: ellipsePathOps(cx, cy, rx, ry), nodeOpacity: nodeOp };
    }
    if (node.tag === 'path' && node.attrs.d) {
      const ops = svgPathDToPdfOps(node.attrs.d);
      if (!ops) return null;
      return { pathOps: ops, nodeOpacity: nodeOp };
    }
    return null;
  };

  const renderNode = (node: SvgNode, parentOpacity: number): void => {
    if (node.tag === 'defs' || node.tag === 'clipPath' || node.tag === 'pattern') return;

    const localOp = node.attrs.opacity !== undefined ? Math.max(0, Number(node.attrs.opacity)) : 1;
    const effOpacity = parentOpacity * localOp;
    if (effOpacity <= 0.001) return;

    // Handle <g> or root <svg>
    if (node.tag === 'svg' || node.tag === 'g') {
      const cmOps = svgTransformToPdfCmOps(node.attrs.transform);
      const clipMatch = node.attrs['clip-path']?.match(/url\(#([^)]+)\)/);
      const clipChildren = clipMatch ? clipDefs.get(clipMatch[1]) : undefined;
      const needWrap = cmOps.length > 0 || Boolean(clipChildren);
      if (needWrap) lines.push('q');
      if (clipChildren && clipChildren.length > 0) {
        const clipPaths: string[] = [];
        clipChildren.forEach((cn) => {
          const res = emitShapeNodeOps(cn, 1);
          if (res) clipPaths.push(res.pathOps);
        });
        if (clipPaths.length > 0) {
          lines.push(`${clipPaths.join(' ')} W n`);
        }
      }
      if (cmOps.length > 0) {
        cmOps.forEach((op) => lines.push(op));
      }
      node.children.forEach((ch) => renderNode(ch, effOpacity));
      if (needWrap) lines.push('Q');
      return;
    }

    // Handle <image>
    if (node.tag === 'image') {
      const href = node.attrs.href || node.attrs['xlink:href'] || '';
      const resName = hrefToResName.get(href);
      const decoded = imageCache.get(href);
      if (!resName || !decoded) return;

      const x = Number(node.attrs.x) || 0;
      const y = Number(node.attrs.y) || 0;
      const w = Number(node.attrs.width) || 0;
      const h = Number(node.attrs.height) || 0;
      if (w <= 0 || h <= 0) return;

      let drawX = x;
      let drawY = y;
      let drawW = w;
      let drawH = h;
      const par = (node.attrs.preserveAspectRatio || '').toLowerCase();
      if (par.includes('meet') && decoded.pixelWidth > 0 && decoded.pixelHeight > 0) {
        const scale = Math.min(w / decoded.pixelWidth, h / decoded.pixelHeight);
        drawW = decoded.pixelWidth * scale;
        drawH = decoded.pixelHeight * scale;
        drawX = x + (w - drawW) / 2;
        drawY = y + (h - drawH) / 2;
      }

      lines.push('q');
      const gs = getGsName(effOpacity, effOpacity);
      if (gs) lines.push(`/${gs} gs`);
      lines.push(
        `${f4(drawW)} 0 0 ${f4(-drawH)} ${f4(drawX)} ${f4(drawY + drawH)} cm /${resName} Do`
      );
      lines.push('Q');
      return;
    }

    // Handle <text>
    if (node.tag === 'text') {
      const rawTxt = node.textContent;
      if (!rawTxt) return;
      const fill = parseCssColor(node.attrs.fill || '#0F172A');
      if (!fill) return;
      const x = Number(node.attrs.x) || 0;
      const y = Number(node.attrs.y) || 0;
      const fontSizeMm = Math.max(0.8, Number(node.attrs['font-size']) || 3.5);
      const { resource, widthFactor } = selectPdfFont(
        node.attrs['font-family'],
        node.attrs['font-weight'],
        node.attrs['font-style']
      );
      const { escapedLiteral, approxCharLen } = sanitizeToWinAnsiLiteral(rawTxt);
      if (!escapedLiteral) return;

      const estWidthMm = approxCharLen * fontSizeMm * widthFactor;
      const anchor = node.attrs['text-anchor'] || 'start';
      const tx =
        anchor === 'middle' ? x - estWidthMm / 2 : anchor === 'end' ? x - estWidthMm : x;
      const domBase = node.attrs['dominant-baseline'] || '';
      const ty = domBase === 'central' ? y + fontSizeMm * 0.35 : y;

      const fillOp =
        node.attrs['fill-opacity'] !== undefined ? Number(node.attrs['fill-opacity']) : 1;
      const finalFillAlpha = effOpacity * fill.a * fillOp;
      const haloStroke =
        node.attrs['paint-order'] === 'stroke' ? parseCssColor(node.attrs.stroke) : null;
      const haloWidth = Number(node.attrs['stroke-width']) || 0.3;

      lines.push('q');
      const cmOps = svgTransformToPdfCmOps(node.attrs.transform);
      cmOps.forEach((op) => lines.push(op));
      const gs = getGsName(finalFillAlpha, effOpacity);
      if (gs) lines.push(`/${gs} gs`);

      if (haloStroke) {
        lines.push(`${f4(haloStroke.r)} ${f4(haloStroke.g)} ${f4(haloStroke.b)} RG`);
        lines.push(`${f4(haloWidth)} w 1 J 1 j`);
        lines.push(
          `BT /${resource} ${f4(fontSizeMm)} Tf 1 0 0 -1 ${f4(tx)} ${f4(ty)} Tm 1 Tr (${escapedLiteral}) Tj ET`
        );
      }

      lines.push(`${f4(fill.r)} ${f4(fill.g)} ${f4(fill.b)} rg`);
      lines.push(
        `BT /${resource} ${f4(fontSizeMm)} Tf 1 0 0 -1 ${f4(tx)} ${f4(ty)} Tm 0 Tr (${escapedLiteral}) Tj ET`
      );
      lines.push('Q');
      return;
    }

    // Handle offline vector grid <rect fill="url(#patId)">
    if (node.tag === 'rect' && node.attrs.fill?.startsWith('url(#')) {
      const patMatch = node.attrs.fill.match(/url\(#([^)]+)\)/);
      const pat = patMatch ? patternDefs.get(patMatch[1]) : undefined;
      if (pat) {
        const x = Number(node.attrs.x) || 0;
        const y = Number(node.attrs.y) || 0;
        const w = Number(node.attrs.width) || 0;
        const h = Number(node.attrs.height) || 0;
        if (w > 0 && h > 0) {
          lines.push('q');
          lines.push(`${f4(x)} ${f4(y)} ${f4(w)} ${f4(h)} re W n`);
          lines.push('0.886 0.910 0.941 RG 0.18 w');
          for (let gx = x; gx <= x + w; gx += pat.w) {
            lines.push(`${f4(gx)} ${f4(y)} m ${f4(gx)} ${f4(y + h)} l S`);
          }
          for (let gy = y; gy <= y + h; gy += pat.h) {
            lines.push(`${f4(x)} ${f4(gy)} m ${f4(x + w)} ${f4(gy)} l S`);
          }
          lines.push('Q');
        }
        return;
      }
    }

    // Standard geometric primitives (<rect>, <polygon>, <polyline>, <line>, <circle>, <ellipse>, <path>)
    const geom = emitShapeNodeOps(node, parentOpacity);
    if (!geom) return;

    const defaultFill = node.tag === 'line' || node.tag === 'polyline' ? 'none' : '#000000';
    const fill = parseCssColor(node.attrs.fill !== undefined ? node.attrs.fill : defaultFill);
    const stroke = parseCssColor(node.attrs.stroke);
    if (!fill && !stroke) return;

    const fillOp =
      node.attrs['fill-opacity'] !== undefined ? Number(node.attrs['fill-opacity']) : 1;
    const strokeOp =
      node.attrs['stroke-opacity'] !== undefined ? Number(node.attrs['stroke-opacity']) : 1;
    const finalFillA = fill ? geom.nodeOpacity * fill.a * fillOp : 1;
    const finalStrokeA = stroke ? geom.nodeOpacity * stroke.a * strokeOp : 1;

    lines.push('q');
    const cmOps = svgTransformToPdfCmOps(node.attrs.transform);
    cmOps.forEach((op) => lines.push(op));

    const gs = getGsName(finalFillA, finalStrokeA);
    if (gs) lines.push(`/${gs} gs`);

    if (fill) {
      lines.push(`${f4(fill.r)} ${f4(fill.g)} ${f4(fill.b)} rg`);
    }
    if (stroke) {
      lines.push(`${f4(stroke.r)} ${f4(stroke.g)} ${f4(stroke.b)} RG`);
      const sw = Math.max(0.05, Number(node.attrs['stroke-width']) || 0.25);
      lines.push(`${f4(sw)} w`);
      if (node.attrs['stroke-linecap'] === 'round') lines.push('1 J');
      else if (node.attrs['stroke-linecap'] === 'square') lines.push('2 J');
      if (node.attrs['stroke-linejoin'] === 'round') lines.push('1 j');
      if (node.attrs['stroke-dasharray']) {
        const dashNums = node.attrs['stroke-dasharray']
          .trim()
          .split(/[\s,]+/)
          .map(Number)
          .filter((n) => Number.isFinite(n) && n >= 0);
        if (dashNums.length > 0) {
          lines.push(`[${dashNums.map(f4).join(' ')}] 0 d`);
        }
      }
    }

    const paintOp = fill && stroke ? 'B' : fill ? 'f' : 'S';
    lines.push(`${geom.pathOps} ${paintOp}`);
    lines.push('Q');
  };

  if (tree) {
    renderNode(tree, 1);
  } else {
    // Fallback solid background if empty
    lines.push(`1 1 1 rg 0 0 ${f4(widthMm)} ${f4(heightMm)} re f`);
  }

  // Keep width reference valid
  void wPt;
  const contentStreamBytes = encodeAscii(lines.join('\n') + '\n');
  return {
    widthMm,
    heightMm,
    contentStreamBytes,
    images,
    extGStates,
  };
}
