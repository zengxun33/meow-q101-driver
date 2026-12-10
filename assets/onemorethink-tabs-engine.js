/* Verbatim MIT WebGL2 Liquid Glass engine (dom-snapshot + engine + glass-gather + slider runtime) from https://liquidglass.onemorethink.dev (bilalgursen/liquid-glass) */
window.OneMoreThinkGlass = (function() {
  'use strict';
  const __dom = (function() {
const isVisibleColor = (color)=>!!color && color !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(color) && !/\/\s*0\)$/.test(color);
function splitTop(text, separator) {
    const parts = [];
    let depth = 0;
    let start = 0;
    for(let i = 0; i < text.length; i++){
        const ch = text[i];
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        else if (ch === separator && depth === 0) {
            parts.push(text.slice(start, i));
            start = i + 1;
        }
    }
    parts.push(text.slice(start));
    return parts.map((part)=>part.trim()).filter(Boolean);
}
const lengthOf = (token, span)=>token.endsWith('%') ? span * parseFloat(token) / 100 : parseFloat(token) || 0;
function along(token, free) {
    if (!token) return free / 2;
    const calc = /^calc\(([-\d.]+)% ([+-]) ([\d.]+)px\)$/.exec(token);
    if (calc) return free * Number(calc[1]) / 100 + (calc[2] === '-' ? -1 : 1) * Number(calc[3]);
    if (/^-?[\d.]/.test(token)) return lengthOf(token, free);
    return token === 'left' || token === 'top' ? 0 : token === 'right' || token === 'bottom' ? free : free / 2;
}
function placeOf(position, freeX, freeY) {
    let [a, b, c, d] = splitTop(position, ' ');
    if (d) return [
        a === 'right' ? freeX - along(b, freeX) : along(b, freeX),
        c === 'bottom' ? freeY - along(d, freeY) : along(d, freeY)
    ];
    if (a === 'top' || a === 'bottom' || b === 'left' || b === 'right') [a, b] = [
        b,
        a
    ];
    return [
        along(a, freeX),
        along(b, freeY)
    ];
}
const verdicts = new WeakMap();
function isClean(source, key = '') {
    const known = verdicts.get(source);
    if (known && known.key === key) return known.ok;
    let ok = false;
    try {
        const probe = document.createElement('canvas');
        probe.width = probe.height = 1;
        const ctx = probe.getContext('2d', {
            willReadFrequently: true
        });
        if (ctx) {
            ctx.drawImage(source, 0, 0, 1, 1);
            ctx.getImageData(0, 0, 1, 1);
            ok = true;
        }
    } catch  {}
    verdicts.set(source, {
        key,
        ok
    });
    return ok;
}
const waiting = new WeakMap();
function isLoaded(image, onStale) {
    if (image.complete) return image.naturalWidth > 0;
    if (!onStale) return false;
    let callbacks = waiting.get(image);
    if (!callbacks) {
        const pending = callbacks = new Set();
        waiting.set(image, pending);
        image.addEventListener('load', ()=>{
            waiting.delete(image);
            pending.forEach((notify)=>notify());
        }, {
            once: true
        });
    }
    callbacks.add(onStale);
    return false;
}
const isSameOrigin = (src)=>{
    try {
        const url = new URL(src, location.href);
        return url.protocol === 'data:' || url.protocol === 'blob:' || url.origin === location.origin;
    } catch  {
        return false;
    }
};
const copies = new Map();
function imageCopy(src) {
    let image = copies.get(src);
    if (!image) {
        if (copies.size > 200) copies.clear();
        image = new Image();
        if (!isSameOrigin(src)) image.crossOrigin = 'anonymous';
        image.decoding = 'async';
        image.src = src;
        copies.set(src, image);
    }
    return image;
}
function drawFitted(ctx, source, sw, sh, box, radius, style) {
    const fit = style.objectFit;
    let w = box.w;
    let h = box.h;
    if (fit !== 'fill') {
        const contain = Math.min(box.w / sw, box.h / sh);
        const k = fit === 'cover' ? Math.max(box.w / sw, box.h / sh) : fit === 'none' ? 1 : fit === 'scale-down' ? Math.min(1, contain) : contain;
        w = sw * k;
        h = sh * k;
    }
    const [ox, oy] = placeOf(style.objectPosition, box.w - w, box.h - h);
    const clips = radius > 0 || w > box.w + 0.5 || h > box.h + 0.5;
    if (clips) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(box.x, box.y, box.w, box.h, radius);
        ctx.clip();
    }
    ctx.drawImage(source, box.x + ox, box.y + oy, w, h);
    if (clips) ctx.restore();
}
const svgCache = new WeakMap();
let svgTaints = false;
function drawSvg(ctx, svg, color, box, onStale, cacheKey) {
    if (svgTaints) return;
    const key = `${color}|${cacheKey}|${Math.round(box.w)}x${Math.round(box.h)}`;
    let entry = svgCache.get(svg);
    if (!entry || entry.key !== key) {
        const clone = svg.cloneNode(true);
        const originals = [
            svg,
            ...svg.querySelectorAll('*')
        ];
        const clones = [
            clone,
            ...clone.querySelectorAll('*')
        ];
        originals.forEach((original, i)=>{
            const style = getComputedStyle(original);
            const target = clones[i];
            target.removeAttribute('class');
            target.style.fill = style.fill;
            target.style.stroke = style.stroke;
            target.style.animation = 'none';
        });
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        clone.setAttribute('width', String(box.w));
        clone.setAttribute('height', String(box.h));
        clone.style.color = color;
        const image = new Image();
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`;
        entry = {
            key,
            image
        };
        svgCache.set(svg, entry);
    }
    if (!isLoaded(entry.image, onStale)) return;
    if (isClean(entry.image)) ctx.drawImage(entry.image, box.x, box.y, box.w, box.h);
    else svgTaints = true;
}
function parseStops(args, currentColor) {
    const stops = [];
    for (const arg of args){
        const tokens = splitTop(arg, ' ');
        const positions = [];
        while(tokens.length && /^-?[\d.]+(%|px)$/.test(tokens[tokens.length - 1]))positions.unshift(tokens.pop());
        if (!tokens.length) continue;
        const color = tokens.join(' ').replace(/currentcolor/gi, currentColor);
        if (!positions.length) stops.push({
            color,
            at: null,
            px: false
        });
        for (const position of positions)stops.push({
            color,
            at: parseFloat(position),
            px: position.endsWith('px')
        });
    }
    return stops.length > 1 ? stops : null;
}
function parseImage(text, currentColor) {
    const url = /^url\((['"]?)(.*)\1\)$/.exec(text);
    if (url) return {
        kind: 'url',
        src: url[2]
    };
    const gradient = /^(repeating-)?(linear|radial)-gradient\(([\s\S]*)\)$/.exec(text);
    if (!gradient) return null;
    const repeating = !!gradient[1];
    const args = splitTop(gradient[3], ',');
    const first = args[0] ?? '';
    const head = first.replace(/\bin\s+[\w-]+(\s+\w+\s+hue)?/i, '').trim();
    const spaceOnly = head === '' && first !== '';
    if (gradient[2] === 'linear') {
        let angle = Math.PI;
        let corner = '';
        let isDirection = spaceOnly;
        if (/^to\s/.test(head)) {
            const v = /top/.test(head) ? 't' : /bottom/.test(head) ? 'b' : '';
            const hz = /left/.test(head) ? 'l' : /right/.test(head) ? 'r' : '';
            if (v && hz) corner = v + hz;
            else angle = ({
                t: 0,
                r: Math.PI / 2,
                b: Math.PI,
                l: Math.PI * 1.5
            })[v || hz] ?? Math.PI;
            isDirection = true;
        } else if (/^-?[\d.]+(deg|grad|rad|turn)$/.test(head)) {
            const n = parseFloat(head);
            angle = head.endsWith('turn') ? n * Math.PI * 2 : head.endsWith('grad') ? n * Math.PI / 200 : head.endsWith('rad') ? n : n * Math.PI / 180;
            isDirection = true;
        }
        const stops = parseStops(isDirection ? args.slice(1) : args, currentColor);
        return stops && {
            kind: 'linear',
            repeating,
            stops,
            angle,
            corner
        };
    }
    const isShape = spaceOnly || /^(circle|ellipse|closest-|farthest-|at\s|-?[\d.]+(px|%))/.test(head);
    const [shape = '', at = 'center'] = isShape ? head.split(/\s*\bat\s+/) : [];
    const size = shape.match(/-?[\d.]+(px|%)/g) ?? [];
    const stops = parseStops(isShape ? args.slice(1) : args, currentColor);
    return stops && {
        kind: 'radial',
        repeating,
        stops,
        circle: /circle/.test(shape) || size.length === 1,
        extent: /(closest|farthest)-(side|corner)/.exec(shape)?.[0] ?? 'farthest-corner',
        size,
        at
    };
}
const parsed = new Map();
function imagesOf(style) {
    const value = style.backgroundImage;
    const key = /currentcolor/i.test(value) ? `${value}|${style.color}` : value;
    let images = parsed.get(key);
    if (!images) {
        if (parsed.size > 300) parsed.clear();
        images = splitTop(value, ',').map((image)=>parseImage(image, style.color));
        parsed.set(key, images);
    }
    return images;
}
function clearOf(color) {
    const legacy = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(color);
    if (legacy) return `rgba(${legacy[1]}, ${legacy[2]}, ${legacy[3]}, 0)`;
    const modern = /^([a-z-]+\([^/)]+?)\s*(\/[^)]*)?\)$/.exec(color);
    return modern ? `${modern[1]} / 0)` : color;
}
function rampOf(stops, length, repeating, reach = 1) {
    const at = stops.map((stop)=>stop.at === null ? null : stop.px ? stop.at / Math.max(length, 1e-6) : stop.at / 100);
    if (at[0] === null) at[0] = 0;
    if (at[at.length - 1] === null) at[at.length - 1] = 1;
    for(let i = 1; i < at.length; i++){
        if (at[i] === null) {
            let j = i;
            while(at[j] === null)j++;
            const a = at[i - 1];
            const b = Math.max(at[j], a);
            for(let k = i; k < j; k++)at[k] = a + (b - a) * (k - i + 1) / (j - i + 1);
        }
        at[i] = Math.max(at[i], at[i - 1]);
    }
    let list = [];
    stops.forEach((stop, i)=>{
        const p = at[i];
        const before = stops[i - 1];
        const after = stops[i + 1];
        const fades = !isVisibleColor(stop.color);
        const fromBefore = fades && !!before && isVisibleColor(before.color);
        const toAfter = fades && !!after && isVisibleColor(after.color);
        if (fromBefore) list.push([
            p,
            clearOf(before.color)
        ]);
        if (toAfter) list.push([
            p,
            clearOf(after.color)
        ]);
        if (!fromBefore && !toAfter) list.push([
            p,
            stop.color
        ]);
    });
    let from = list[0][0];
    let to = list[list.length - 1][0];
    const period = to - from;
    if (repeating && period > 1e-4) {
        const first = Math.floor(-from / period);
        const count = Math.ceil((reach - from) / period) - first;
        if (count > 200) return null;
        const one = list;
        list = [];
        for(let k = first; k < first + count; k++)for (const [p, color] of one)list.push([
            p + k * period,
            color
        ]);
        from += first * period;
        to = from + count * period;
    }
    const span = Math.max(to - from, 0.02 / Math.max(length, 1e-6));
    return {
        from,
        to: from + span,
        stops: list.map(([p, color])=>[
                Math.min(1, Math.max(0, (p - from) / span)),
                color
            ])
    };
}
function fillGradient(ctx, gradient, w, h) {
    if (gradient.kind === 'linear') {
        let angle = gradient.angle;
        if (gradient.corner) {
            const base = Math.atan2(h, w);
            angle = ({
                tr: base,
                br: Math.PI - base,
                bl: Math.PI + base,
                tl: -base
            })[gradient.corner] ?? base;
        }
        const sin = Math.sin(angle);
        const cos = Math.cos(angle);
        const length = Math.abs(w * sin) + Math.abs(h * cos);
        const ramp = rampOf(gradient.stops, length, gradient.repeating);
        if (!ramp) return;
        const x = (t)=>w / 2 + sin * length * (t - 0.5);
        const y = (t)=>h / 2 - cos * length * (t - 0.5);
        const fill = ctx.createLinearGradient(x(ramp.from), y(ramp.from), x(ramp.to), y(ramp.to));
        for (const [p, color] of ramp.stops)fill.addColorStop(p, color);
        ctx.fillStyle = fill;
        ctx.fillRect(0, 0, w, h);
        return;
    }
    const [cx, cy] = placeOf(gradient.at, w, h);
    const dx = [
        Math.abs(cx),
        Math.abs(w - cx)
    ];
    const dy = [
        Math.abs(cy),
        Math.abs(h - cy)
    ];
    const pick = gradient.extent.startsWith('closest') ? Math.min : Math.max;
    let rx = pick(...dx);
    let ry = pick(...dy);
    if (gradient.size.length) {
        rx = lengthOf(gradient.size[0], w);
        ry = gradient.size[1] ? lengthOf(gradient.size[1], h) : rx;
    } else if (gradient.circle) rx = ry = gradient.extent.endsWith('corner') ? Math.hypot(rx, ry) : pick(rx, ry);
    else if (gradient.extent.endsWith('corner')) {
        rx *= Math.SQRT2;
        ry *= Math.SQRT2;
    }
    if (rx < 0.01 || ry < 0.01) return;
    const ramp = rampOf(gradient.stops, rx, gradient.repeating, Math.hypot(Math.max(...dx) / rx, Math.max(...dy) / ry));
    if (!ramp) return;
    const inner = Math.max(0, rx * ramp.from);
    const fill = ctx.createRadialGradient(0, 0, inner, 0, 0, Math.max(rx * ramp.to, inner + 1e-3));
    for (const [p, color] of ramp.stops)fill.addColorStop(p, color);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = fill;
    ctx.fillRect(-cx, -cy * rx / ry, w, h * rx / ry);
    ctx.restore();
}
function paintBackgrounds(ctx, style, area, bounds, onStale) {
    const images = imagesOf(style);
    const sizes = splitTop(style.backgroundSize, ',');
    const positions = splitTop(style.backgroundPosition, ',');
    const repeats = splitTop(style.backgroundRepeat, ',');
    for(let n = images.length - 1; n >= 0; n--){
        const image = images[n];
        if (!image) continue;
        let source = null;
        let tw = area.w;
        let th = area.h;
        if (image.kind === 'url') {
            source = imageCopy(image.src);
            if (!isLoaded(source, onStale) || !isClean(source)) continue;
            tw = source.naturalWidth;
            th = source.naturalHeight;
        }
        const size = sizes[n % sizes.length] ?? 'auto';
        if (size === 'cover' || size === 'contain') {
            const k = (size === 'cover' ? Math.max : Math.min)(area.w / tw, area.h / th);
            tw *= k;
            th *= k;
        } else {
            const [sw = 'auto', sh = 'auto'] = splitTop(size, ' ');
            const ratio = tw / th;
            if (sw !== 'auto') tw = lengthOf(sw, area.w);
            if (sh !== 'auto') th = lengthOf(sh, area.h);
            if (source && sw !== 'auto' && sh === 'auto') th = tw / ratio;
            if (source && sw === 'auto' && sh !== 'auto') tw = th * ratio;
        }
        if (!(tw >= 0.5 && th >= 0.5)) continue;
        const [ox, oy] = placeOf(positions[n % positions.length] ?? '0% 0%', area.w - tw, area.h - th);
        const repeat = repeats[n % repeats.length] ?? 'repeat';
        const [repeatX, repeatY = repeatX] = repeat.split(' ');
        const tilesX = repeat !== 'repeat-y' && repeatX !== 'no-repeat';
        const tilesY = repeat !== 'repeat-x' && repeatY !== 'no-repeat';
        const x0 = area.x + ox;
        const y0 = area.y + oy;
        const i0 = tilesX ? Math.floor((bounds.x - x0) / tw) : 0;
        const i1 = tilesX ? Math.floor((bounds.x + bounds.w - x0 - 0.01) / tw) : 0;
        const j0 = tilesY ? Math.floor((bounds.y - y0) / th) : 0;
        const j1 = tilesY ? Math.floor((bounds.y + bounds.h - y0 - 0.01) / th) : 0;
        if ((i1 - i0 + 1) * (j1 - j0 + 1) > 400) continue;
        try {
            for(let j = j0; j <= j1; j++){
                for(let i = i0; i <= i1; i++){
                    ctx.save();
                    ctx.translate(x0 + i * tw, y0 + j * th);
                    if (source) ctx.drawImage(source, 0, 0, tw, th);
                    else fillGradient(ctx, image, tw, th);
                    ctx.restore();
                }
            }
        } catch  {
            ctx.restore();
        }
    }
}
function drawText(ctx, node, style, originX, originY, lang, isVisible, range) {
    const raw = node.textContent ?? '';
    let text = raw.replace(/\s+/g, ' ').trim();
    if (!text) return;
    range.selectNodeContents(node);
    const lines = [
        ...range.getClientRects()
    ].filter((rect)=>rect.width > 0.5);
    if (!lines.some(isVisible)) return;
    const transform = style.textTransform;
    if (transform === 'uppercase') text = text.toLocaleUpperCase(lang);
    else if (transform === 'lowercase') text = text.toLocaleLowerCase(lang);
    else if (transform === 'capitalize') text = text.replace(/(^|\s)(\S)/g, (_, gap, letter)=>gap + letter.toUpperCase());
    const rtl = style.direction === 'rtl';
    ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = 'left';
    ctx.fillStyle = style.color;
    ctx.textBaseline = 'alphabetic';
    const metrics = ctx.measureText('HgÄ°Å');
    const ascent = metrics.fontBoundingBoxAscent;
    const descent = metrics.fontBoundingBoxDescent;
    const space = ctx.measureText(' ').width;
    const words = text.split(' ');
    let next = 0;
    lines.forEach((rect, i)=>{
        let line = '';
        if (i === lines.length - 1) line = words.slice(next).join(' ');
        else {
            while(next < words.length){
                const candidate = line ? `${line} ${words[next]}` : words[next];
                if (line && ctx.measureText(candidate).width > rect.width + 1) break;
                line = candidate;
                next++;
            }
        }
        if (!line || !isVisible(rect)) return;
        const lead = i === 0 && !rtl && /^\s/.test(raw) && rect.width - ctx.measureText(line).width > space * 0.5 ? space : 0;
        const baseline = rect.top - originY + (rect.height - (ascent + descent)) / 2 + ascent;
        ctx.fillText(line, rect.left - originX + lead, baseline);
    });
}
let scratch;
function blurBackdrop(ctx, box, radius, blurPx) {
    const matrix = ctx.getTransform();
    const scale = matrix.a;
    const scaleY = matrix.d;
    const left = Math.max(0, Math.floor(box.x * scale + matrix.e));
    const top = Math.max(0, Math.floor(box.y * scaleY + matrix.f));
    const w = Math.min(ctx.canvas.width, Math.ceil((box.x + box.w) * scale + matrix.e)) - left;
    const h = Math.min(ctx.canvas.height, Math.ceil((box.y + box.h) * scaleY + matrix.f)) - top;
    if (w < 1 || h < 1) return;
    const pad = Math.ceil(blurPx * scale * 3);
    scratch ??= document.createElement('canvas');
    scratch.width = w + 2 * pad;
    scratch.height = h + 2 * pad;
    const copy = scratch.getContext('2d');
    if (!copy) return;
    copy.imageSmoothingEnabled = false;
    copy.drawImage(ctx.canvas, left, top, w, h, pad, pad, w, h);
    copy.drawImage(scratch, pad, pad, 1, h, 0, pad, pad, h);
    copy.drawImage(scratch, pad + w - 1, pad, 1, h, pad + w, pad, pad, h);
    copy.drawImage(scratch, 0, pad, w + 2 * pad, 1, 0, 0, w + 2 * pad, pad);
    copy.drawImage(scratch, 0, pad + h - 1, w + 2 * pad, 1, 0, pad + h, w + 2 * pad, pad);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, radius);
    ctx.clip();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(left, top, w, h);
    ctx.filter = `blur(${blurPx * scale}px)`;
    ctx.drawImage(scratch, left - pad, top - pad);
    ctx.restore();
}
function layerOf(style, inFlexOrGrid) {
    const positioned = style.position !== 'static';
    const z = (positioned || inFlexOrGrid) && style.zIndex !== 'auto' ? parseInt(style.zIndex, 10) || 0 : 0;
    if (z) return [
        z < 0 ? 0 : 3,
        z
    ];
    const stacks = positioned || style.opacity !== '1' || style.transform !== 'none' || style.filter !== 'none' || style.isolation === 'isolate' || (style.backdropFilter || 'none') !== 'none';
    return [
        stacks ? 2 : 1,
        0
    ];
}
function clipShape(value, box) {
    if (!value || value === 'none') return null;
    const path = /^path\((?:[a-z-]+\s*,\s*)?["'](.*)["']\)$/s.exec(value);
    if (path) {
        const shape = new Path2D();
        shape.addPath(new Path2D(path[1]), new DOMMatrix().translate(box.x, box.y));
        return shape;
    }
    const inset = /^inset\((.*)\)$/s.exec(value);
    if (!inset) return null;
    const [sides, round = ''] = inset[1].split(/\s+round\s+/);
    const length = (token, of)=>token.endsWith('%') ? parseFloat(token) / 100 * of : parseFloat(token) || 0;
    const t = sides.trim().split(/\s+/);
    const top = length(t[0], box.h);
    const right = length(t[1] ?? t[0], box.w);
    const bottom = length(t[2] ?? t[0], box.h);
    const left = length(t[3] ?? t[1] ?? t[0], box.w);
    const w = Math.max(0, box.w - left - right);
    const h = Math.max(0, box.h - top - bottom);
    const shape = new Path2D();
    shape.roundRect(box.x + left, box.y + top, w, h, Math.min(round ? length(round.trim().split(/\s+/)[0], Math.min(w, h)) : 0, w / 2, h / 2));
    return shape;
}
const isEmpty = (rect)=>rect.width <= 0 || rect.height <= 0 || rect.width <= 1 && rect.height <= 1;
let locale;
function localeOf(lang) {
    if (locale?.of === lang) return locale.is;
    let is;
    try {
        is = Intl.getCanonicalLocales(lang)[0];
    } catch  {}
    locale = {
        of: lang,
        is
    };
    return is;
}
function drawDom(ctx, root, options) {
    const { origin, region, pinnedIn, skip, onStale, cacheKey = document.documentElement.className, found } = options;
    const originX = origin.left;
    const originY = origin.top;
    const deferred = [];
    const intersects = (rect)=>!region || rect.right > region.left && rect.left < region.right && rect.bottom > region.top && rect.top < region.bottom;
    const lang = localeOf(document.documentElement.lang);
    const range = document.createRange();
    const walk = (element, parentOpacity, isDeferred = false, style = getComputedStyle(element), measured)=>{
        if (skip?.(element)) return;
        if (style.display === 'none' || style.visibility === 'hidden') return;
        const opacity = parentOpacity * Number(style.opacity);
        if (opacity < 0.01) return;
        if (!isDeferred && element !== root && (style.position === 'fixed' || style.position === 'sticky')) {
            deferred.push({
                element,
                opacity: parentOpacity
            });
            found?.pinned.push(element);
            return;
        }
        const drawChildren = ()=>{
            const inFlexOrGrid = /flex|grid/.test(style.display);
            const children = [];
            for (const node of element.childNodes){
                if (!(node instanceof Element)) {
                    children.push({
                        node,
                        childStyle: null,
                        layer: 1,
                        z: 0
                    });
                    continue;
                }
                const childStyle = getComputedStyle(node);
                let rect;
                if (childStyle.position !== 'fixed' && childStyle.position !== 'sticky' && childStyle.display !== 'contents') {
                    rect = node.getBoundingClientRect();
                    if (isEmpty(rect) || !intersects(rect)) continue;
                }
                const [layer, z] = layerOf(childStyle, inFlexOrGrid);
                children.push({
                    node,
                    childStyle,
                    layer,
                    z,
                    rect
                });
            }
            children.sort((a, b)=>a.layer - b.layer || a.z - b.z);
            for (const { node, childStyle, rect } of children){
                if (childStyle) walk(node, opacity, false, childStyle, rect);
                else if (node.nodeType === Node.TEXT_NODE) {
                    ctx.globalAlpha = opacity;
                    drawText(ctx, node, style, originX, originY, lang, intersects, range);
                }
            }
        };
        if (style.display === 'contents') {
            drawChildren();
            return;
        }
        const rect = measured ?? element.getBoundingClientRect();
        if (isEmpty(rect) || !intersects(rect)) return;
        if (found) {
            if (isDeferred) found.touched = true;
            else if (!found.loose) {
                const inline = element.style;
                found.loose = style.animationName !== 'none' || style.backgroundImage !== 'none' && style.backgroundAttachment.includes('fixed') || !!inline && !!(inline.transform || inline.translate || inline.rotate || inline.scale);
            }
        }
        const box = {
            x: rect.left - originX,
            y: rect.top - originY,
            w: rect.width,
            h: rect.height
        };
        const shape = clipShape(style.clipPath, box);
        if (shape) {
            ctx.save();
            ctx.clip(shape);
        }
        try {
            paintBox(element, style, rect, box, opacity, drawChildren);
        } finally{
            if (shape) ctx.restore();
        }
    };
    const paintBox = (element, style, rect, box, opacity, drawChildren)=>{
        const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, rect.width / 2, rect.height / 2);
        const backdropBlur = /blur\(([\d.]+)px\)/.exec(style.backdropFilter);
        if (backdropBlur) blurBackdrop(ctx, box, radius, Number(backdropBlur[1]));
        ctx.globalAlpha = opacity;
        const hasBox = style.backgroundClip !== 'text';
        if (hasBox && isVisibleColor(style.backgroundColor)) {
            ctx.beginPath();
            ctx.roundRect(box.x, box.y, box.w, box.h, radius);
            ctx.fillStyle = style.backgroundColor;
            ctx.fill();
        }
        if (hasBox && style.backgroundImage !== 'none') {
            const bounds = {
                ...box
            };
            if (region) {
                bounds.x = Math.max(box.x, region.left - originX);
                bounds.y = Math.max(box.y, region.top - originY);
                bounds.w = Math.min(box.x + box.w, region.right - originX) - bounds.x;
                bounds.h = Math.min(box.y + box.h, region.bottom - originY) - bounds.y;
            }
            const area = style.backgroundAttachment.includes('fixed') ? {
                x: -originX,
                y: -originY,
                w: innerWidth,
                h: innerHeight
            } : box;
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(box.x, box.y, box.w, box.h, radius);
            ctx.clip();
            paintBackgrounds(ctx, style, area, bounds, onStale);
            ctx.restore();
        }
        const borderWidth = parseFloat(style.borderTopWidth) || 0;
        if (borderWidth > 0 && style.borderTopStyle !== 'none' && isVisibleColor(style.borderTopColor)) {
            ctx.beginPath();
            ctx.roundRect(box.x + borderWidth / 2, box.y + borderWidth / 2, box.w - borderWidth, box.h - borderWidth, Math.max(0, radius - borderWidth / 2));
            ctx.lineWidth = borderWidth;
            ctx.strokeStyle = style.borderTopColor;
            ctx.setLineDash(style.borderTopStyle === 'dashed' ? [
                4,
                3
            ] : []);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        if (element instanceof SVGSVGElement) {
            drawSvg(ctx, element, style.color, box, onStale, cacheKey);
            return;
        }
        if (element instanceof HTMLCanvasElement) {
            if (element.width && element.height && isClean(element)) ctx.drawImage(element, box.x, box.y, box.w, box.h);
            return;
        }
        if (element instanceof HTMLImageElement) {
            const src = element.currentSrc || element.src;
            if (!src) return;
            const image = element.complete && element.naturalWidth && isClean(element, src) ? element : imageCopy(src);
            if (isLoaded(image, onStale) && isClean(image, src)) drawFitted(ctx, image, image.naturalWidth, image.naturalHeight, box, radius, style);
            return;
        }
        if (element instanceof HTMLVideoElement) {
            if (element.readyState >= 2 && element.videoWidth && isClean(element, element.currentSrc)) drawFitted(ctx, element, element.videoWidth, element.videoHeight, box, radius, style);
            return;
        }
        const clips = element !== root && style.overflow !== 'visible' && element !== document.body && element !== document.documentElement;
        if (clips) {
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(box.x, box.y, box.w, box.h, radius);
            ctx.clip();
        }
        drawChildren();
        if (clips) ctx.restore();
    };
    walk(root, 1);
    for(let i = 0; i < deferred.length; i++){
        if (pinnedIn) {
            const rect = deferred[i].element.getBoundingClientRect();
            if (!(rect.right > pinnedIn.left && rect.left < pinnedIn.right && rect.bottom > pinnedIn.top && rect.top < pinnedIn.bottom)) continue;
        }
        walk(deferred[i].element, deferred[i].opacity, true);
    }
    ctx.globalAlpha = 1;
}
function drawAround(ctx, root, box, reach, options) {
    drawDom(ctx, root, {
        ...options,
        origin: box,
        region: {
            left: box.left - reach,
            top: box.top - reach,
            right: box.left + box.width + reach,
            bottom: box.top + box.height + reach
        }
    });
}

    return { drawDom, drawAround };
  })();
  const __eng = (function() {
function stepSpring(s, target, { omega, zeta }, dt) {
    const d = s.x - target;
    if (zeta > 0.9995) {
        const b = s.v + omega * d;
        const e = Math.exp(-omega * dt);
        s.x = target + (d + b * dt) * e;
        s.v = (s.v - omega * b * dt) * e;
    } else {
        const wd = omega * Math.sqrt(1 - zeta * zeta);
        const b = (s.v + zeta * omega * d) / wd;
        const e = Math.exp(-zeta * omega * dt);
        const cos = Math.cos(wd * dt);
        const sin = Math.sin(wd * dt);
        const x = (d * cos + b * sin) * e;
        s.x = target + x;
        s.v = e * wd * (b * cos - d * sin) - zeta * omega * x;
    }
    const scale = Math.max(1, Math.abs(target));
    const settled = Math.abs(s.x - target) < 5e-4 * scale && Math.abs(s.v) < 0.005 * scale;
    if (settled) {
        s.x = target;
        s.v = 0;
    }
    return !settled;
}
const GLOW = {
    amount: 3.55,
    stack: 3,
    select: 0.45,
    selectReach: 1.6,
    selectSpread: 1.2,
    selectLeave: 0.5,
    reach: 1.65,
    spread: 3,
    hold: 0.2,
    riseSpeed: 60,
    fadeSpeed: 5.5,
    spreadSpeed: 5,
    cover: 0.9,
    coverUntil: 0.1,
    coverFadeSpeed: 10,
    halo: 0.35
};
const MIRROR = {
    line: 1,
    band: 0.7,
    depth: 0.58,
    fall: 1,
    soft: 1,
    gain: 1.8,
    dim: 0.65,
    under: 0.08,
    underFull: 0.24,
    reach: 0.55,
    reachMin: 24,
    reachMax: 96,
    near: 0.25,
    mid: 0.35,
    far: 0.4,
    bounce: 0.6,
    tint: 1
};
const GLOW_SMALL = {
    ...GLOW,
    reach: 0.7,
    spread: 0.7,
    riseSpeed: 24,
    coverUntil: 0.5
};
const GLOW_BRIEF = {
    hold: 0.05,
    riseSpeed: 90,
    fadeSpeed: 11,
    spreadSpeed: 10
};
const MORPH_GLOW = {
    ...GLOW,
    stack: 3.5,
    hold: 0.5
};
const MORPH_GLOW_SMALL = {
    ...GLOW_SMALL,
    stack: MORPH_GLOW.stack,
    hold: MORPH_GLOW.hold
};
const LIGHT = {
    on: true,
    strength: 0.3,
    strengthDark: 0.16,
    press: 1,
    size: 0.9,
    sizeMin: 36,
    sizeMax: 180,
    rise: 0.24,
    riseBounce: 0.2,
    fade: 0.42
};
const SPRINGS = {
    press: {
        omega: 16,
        zeta: 0.6
    },
    hoverX: {
        omega: 17,
        zeta: 0.42
    },
    hoverY: {
        omega: 12,
        zeta: 0.34
    },
    dropletOut: {
        omega: 5,
        zeta: 0.72
    },
    dropletIn: {
        omega: 13,
        zeta: 0.7
    },
    budBody: {
        omega: 9,
        zeta: 0.6
    },
    budOut: {
        omega: 10.8,
        zeta: 0.75
    },
    budIn: {
        omega: 31.46,
        zeta: 1
    },
    slide: {
        omega: 14,
        zeta: 0.75
    },
    drag: {
        omega: 40,
        zeta: 0.999
    }
};
const PULL = {
    on: true,
    smallUntil: 72,
    smallReach: 4,
    smallReachPerPx: 0.15,
    reach: 3,
    reachPerPx: 0.04,
    reachMax: 10,
    resistance: 0.55,
    follow: 0.18,
    followPerPx: 5e-4,
    release: 0.5,
    releaseBounce: 0.42,
    stretch: 0.5,
    stretchPerSpeed: 7e-5,
    stretchPerDrift: 5e-5,
    smallStretchMax: 0.2,
    stretchMax: 0.12,
    driftIn: 12,
    driftOut: 10
};
const COHESION = {
    on: true,
    reach: 1.2,
    reachMin: 2,
    reachMax: 6,
    light: 0.07,
    lightFade: 1
};
function cohesionSoftness(height) {
    if (!COHESION.on) return 0;
    return Math.min(Math.max(COHESION.reach * height, COHESION.reachMin), Math.max(COHESION.reachMin, COHESION.reachMax));
}
const BUD = {
    wait: 0.117,
    lead: 0.05,
    stagger: 0.02,
    from: 0.5,
    seed: 0.35,
    grown: 0.55,
    grownStep: 0.05,
    overshoot: 0.06,
    softness: 0.26
};
const HANDED_ON = new WeakSet();
const QUICK = {
    stretch: {
        open: 2.12,
        close: 1.12
    },
    morph: {
        open: 3.4,
        close: 2.08
    },
    menu: {
        open: 0.4,
        close: 0.27
    }
};
let tempoNow = 'default';
const tempoListeners = new Set();
const glassTempo = ()=>tempoNow;
function setGlassTempo(tempo) {
    tempoNow = tempo;
    if (typeof document !== 'undefined') {
        if (tempo === 'quick') document.documentElement.dataset.glassTempo = 'quick';
        else delete document.documentElement.dataset.glassTempo;
    }
    tempoListeners.forEach((l)=>l());
}
function onGlassTempo(listener) {
    tempoListeners.add(listener);
    return ()=>void tempoListeners.delete(listener);
}
const tempoOf = (own)=>own ?? tempoNow;
const TEMPO_CSS = `[data-glass-tempo=quick]{--glass-swap-time:.25s;--glass-swap-ease:cubic-bezier(0.23,1,0.32,1);--glass-letter-time:.25s;--glass-letter-ease:cubic-bezier(0.23,1,0.32,1)}
[data-glass-tempo=default]{--glass-swap-time:.38s;--glass-swap-ease:cubic-bezier(.2,.8,.2,1);--glass-letter-time:.4s;--glass-letter-ease:ease-out}`;
function rubberBand(offset, limit, resistance = 0.55) {
    if (!(limit > 0)) return 0;
    return Math.sign(offset) * limit * (1 - 1 / (Math.abs(offset) * resistance / limit + 1));
}
const GOOEY = {
    weight: 6,
    openSpeed: 11,
    openDamping: 1,
    closeSpeed: 26,
    detachAt: 0.1,
    snapSpeed: 5.6,
    neckSoftness: 50,
    neckPull: 11,
    kick: 6,
    recoilSpeed: 4,
    recoilDamping: 1,
    triggerJolt: 0,
    panelJolt: 0,
    triggerSag: 6,
    itemsAt: 0.85,
    itemsGap: 0.06,
    itemsFade: 0.22,
    smallNeckSoftness: 14,
    smallEdgeFade: 1,
    smallEdgeReach: 0.5,
    smallNeck: 0.6,
    smallNeckWide: 1.2
};
const MORPH = {
    openSpeed: 30,
    openDamping: 1,
    crossSpeed: 16,
    crossDamping: 0.58,
    pinch: 0,
    calmSpeed: 12,
    closePace: 1.7,
    labelOut: 0.02,
    contentFade: 0.75,
    labelBlur: 0,
    contentBlur: 5.5,
    zoom: 1,
    gooey: 0,
    softness: 40,
    seed: 1,
    cornersFrom: 0.3,
    weight: 8,
    kick: 8,
    swingSpeed: 17.5,
    swingDamping: 0.6,
    throw: 80,
    openDelay: 0.1,
    drop: 60,
    dropDelay: 0.2,
    dropSpeed: 9,
    dropDamping: 1,
    closeDelay: 0,
    closeSoft: 1,
    closeSpeed: 14,
    closeFade: 0.12,
    closeGlowReach: 1,
    closeKick: 1,
    frostFrom: 0,
    frostTo: 0.05
};
const MENU = {
    open: 0.94,
    openBounce: 0.18,
    close: 0.56,
    closeBounce: 0.1,
    lead: 1.6,
    follow: 1.4,
    round: 0.34,
    roundFrom: 0.35,
    roundUntil: 0.8,
    labelFrom: 0.02,
    labelTo: 0.3,
    labelBlur: 3,
    contentFrom: 0.4,
    contentTo: 0.9,
    closeFade: 0.12,
    contentBlur: 6,
    frostFrom: 0,
    frostTo: 0.3
};
const lerp = (a, b, t)=>a + (b - a) * t;
const clamp = (v, a = 0, b = 1)=>Math.max(a, Math.min(b, v));
const smooth = (a, b, v)=>{
    const t = clamp((v - a) / (b - a));
    return t * t * (3 - 2 * t);
};
const mixRgb = (a, b, t)=>[
        lerp(a[0], b[0], t),
        lerp(a[1], b[1], t),
        lerp(a[2], b[2], t)
    ];
const rgbCss = (c)=>`rgb(${Math.round(c[0] * 255)} ${Math.round(c[1] * 255)} ${Math.round(c[2] * 255)})`;
const isVisibleColor = (c)=>!!c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c) && !/\/\s*0\)$/.test(c);
function surfaceColorOf(el) {
    for(let a = el; a; a = a.parentElement){
        const c = getComputedStyle(a).backgroundColor;
        if (isVisibleColor(c)) return c;
    }
    return getComputedStyle(document.documentElement).colorScheme.includes('dark') ? 'black' : 'white';
}
const DESIGN_HEIGHT = 120;
const DROP_NAMES = [
    'uDrops[0]',
    'uDrops[1]',
    'uDrops[2]',
    'uDrops[3]'
];
const VERTEX = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }
`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uSize, uCenter, uHalf, uLightDir;
uniform float uUnit, uDevicePx, uRadius, uBevel, uBodyX, uBand, uFieldRadius;
// The body's four corners, where they differ (GlassLens.corners): top left, top right, bottom
// right, bottom left. uCorners is their radius, uFieldCorners the radius the bend follows at each
// (as uRadius and uFieldRadius, which all four equal on every other glass).
uniform vec4 uCorners, uFieldCorners;
uniform vec3 uDrop;
// More droplets (GlassLens.droplets), four at most: centre, radius, bridge softness.
uniform vec4 uDrops[4];
uniform float uDropCount;
uniform vec4 uBlob;
uniform vec2 uBlobShape, uBlobNeck, uBlobFade;
uniform float uRim, uCaustic, uInner, uTopRefl, uTopBase, uRimWidth, uFresnel;
uniform float uShadow, uShadowSoft, uShadowOffset, uShadowFlush;
uniform float uLightMix, uEdgeClear;
uniform vec3 uSurface, uColor, uBorder;
uniform float uBorderWidth, uBorderAlpha;
// An outline (GlassLens.outline): its colour and opacity, and its width.
uniform vec4 uOutline;
uniform float uOutlineWidth;
uniform sampler2D uBack, uFront;
uniform float uTextured, uRefract, uMag, uDisp, uBlurCenter, uBlurEdge, uBlurShift, uFrost, uFrostBlur, uFrostMix;
uniform float uFrostEdge, uSaturation, uBendCurve, uEdgeBand;
uniform vec2 uRadial;
uniform vec4 uBezel;
uniform float uBezelShine;
uniform vec4 uGlow;
uniform vec2 uGlowHalo;
uniform float uGlowBlob;
uniform vec4 uLight;
uniform vec4 uBlobMat;
uniform vec4 uBlobLine;
uniform vec4 uBlobLook;
// The frost of large glass, worked out beforehand at a fraction of the size (FROST_PASS in the
// engine). uFrostPass.x: 0 = no such picture, the frost is worked out here as ever; 1 = this draw
// is that picture; 2 = this draw reads it. Then how many pixels one of its texels covers each
// way, and 1 / (that x the picture's size), to find a pixel in it.
uniform sampler2D uFrostPic;
uniform vec4 uFrostPass;
// How many halvings smaller the picture of the page was painted (BACK_SKIP in the engine): its
// mip levels are read that many lower.
uniform float uBackSkip;
uniform float uCssPx;
uniform sampler2D uAround;
uniform vec4 uAroundBox;
uniform float uAroundScale, uReach;
uniform vec4 uMirror, uSeen;
uniform vec2 uBounce;
uniform float uFall, uSoft;
uniform vec2 uUnder;
// The glass this one melts into (COHESION), up to four, in this glass's design units. uNear: centre
// (from the lens centre) and half size. uNearShape: corner radius, the radius its bend follows (as
// uFieldRadius), the bridge's softness, bevel. What the two share across the bridge: uNearTint
// (tint colour and how much of it covers clear glass, or the colour of tinted glass), uNearLine
// (rim line colour and opacity), uNearLook (bend, 1 = clear, rim line width, cursor light angle),
// uNearShade (shadow, its softness and offset, its design unit in this glass's), uNearMirror (as
// uMirror.z, uReach and uSoft, and how much it mirrors, Ã this glass's) and the light of a press,
// uNearGlow and uNearLight (as uGlow and uLight).
// uNearPair: 1 = that glass's canvas lies over this one's; how joined the two are (0 = apart, 1 =
// the bridge between them has some body: the light of a press on either fills both).
uniform float uNearCount;
uniform vec4 uNear[4], uNearShape[4], uNearTint[4], uNearLine[4], uNearLook[4], uNearShade[4], uNearMirror[4], uNearGlow[4], uNearLight[4];
uniform vec2 uNearPair[4];
// How far the light of a press runs into the glass it reaches before it has faded (Ã its half height).
uniform float uNearFade;
out vec4 outColor;

// design units -> texture uv (textures are uploaded flipped: top row at v = 1)
vec2 toUv(vec2 d) {
  vec2 q = d * uUnit;
  return clamp(vec2(q.x / uSize.x, 1.0 - q.y / uSize.y), vec2(0.0005), vec2(0.9995));
}
vec3 backdrop(vec2 st, float lod) {
  vec4 c = textureLod(uBack, st, max(lod - uBackSkip, 0.0));
  return c.rgb + (1.0 - c.a) * uSurface;
}
// What surrounds the glass (GlassLens.reflection), at a point of the canvas in design units and
// blurred over spread. Where the picture is empty, or there is none, it is the surface colour.
vec3 around(vec2 d, float spread) {
  vec2 st = clamp((d - uAroundBox.xy) / uAroundBox.zw, vec2(0.002), vec2(0.998));
  vec4 c = textureLod(uAround, vec2(st.x, 1.0 - st.y), log2(max(spread * uAroundScale, 1.0)));
  return c.rgb + (1.0 - c.a) * uSurface;
}
// Frosted glass: the backdrop under a gaussian blur of deviation sigma (design units),
// gathered from 32 taps on a golden-angle spiral out to 2.5 deviations. Each tap reads a
// mip about as wide as the gap between taps, so the frost stays smooth while the backdrop moves.
vec3 frosted(vec2 p, float sigma) {
  float lod = max(log2(sigma * 0.8 * uUnit) - 0.5, 0.0);
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < 32; i++) {
    float f = float(i) + 0.5;
    float r = sqrt(f / 32.0) * 2.5 * sigma;
    float a = f * 2.39996323;
    float w = exp(-0.5 * r * r / (sigma * sigma));
    sum += backdrop(toUv(p + r * vec2(cos(a), sin(a))), lod) * w;
    total += w;
  }
  return sum / total;
}
// The sharp bend: the backdrop at p pushed by bend, its colours split slightly.
vec3 bent(vec2 p, vec2 bend, float split, float lod) {
  return vec3(
    backdrop(toUv(p + bend * (1.0 + split)), lod).r,
    backdrop(toUv(p + bend), lod).g,
    backdrop(toUv(p + bend * (1.0 - split)), lod).b);
}
float roundRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
// The body: a rounded box with a radius of its own in each corner. (The four distances agree
// where the quadrants meet: away from a corner, a rounded box does not depend on its radius.)
float bodyRect(vec2 p, vec4 r) {
  return roundRect(p, uHalf, p.x < 0.0 ? (p.y < 0.0 ? r.x : r.w) : (p.y < 0.0 ? r.y : r.z));
}
float melt(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
  return mix(a, b, h) - k * h * (1.0 - h);
}
// The glass shape: a pill body, smoothly unioned with a separating droplet.
float bodyShape(vec2 p) {
  float body = bodyRect(p - vec2(uBodyX, 0.0), uCorners);
  if (uDrop.y > 0.0) {
    float d = length(p - vec2(uDrop.x, 0.0)) - uDrop.y;
    float k = max(uDrop.z, 1e-3);
    float h = clamp(0.5 + 0.5 * (d - body) / k, 0.0, 1.0);
    body = mix(d, body, h) - k * h * (1.0 - h);
  }
  // A row of droplets: each melts into the body and the droplets before it, so they leave as a chain.
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uDropCount) break;
    body = melt(length(p - uDrops[i].xy) - uDrops[i].z, body, max(uDrops[i].w, 1e-3));
  }
  return body;
}
// ...and with the optional second box (uBlobShape.y = its bridge softness, 0 = none).
float blobSoft(vec2 p) {
  float k = uBlobShape.y;
  if (uBlobNeck.y > 0.0) {
    float n = (p.x - uBlobNeck.x) / uBlobNeck.y;
    // A peaked falloff: as the softness drops, the bridge thins into a thread before it breaks.
    k *= exp(0.2 - sqrt(n * n + 0.04));
  }
  // On a small body the bridge belongs to the side that faces the second box: towards the far
  // edge the softness fades out (uBlobFade: how much, and how far in), or it raises a ridge there.
  if (uBlobFade.x > 0.0) {
    float back = smoothstep(-uHalf.y, -uHalf.y + 2.0 * uHalf.y * max(uBlobFade.y, 0.01), p.y * sign(uBlob.y));
    k *= mix(1.0, back, uBlobFade.x);
  }
  return max(k, 1e-3);
}
// The glass's own shape: the body, its droplet and its blob.
float selfShape(vec2 p) {
  float s = bodyShape(p);
  if (uBlobShape.y <= 0.0) return s;
  return melt(roundRect(p - uBlob.xy, uBlob.zw, uBlobShape.x), s, blobSoft(p));
}
// A glass this one melts into (COHESION): a rounded box.
float nearBox(int i, vec2 p) {
  return roundRect(p - uNear[i].xy, uNear[i].zw, uNearShape[i].x);
}
// The shape: its own, melted into every glass within reach.
float shape(vec2 p) {
  float s = selfShape(p);
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uNearCount) break;
    s = melt(nearBox(i, p), s, max(uNearShape[i].z, 1e-3));
  }
  return s;
}
// What casts the drop shadow: the body alone once a blob has a glass of its own.
float caster(vec2 p) {
  return uBlobShape.y > 0.0 && uBlobLine.z > 0.5 ? bodyShape(p) : shape(p);
}
// The body with corners at least as round as the bend is deep (see uBand in main).
float field(vec2 p) {
  float f = bodyRect(p - vec2(uBodyX, 0.0), uFieldCorners);
  if (uBlobShape.y > 0.0) f = melt(roundRect(p - uBlob.xy, uBlob.zw, uBlobShape.x), f, blobSoft(p));
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uNearCount) break;
    f = melt(roundRect(p - uNear[i].xy, uNear[i].zw, uNearShape[i].y), f, max(uNearShape[i].z, 1e-3));
  }
  return f;
}
// The reference darkens linear colour; on sRGB values the same factor is k^(1/2.2).
float dim(float k) { return pow(clamp(k, 0.0, 1.0), 1.0 / 2.2); }
vec3 dim(vec3 k) { return pow(clamp(k, 0.0, 1.0), vec3(1.0 / 2.2)); }
float height(vec2 p, float bevel) {
  float t = pow(clamp(-shape(p) / bevel, 0.0, 1.0), 1.0 / 1.4);
  return sqrt(1.0 - (1.0 - t) * (1.0 - t));
}
// Radial bend (the SVG card's): towards the centre, strongest at the rim, fading over the
// half size. uRadial is the full bend per axis (design units); uEdgeBand / 0.35 = bendDepth.
float radialRatio(float d) {
  return clamp(1.0 - abs(d) / (min(uHalf.x, uHalf.y) * uEdgeBand / 0.35), 0.0, 1.0);
}
// d = shape(q): the caller has it already.
vec2 radialBend(vec2 q, float d) {
  vec2 c = q - vec2(uBodyX, 0.0);
  float k = pow(radialRatio(d), uBendCurve) * smoothstep(1.5 * uCssPx, -0.5 * uCssPx, d);
  return -c / max(length(c), 1e-4) * k * uRadial;
}
// Frost after the bend: every tap is bent on its own, and taps outside the glass are left
// out (the SVG filter saw nothing beyond the card), so the rim keeps its colour.
vec3 frostedRadial(vec2 q, float dq, float sigma) {
  float lod = max(log2(sigma * 0.8 * uUnit) - 0.5, 0.0);
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < 32; i++) {
    float f = float(i) + 0.5;
    float r = sqrt(f / 32.0) * 2.5 * sigma;
    float a = f * 2.39996323;
    vec2 t = q + r * vec2(cos(a), sin(a));
    // One shape per tap: it masks the tap and bends it.
    float dt = shape(t);
    float w = exp(-0.5 * r * r / (sigma * sigma)) * step(dt, 0.0);
    sum += backdrop(toUv(uCenter + t + radialBend(t, dt)), lod) * w;
    total += w;
  }
  return total > 1e-4 ? sum / total : backdrop(toUv(uCenter + q + radialBend(q, dq)), lod);
}
// How much of the frost this deep in the glass is read from the picture (0 = worked out here).
// Within four of the picture's texels of the rim it is worked out in full: it changes too fast
// there for a smaller picture. The picture fades in over the inner half of that band.
float frostDeep(float d) {
  if (uFrostPass.x < 1.5) return 0.0;
  float band = 4.0 * uFrostPass.y * uDevicePx;
  return 1.0 - smoothstep(-band, -0.5 * band, d);
}
vec3 frostPicture() {
  return texture(uFrostPic, gl_FragCoord.xy * uFrostPass.zw).rgb;
}

void main() {
  // The frost's own pass draws one texel for every uFrostPass.y pixels each way, and a little
  // past the rim, so that a pixel on the rim finds its neighbours in the picture.
  bool pre = uFrostPass.x > 0.5 && uFrostPass.x < 1.5;
  vec2 fc = pre ? gl_FragCoord.xy * uFrostPass.y : gl_FragCoord.xy;
  float frostReach = pre ? 1.0 + 2.0 * uFrostPass.y * uDevicePx : 1.0;
  vec2 px = vec2(fc.x, uSize.y - fc.y);
  vec2 local = px / uUnit - uCenter;
  float dist = shape(local);

  // Melted into other glass (COHESION), both canvases draw one body: each its own side of the line
  // where the two glasses are as near (side: how much nearer the nearest neighbour is here). What
  // the look depends on is shared across the bridge: a neighbour takes r / (1 + Î£ r) of it, none
  // deep in this glass, half on that line, all of it deep in its own glass. Both canvases work out
  // the same values on the line, so it does not show. Without neighbours, each is this glass's own.
  float side = -1.0;
  float share = 1.0;
  float mine = dist;
  float nearTotal = 1.0;
  float nearT[4] = float[4](0.0, 0.0, 0.0, 0.0);
  float nearD[4] = float[4](0.0, 0.0, 0.0, 0.0);
  float scale = 1.0;
  float bevel = uBevel;
  float refract = uRefract;
  float blurShift = uBlurShift;
  float shadowAmount = uShadow;
  float shadowSoft = uShadowSoft;
  float shadowOffset = uShadowOffset;
  float ny = local.y / uHalf.y;
  float nx = (local.x - uBodyX) / uHalf.x;
  float ly = local.y;
  vec2 lightDir = uLightDir;
  vec3 lineColor = uBorder;
  float lineAlpha = step(1e-4, uBorderWidth) * uBorderAlpha;
  float lineWidth = uBorderWidth;
  vec3 mirrorShape = vec3(uMirror.z, uReach, uSoft);
  float glowNear = 0.0;
  float lightNear = 0.0;
  float ownLight = 1.0;
  if (uNearCount > 0.0) {
    mine = selfShape(local);
    float nearest = 1e9;
    float sumScale = 1.0;
    float sumBevel = uBevel;
    float sumRefract = uRefract;
    vec3 sumShadow = vec3(uShadow, uShadowSoft, uShadowOffset);
    vec3 sumPlace = vec3(ny, nx, ly);
    vec2 sumDir = uLightDir;
    vec3 sumLine = uBorder * lineAlpha;
    float sumAlpha = lineAlpha;
    float sumWidth = uBorderWidth * lineAlpha;
    vec3 sumMirror = mirrorShape;
    float apartAll = 0.0;
    float glowJoined = 0.0;
    float lightJoined = 0.0;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      float d = nearBox(i, local);
      nearD[i] = d;
      nearest = min(nearest, d);
      // How far this point has gone over to the neighbour: 0 to 1 across the bridge's softness.
      float t = clamp(0.5 + (mine - d) / max(uNearShape[i].z, 1e-3), 0.0, 1.0);
      nearT[i] = t;
      float r = t / max(1.0 - t, 1e-4);
      nearTotal += r;
      vec4 n = uNear[i];
      sumScale += r * uNearShade[i].w;
      sumBevel += r * uNearShape[i].w;
      sumRefract += r * uNearLook[i].x;
      sumShadow += r * uNearShade[i].xyz;
      sumPlace += r * vec3((local.y - n.y) / n.w, (local.x - n.x) / n.z, local.y - n.y);
      sumDir += r * vec2(cos(uNearLook[i].w), sin(uNearLook[i].w));
      float a = uNearLine[i].w;
      sumLine += r * a * uNearLine[i].rgb;
      sumAlpha += r * a;
      sumWidth += r * a * uNearLook[i].z;
      sumMirror += r * uNearMirror[i].xyz;
      // The light of a press on either glass: shared like the rest while they are apart, and all of
      // it everywhere once they are joined, so it runs on through the whole body.
      // ...fading as it goes deeper into this glass from the line between them, as a reflection would.
      float join = uNearPair[i].y * exp(-max(d - mine, 0.0) / max(uHalf.y * uNearFade, 0.5));
      float apart = r * (1.0 - join);
      apartAll += apart;
      vec2 gd = (local - uNearGlow[i].xy) / max(uNearGlow[i].z, 1.0);
      float glow = uNearGlow[i].w * exp(-dot(gd, gd));
      float light = uNearLight[i].w * max(1.0 - length(local - uNearLight[i].xy) / max(uNearLight[i].z, 1e-3), 0.0);
      glowNear += apart * glow;
      lightNear += apart * light;
      glowJoined += join * glow;
      lightJoined += join * light;
    }
    side = mine - nearest;
    share = clamp(0.5 - side / (4.0 * uDevicePx), 0.0, 1.0);
    // Lengths built into the look (in design units) follow the shared design unit.
    scale = sumScale / nearTotal;
    bevel = sumBevel / nearTotal;
    refract = sumRefract / nearTotal;
    blurShift = uBlurShift + log2(max(scale, 1e-3));
    shadowAmount = sumShadow.x / nearTotal;
    shadowSoft = sumShadow.y / nearTotal;
    shadowOffset = sumShadow.z / nearTotal;
    ny = sumPlace.x / nearTotal;
    nx = sumPlace.y / nearTotal;
    ly = sumPlace.z / nearTotal;
    if (dot(sumDir, sumDir) > 1e-6) lightDir = normalize(sumDir);
    lineAlpha = sumAlpha / nearTotal;
    if (sumAlpha > 1e-4) {
      lineColor = sumLine / sumAlpha;
      lineWidth = sumWidth / sumAlpha;
    }
    mirrorShape = sumMirror / nearTotal;
    glowNear = glowNear / nearTotal + glowJoined;
    lightNear = lightNear / nearTotal + lightJoined;
    ownLight = 1.0 - apartAll / nearTotal;
  }

  // Drop shadow: tight + ambient, kept near the glass, faded before the canvas edge.
  float vFade = smoothstep(-0.1, 0.9, ny) * 0.92 + 0.08;
  // (uShadowFlush: the shadow is whole from the edge on, with no lighter band between it and the glass.)
  float outside = mix(smoothstep(-4.0 * scale, 14.0 * scale, dist), 1.0, uShadowFlush);
  float near = 1.0 - smoothstep(-6.0 * scale, shadowSoft, caster(local - vec2(0.0, shadowOffset)));
  float far = 1.0 - smoothstep(-10.0 * scale, shadowSoft * 1.5, caster(local - vec2(0.0, shadowOffset * 1.6)));
  float border = min(min(px.x, px.y), min(uSize.x - px.x, uSize.y - px.y));
  float sh = clamp((near + far) * shadowAmount * vFade * outside, 0.0, 0.85) * smoothstep(0.0, 14.0, border);
  vec4 outsideCol = vec4(0.0, 0.0, 0.0, 1.0 - dim(1.0 - sh));

  // Glow (see below): its strength here. It stays inside the glass unless a halo is asked for
  // (uGlowHalo: 1 = around the body, 2 = around the blob; and how much).
  float glowAt = 0.0;
  if (uGlow.w > 0.0) {
    vec2 gd = (local - uGlow.xy) / max(uGlow.z, 1.0);
    glowAt = uGlow.w * exp(-dot(gd, gd));
    if (uGlowHalo.x > 0.5) {
      // Past that edge it brightens the page the same way: the page's own colour at its
      // brightest, laid over just thick enough to lift the surface colour to L^(1 / (1 + halo)).
      float edgeDist = uGlowHalo.x > 1.5 ? roundRect(local - uBlob.xy, uBlob.zw, uBlobShape.x) : bodyRect(local - vec2(uBodyX, 0.0), uCorners);
      float halo = glowAt * uGlowHalo.y * exp(-max(edgeDist, 0.0) / 28.0) * smoothstep(0.0, 14.0, border);
      float pageL = max(dot(uSurface, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
      float pageMax = max(max(uSurface.r, uSurface.g), uSurface.b);
      float cover = clamp((pow(pageL, 1.0 / (1.0 + halo)) / pageL - 1.0) * pageMax / max(1.0 - pageMax, 1e-3), 0.0, 1.0);
      outsideCol = vec4(uSurface / max(pageMax, 1e-3) * cover, cover + outsideCol.a * (1.0 - cover));
    }
  }

  // Outside the glass the shadow (and the halo) is the whole pixel: about half of every canvas
  // stops here, before the bevel, the bend and the light are worked out.
  float aa = max(fwidth(dist), 1e-4);
  float mask = 1.0 - smoothstep(-aa, aa, dist);
  // Past the line, the neighbour's own canvas draws the body: here only this glass's share of the
  // shadow the two cast together. Along the line the two canvases cross-fade over a few px: the
  // one beneath draws its glass a little past the line, and the one above fades in over it, so
  // what little the two pictures differ by (each blurs its own picture of the page) does not show
  // as a line. cover: how much of the glass this canvas draws here.
  float cover = 1.0;
  if (uNearCount > 0.0) {
    outsideCol *= share;
    float fade = 4.0 * uCssPx;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      float s = mine - nearD[i];
      if (uNearPair[i].x > 0.5) cover *= step(s, fade + 2.0 * uDevicePx);
      else cover *= smoothstep(fade, -fade, s);
    }
    if (cover <= 0.0 && !pre) {
      outColor = outsideCol * (1.0 - mask);
      return;
    }
  }
  if (mask <= 0.0 && !pre) {
    outColor = outsideCol;
    return;
  }

  // The lighting belongs to the body. A melted blob takes none of it (no reflection, inner
  // shading, rim light or caustic): its face stays flat, and the light fades out where it begins.
  float lit = 1.0;
  if (uBlobShape.y > 0.0) lit = 1.0 - smoothstep(-2.0, 8.0, bodyRect(local - vec2(uBodyX, 0.0), uCorners));
  // A blob with a glass of its own: its tint, frost and bend take over where the light leaves.
  float own = (1.0 - lit) * uBlobLine.z;
  float frostCover = mix(uFrost, uBlobMat.x, own);
  float frostBlur = mix(uFrostBlur, uBlobMat.y, own);
  float bendCurve = mix(uBendCurve, uBlobMat.z, own);
  float edgeBand = mix(uEdgeBand, uBlobMat.w, own);

  // Surface normal from the bevel height field.
  float e = 1.25 * scale;
  float h = height(local, bevel);
  vec2 grad = vec2(height(local + vec2(e, 0.0), bevel) - h, height(local + vec2(0.0, e), bevel) - h) / e;
  vec3 normal = normalize(vec3(-grad * 42.0 * scale, 1.0));
  float depth = clamp(1.0 - h, 0.0, 1.0);
  float edge = 1.0 - smoothstep(0.0, bevel * edgeBand, -dist);
  vec2 dir = normalize(vec2(shape(local + vec2(e, 0.0)) - dist, shape(local + vec2(0.0, e)) - dist) + 1e-6);

  vec3 glass;
  if (uTextured > 0.5 && uBezel.x > 0.0) {
    // Bezel bend (Glisse's optics, MIT). uBezel: the bevel's width, the pull at the very edge
    // (design units), the zoom, and how far apart the colours are read along the pull.
    // The way in from the rim turns smoothly round each corner: that of a shape whose corners
    // are at least as round as the bevel is wide (the field; see uFieldRadius).
    float fd = field(local);
    vec2 way = normalize(vec2(field(local + vec2(e, 0.0)) - fd, field(local + vec2(0.0, e)) - fd) + 1e-6);
    float x = clamp(-dist / uBezel.x, 0.0, 1.0);
    float pull = uBezel.y * (1.0 - sqrt((2.0 - x) * x));
    vec2 middle = uCenter + vec2(uBodyX, 0.0);
    vec2 base = middle + (local - vec2(uBodyX, 0.0)) / uBezel.z - way * pull;
    vec2 spread = way * pull * uBezel.w;
    // (Read apart by under a fifth of a device px, the colours are one reading.)
    bool split = dot(spread, spread) * uUnit * uUnit >= 0.04;
    if (frostBlur > 0.0 && dist < frostReach) {
      // Frosted: each colour gathers its own patch, where the weight of its readings lies.
      // (Deep in large glass it is read from the frost's own picture, as on every other bend.)
      float deep = frostDeep(dist);
      vec3 frost = deep > 0.0 ? frostPicture() : vec3(0.0);
      if (deep < 1.0) {
        vec3 here = split
          ? vec3(frosted(base + spread * 0.7778, frostBlur).r, frosted(base, frostBlur).g, frosted(base - spread * 0.7778, frostBlur).b)
          : frosted(base, frostBlur);
        frost = mix(here, frost, deep);
      }
      if (pre) {
        outColor = vec4(frost, 1.0);
        return;
      }
      glass = frost;
    } else if (split) {
      // Seven readings along the bend: red weighted to the far end, blue to the near, green
      // between, each as soft as the readings are apart, so the colours run into each other.
      float wide = max(log2(max(length(spread) * uUnit / 3.0, 1.0)), 0.0);
      vec3 a = backdrop(toUv(base + spread), wide);
      vec3 b = backdrop(toUv(base + spread * 0.6667), wide);
      vec3 c = backdrop(toUv(base + spread * 0.3333), wide);
      vec3 d = backdrop(toUv(base), wide);
      vec3 f = backdrop(toUv(base - spread * 0.3333), wide);
      vec3 g = backdrop(toUv(base - spread * 0.6667), wide);
      vec3 k = backdrop(toUv(base - spread), wide);
      glass = vec3(
        (a.r + b.r * 0.6667 + c.r * 0.3333) * 0.5,
        (b.g * 0.3333 + c.g * 0.6667 + d.g + f.g * 0.6667 + g.g * 0.3333) / 3.0,
        (f.b * 0.3333 + g.b * 0.6667 + k.b) * 0.5);
    } else {
      glass = backdrop(toUv(base), 0.0);
    }
    if (uSaturation != 1.0) glass = max(mix(vec3(dot(glass, vec3(0.2126, 0.7152, 0.0722))), glass, uSaturation), 0.0);
  } else if (uTextured > 0.5 && (uRadial.x > 0.0 || uRadial.y > 0.0)) {
    // Radial bend, then frost: the old SVG card's rim.
    float ratio = radialRatio(dist);
    float sharpLod = max(uBlurShift, 0.0);
    if (uFrostBlur > 0.0 && dist < frostReach) {
      float deep = frostDeep(dist);
      vec3 frost = deep > 0.0 ? frostPicture() : vec3(0.0);
      if (deep < 1.0) frost = mix(frostedRadial(local, dist, uFrostBlur * mix(1.0, uFrostEdge, pow(ratio, 1.3))), frost, deep);
      if (pre) {
        outColor = vec4(frost, 1.0);
        return;
      }
      glass = uFrostMix < 1.0 ? mix(bent(uCenter + local, radialBend(local, dist), uDisp * 0.35, sharpLod), frost, uFrostMix) : frost;
    } else {
      glass = bent(uCenter + local, radialBend(local, dist), uDisp * 0.35, sharpLod);
    }
    if (uSaturation != 1.0) glass = max(mix(vec3(dot(glass, vec3(0.2126, 0.7152, 0.0722))), glass, uSaturation), 0.0);
  } else if (uTextured > 0.5) {
    // Refraction: magnify the middle, bend inwards at the rim, split colours slightly.
    // A lens with square corners (uBand > 0) bends deeper than its corner radius. The
    // bend then follows a shape whose corners are at least that round: on the real
    // shape its direction would break along the diagonals. Mask and light keep the real shape.
    float bendEdge = edge;
    vec2 bendDir = dir;
    if (uBand > 0.0) {
      float fd = field(local);
      bendDir = normalize(vec2(field(local + vec2(e, 0.0)) - fd, field(local + vec2(0.0, e)) - fd) + 1e-6);
      bendEdge = 1.0 - smoothstep(0.0, uBand, -fd);
    }
    vec2 magnified = local / (uMag * h + 1.0);
    vec2 bend = -bendDir * refract * pow(bendEdge, bendCurve);
    float split = uDisp * 0.35 * (1.0 - own);
    float lod = max(mix(uBlurCenter, uBlurEdge, pow(bendEdge, 1.3)) + blurShift, 0.0);
    vec2 at = uCenter + magnified;
    if (frostBlur > 0.0 && dist < frostReach) {
      // Frosted (inside the glass only: outside, nothing of it shows). The frost hides the
      // colour split, so one bent point is enough; uFrostMix lets the sharp bend show through.
      float deep = frostDeep(dist);
      vec3 frost = deep > 0.0 ? frostPicture() : vec3(0.0);
      if (deep < 1.0) frost = mix(frosted(at + bend, frostBlur * mix(1.0, uFrostEdge, pow(bendEdge, 1.3))), frost, deep);
      if (pre) {
        outColor = vec4(frost, 1.0);
        return;
      }
      glass = uFrostMix < 1.0 ? mix(bent(at, bend, split, lod), frost, uFrostMix) : frost;
    } else {
      glass = bent(at, bend, split, lod);
    }
    // Vibrancy: what shows through, more (or less) saturated; a blob's own glass has its own.
    float vivid = mix(uSaturation, uBlobLook.w, own);
    if (vivid != 1.0) glass = max(mix(vec3(dot(glass, vec3(0.2126, 0.7152, 0.0722))), glass, vivid), 0.0);
  } else {
    // Tinted glass: its own colour in the middle, thinning towards the rim.
    glass = mix(uSurface, uColor, 1.0 - edge * uEdgeClear);
  }

  // (The frost's own pass ends here: where there is no frost, its picture is empty.)
  if (pre) {
    outColor = vec4(0.0);
    return;
  }

  // Top reflection.
  float top = ((1.0 - smoothstep(-0.05, 0.75, ny)) * (1.0 - nx * 0.12) * uTopRefl * 0.6 + uTopBase) * lit;
  vec3 topDim = dim(1.0 - vec3(1.0, 1.0, 0.72) * top);
  glass *= topDim;
  vec3 seenThrough = glass;

  // Frosted resting state: a still lens is the flat highlight colour.
  glass = mix(glass, mix(uColor, uBlobLook.rgb, own), frostCover * step(0.5, uTextured));
  // Melted into a neighbour (COHESION), the glass turns into that one's tint or colour across the
  // bridge. Clear glass beside tinted turns all the way by the line, for the tinted side cannot
  // draw what lies behind: that one keeps its own look, and the clear side meets it there.
  float mirrorShare = 1.0;
  if (uNearCount > 0.0) {
    vec3 sumLook = glass;
    float sumW = 1.0;
    float sumMirrors = 1.0;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      bool clearNear = uNearLook[i].y > 0.5;
      float t = clearNear == (uTextured > 0.5) ? nearT[i] : (clearNear ? 0.0 : min(1.0, 2.0 * nearT[i]));
      float w = t / max(1.0 - t, 1e-4);
      vec3 look = clearNear ? mix(seenThrough, uNearTint[i].rgb, uNearTint[i].a) : mix(uSurface, uNearTint[i].rgb, 1.0 - edge * uEdgeClear) * topDim;
      sumLook += w * look;
      sumW += w;
      sumMirrors += w * uNearMirror[i].w;
    }
    glass = sumLook / sumW;
    // What it mirrors is shared the same way: towards tinted glass, which mirrors nothing, it fades
    // out. Each canvas mirrors its own picture of the surroundings, so the mirror fades out across
    // the bridge too, to nothing on the line: the middle of one body mirrors nothing anyway.
    mirrorShare = sumMirrors / sumW;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uNearCount) break;
      mirrorShare *= 1.0 - 4.0 * nearT[i] * (1.0 - nearT[i]);
    }
  }

  // Inner shading: just inside the rim, a wide band on the left, a deep ring.
  float up = clamp(-dir.y, 0.0, 1.0);
  float right = clamp(dir.x, 0.0, 1.0);
  float left = clamp(-dir.x, 0.0, 1.0);
  float down = clamp(dir.y, 0.0, 1.0);
  float inner = uInner * lit;
  float innerBand = smoothstep(bevel * -0.19, bevel * -0.024, dist);
  glass *= dim(1.0 - innerBand * (up + left * 0.6 + right * 0.3 + down * 0.15) * inner * 2.2);
  float deepBand = smoothstep(bevel * -0.73, bevel * -0.13, dist);
  glass *= dim(1.0 - deepBand * left * inner * 2.0);
  float hx = (dist + bevel * 0.45) / (bevel * 0.26);
  float ring = exp(-hx * hx);
  glass *= dim(1.0 - ring * (right * 0.9 + up * 0.5 + left * 0.4 + down * 0.3) * inner * 1.5);

  // Rim light + fresnel; leans a little towards the cursor when there is one.
  float fresnel = pow(clamp(1.0 - normal.z, 0.0, 1.0), 6.0);
  float rimW = max(uDevicePx * 1.1, scale) * uRimWidth;
  float rimLine = 1.0 - smoothstep(0.0, rimW * 1.6, abs(dist + rimW * 1.8));
  float fall = exp(-(ly / (30.0 * scale)) * (ly / (30.0 * scale)));
  float studio = right * right * fall * 0.9 + down * down * 0.2 + left * left * 0.55;
  float lightCos = dot(dir, lightDir);
  float facing = clamp(lightCos, 0.0, 1.0);
  float away = clamp(-lightCos, 0.0, 1.0);
  float aimed = facing * facing * 0.9 + away * away * 0.55;
  float lean = uLightMix * 0.4;
  float rimDir = mix(studio, aimed, lean);
  float front = mix(right, facing, lean);
  float back = mix(left, away, lean);
  // What this point of the glass mirrors. The bevel is a curved mirror: its very edge looks far
  // out, the way the rim faces there, and the look shortens with depth, down to nothing at the
  // band's inner end (uMirror.z). So a neighbour's picture is squeezed into the rim, deepest
  // where it is nearest and thinner as the rim turns away from it: a crescent on a round glass,
  // on a pill a band that tapers round the ends. Each point gathers a soft patch of the
  // surroundings (uSoft wide) at three places along its look, so the picture has no hard edge.
  // What the glass lies on is gathered the same way on the rim's inner side, as far in as the
  // look goes out (no further than the glass's shorter half): the mirror shows what differs from
  // that, so a picture the glass lies on is not taken for a neighbour. It counts once it differs
  // from the page's surface by more than a neighbour's colour can reach in through those soft
  // patches (uUnder: from where, and where in full): on a plain page it is the surface itself.
  float into = clamp(-dist / mirrorShape.x, 0.0, 1.0);
  float look = mirrorShape.y * (1.0 - into);
  vec2 rimAt = uCenter + local - dir * dist;
  vec2 across = vec2(-dir.y, dir.x) * mirrorShape.z * 0.7;
  bool mirrors = uMirror.x + uMirror.y > 0.0 && into < 1.0;
  float inside = min(uHalf.x, uHalf.y);
  vec3 seen = vec3(0.0);
  vec3 under = mirrors ? vec3(0.0) : uSurface;
  for (int i = 0; i < 3; i++) {
    float ahead = look * (0.4 + 0.3 * float(i));
    vec2 at = rimAt + dir * ahead;
    seen += (around(at, mirrorShape.z) * 0.4 + around(at + across, mirrorShape.z) * 0.3 + around(at - across, mirrorShape.z) * 0.3) * uSeen[i];
    if (mirrors) {
      vec2 below = rimAt - dir * min(ahead, inside);
      under += (around(below, mirrorShape.z) * 0.4 + around(below + across, mirrorShape.z) * 0.3 + around(below - across, mirrorShape.z) * 0.3) * uSeen[i];
    }
  }
  vec3 lies = abs(under - uSurface);
  under = mix(uSurface, under, smoothstep(uUnder.x, uUnder.y, max(max(lies.r, lies.g), lies.b)));
  // The light is white where it lands; the far side and the bottom are lit by what bounces back
  // from the surroundings, and take their colour (white from anything dark or grey).
  float seenMax = max(max(seen.r, seen.g), seen.b);
  vec3 bounce = mix(vec3(1.0), seen / max(seenMax, 1e-3), smoothstep(0.08, 0.5, seenMax) * uBounce.y);
  vec3 rimCol = mix(vec3(1.0), bounce, down * 0.6);
  rimCol = mix(rimCol, bounce * uBounce.x, back * 0.85);
  glass += rimCol * (rimLine * rimDir * uRim + fresnel * front * uFresnel * step(0.001, uRim)) * lit;

  // Reflection: the rim mirrors what differs from what the glass lies on (the page's surface, or
  // the picture under it). A neighbour of another colour shows on the rim that faces it; a darker
  // one dims it a little. What lies under the glass itself shows through it and is mirrored
  // nowhere: the tint covers the glass to its edge.
  // (uMirror: on the line, in the band inside it, that band's depth, the dimming. uSeen.w: the gain.)
  // much: how far what is seen differs from what is under; hue: that difference at full strength.
  vec3 differs = (seen - under) * uSeen.w;
  float much = max(max(abs(differs.r), abs(differs.g)), abs(differs.b));
  vec3 hue = differs / max(much, 1e-4);
  much = min(much, 1.0);
  // On the rim it is the rim light's own line, no thicker; the band begins inside that line.
  float band = pow(1.0 - into, uFall) * uMirror.y * smoothstep(0.0, rimW * 1.8, -dist);
  float mirror = min(lit * max(rimLine * uMirror.x, band), 1.0) * much * mirrorShare;
  // What it lacks of the colour under the glass is taken out of the glass; then the glass is
  // lifted towards the neighbour's colour: dark glass mirrors it on any page.
  glass *= 1.0 - max(-hue, 0.0) * mirror * uMirror.w;
  glass += max(clamp(under + hue, 0.0, 1.0) - glass, 0.0) * mirror;

  // Glow: light let in at one point, fading smoothly with distance. It brightens whatever glass
  // is near, evenly from the middle to the rim, a melted blob included (the halo is above),
  // unless the light is kept to the body (uGlowBlob: how much of it the blob takes).
  // Melted, the light of a press on a neighbour runs on into this side of the bridge.
  float glassL = max(dot(glass, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
  float glowHere = glowAt * mix(uGlowBlob, 1.0, lit);
  if (uNearCount > 0.0) glowHere = glowHere * ownLight + glowNear;
  glass *= pow(glassL, 1.0 / (1.0 + glowHere)) / glassL;

  // Pointer light (LIGHT): white laid over the glass, strongest where the press landed and falling
  // off evenly to nothing at its radius. (uLight: its centre, its radius, how white.)
  float white = uLight.w > 0.0 ? uLight.w * max(1.0 - length(local - uLight.xy) / max(uLight.z, 1e-3), 0.0) : 0.0;
  if (uNearCount > 0.0) white = white * ownLight + lightNear;
  if (white > 0.0) glass = mix(glass, vec3(1.0), min(white, 1.0));

  // Caustic: warm light gathering inside the bottom edge.
  glass += vec3(1.0, 0.92, 0.86) * smoothstep(0.72, 0.98, depth) * down * uCaustic * lit;

  // Bordered body (outline buttons): a flat line just inside the edge.
  glass = mix(glass, lineColor, smoothstep(-lineWidth - aa, -lineWidth + aa, dist) * lineAlpha);
  // An outline on the very edge, over that line: what is left of the line shows just inside it.
  if (uOutlineWidth > 0.0) glass = mix(glass, uOutline.rgb, smoothstep(-uOutlineWidth - aa, -uOutlineWidth + aa, dist) * uOutline.a);
  // The light on a bezel's rim (Glisse's, as iOS draws it): a line brightest at the very edge
  // and gone 1.22px in, slightly bowed. A light from the upper left lights the left side and the
  // top, its echo the right side and the bottom; it fades out over the corners between and is a
  // little wider on the two it faces.
  if (uBezelShine > 0.0) {
    float toLight = abs(dir.x + dir.y);
    float along = max(-dist, 0.0) / (1.22 * uCssPx * sqrt(max(1.0, toLight)));
    if (along < 1.0) glass = mix(glass, vec3(1.0), uBezelShine * pow(min(1.0, toLight), 1.5) * (1.0 - pow(along, 1.5)));
  }
  // ...and the line of a blob with its own glass, in its own shade.
  glass = mix(glass, vec3(uBlobLine.w), smoothstep(-uBlobLine.x - aa, -uBlobLine.x + aa, dist) * uBlobLine.y * own);
  vec4 col = mix(outsideCol, vec4(clamp(glass, 0.0, 1.0), 1.0), mask * cover);
  // Front layer (selected labels) sits on the frosted pill and fades as the lens clears.
  vec4 fg = texture(uFront, gl_FragCoord.xy / uSize) * mask * cover * uFrost * step(0.5, uTextured);
  outColor = fg + col * (1.0 - fg.a);
}
`;
function createEngine() {
    const glCanvas = document.createElement('canvas');
    const gl = glCanvas.getContext('webgl2', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false
    });
    if (!gl) return null;
    const compile = (type, src)=>{
        const s = gl.createShader(type);
        if (!s) return null;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return s;
    };
    const vs = compile(gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vs || !fs || !program) return null;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        for (const s of [
            vs,
            fs
        ])if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn('[liquid-glass] shader failed to compile', gl.getShaderInfoLog(s));
        return null;
    }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
        -1,
        -1,
        3,
        -1,
        -1,
        3
    ]), gl.STATIC_DRAW);
    const attr = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(attr);
    gl.vertexAttribPointer(attr, 2, gl.FLOAT, false, 0, 0);
    const layer = ()=>{
        const canvas = document.createElement('canvas');
        return {
            canvas,
            ctx: canvas.getContext('2d')
        };
    };
    const filters = (mipmapped)=>{
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmapped ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    };
    const texture = (mipmapped)=>{
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        filters(mipmapped);
        if (mipmapped) gl.generateMipmap(gl.TEXTURE_2D);
        return tex;
    };
    const strip = layer();
    const upload = (to, from, mipmapped, part)=>{
        const w = from.width;
        const h = from.height;
        if (!to.tex || to.w !== w || to.h !== h) {
            if (to.tex) gl.deleteTexture(to.tex);
            to.tex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, to.tex);
            filters(mipmapped);
            gl.texStorage2D(gl.TEXTURE_2D, mipmapped ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, gl.RGBA8, w, h);
            to.w = w;
            to.h = h;
            part = null;
        } else gl.bindTexture(gl.TEXTURE_2D, to.tex);
        if (part && strip.ctx) {
            const sw = Math.min(w, Math.max(strip.canvas.width, part.w));
            const sh = Math.min(h, Math.max(strip.canvas.height, part.h));
            if (strip.canvas.width !== sw || strip.canvas.height !== sh) {
                strip.canvas.width = sw;
                strip.canvas.height = sh;
            }
            part = {
                x: Math.min(part.x, w - sw),
                y: Math.min(part.y, h - sh),
                w: sw,
                h: sh
            };
            const c = strip.ctx;
            c.globalCompositeOperation = 'copy';
            c.imageSmoothingEnabled = false;
            c.drawImage(from, part.x, part.y, part.w, part.h, 0, 0, part.w, part.h);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, part.x, h - part.y - part.h, gl.RGBA, gl.UNSIGNED_BYTE, strip.canvas);
        } else {
            part = null;
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, from);
        }
        if (mipmapped) gl.generateMipmap(gl.TEXTURE_2D);
        return part ?? null;
    };
    const back = layer();
    const front = layer();
    if (!back.ctx || !front.ctx) return null;
    const LAYER_SIZES = 12;
    const layersOf = new Map();
    let layerUse = 0;
    const sized = (w, h)=>{
        const l = layer();
        l.canvas.width = w;
        l.canvas.height = h;
        return l;
    };
    const layersFor = (w, h, fw, fh)=>{
        const key = `${w}x${h}|${fw}x${fh}`;
        let l = layersOf.get(key);
        if (!l) {
            if (layersOf.size >= LAYER_SIZES) {
                let oldest = '';
                let least = Infinity;
                for (const [k, o] of layersOf)if (o.used < least) [oldest, least] = [
                    k,
                    o.used
                ];
                const gone = layersOf.get(oldest);
                for (const o of gone ? [
                    gone.back,
                    gone.front
                ] : [])if (o) o.canvas.width = o.canvas.height = 0;
                layersOf.delete(oldest);
            }
            layersOf.set(key, l = {
                back: sized(w, h),
                front: null,
                used: 0
            });
        }
        if (fw && !l.front) l.front = sized(fw, fh);
        l.used = ++layerUse;
        return l;
    };
    const BACK_SKIP = {
        most: 2
    };
    const backSkipOf = (m, dpr)=>{
        const r = m.refraction;
        if (!r || m.blob?.material || clamp(r.blurMix ?? 1) < 1) return 0;
        const soft = Math.max(0, r.blur ?? 0) * Math.min(1, Math.max(0.05, m.tune?.frostEdge ?? 1)) * dpr;
        return soft > 0 ? clamp(Math.floor(Math.log2(soft * 0.8) - 0.5), 0, BACK_SKIP.most) : 0;
    };
    const painted = new Map();
    const around = layer();
    if (!around.ctx) return null;
    const pictured = [];
    const mirrored = new Map();
    const AROUND_SCALE = 0.5;
    const AROUND_EVERY = 400;
    const AROUND_WAIT = 2000;
    let busy = false;
    let ranLast = false;
    const blank = {
        back: texture(true),
        front: texture(false)
    };
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, blank.front);
    gl.activeTexture(gl.TEXTURE0);
    const REPAINT_EVERY = 120;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.uniform1i(gl.getUniformLocation(program, 'uBack'), 0);
    gl.uniform1i(gl.getUniformLocation(program, 'uFront'), 1);
    gl.uniform1i(gl.getUniformLocation(program, 'uAround'), 2);
    const FROST_PASS = {
        area: 150_000,
        sigma: 5,
        texel: 2.5,
        most: 3
    };
    gl.uniform1i(gl.getUniformLocation(program, 'uFrostPic'), 3);
    const frostPassAt = gl.getUniformLocation(program, 'uFrostPass');
    let frostPassHeld = 0;
    const frostPic = {
        tex: null,
        fbo: null,
        w: 0,
        h: 0,
        broken: false
    };
    const frostRoom = (w, h)=>{
        if (frostPic.broken) return false;
        if (frostPic.tex && frostPic.w >= w && frostPic.h >= h) return true;
        const tw = Math.max(frostPic.w, w);
        const th = Math.max(frostPic.h, h);
        if (frostPic.tex) gl.deleteTexture(frostPic.tex);
        frostPic.tex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, frostPic.tex);
        filters(false);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, tw, th);
        frostPic.fbo ??= gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, frostPic.fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, frostPic.tex, 0);
        frostPic.broken = gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        frostPic.w = tw;
        frostPic.h = th;
        return !frostPic.broken;
    };
    const locations = new Map();
    const u = (name)=>{
        if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
        return locations.get(name) ?? null;
    };
    const sent = [];
    const names = [];
    const sizes = [];
    const set = (name, a, b, c, d)=>{
        names.push(name);
        sizes.push(b === undefined ? 1 : c === undefined ? 2 : d === undefined ? 3 : 4);
        sent.push(a, b ?? 0, c ?? 0, d ?? 0);
    };
    const held = new Map();
    const send = ()=>{
        for(let i = 0; i < names.length; i++){
            const at = i * 4;
            const a = sent[at];
            const b = sent[at + 1];
            const c = sent[at + 2];
            const d = sent[at + 3];
            let h = held.get(names[i]);
            if (h && h[0] === a && h[1] === b && h[2] === c && h[3] === d) continue;
            if (!h) held.set(names[i], h = [
                a,
                b,
                c,
                d
            ]);
            else [h[0], h[1], h[2], h[3]] = [
                a,
                b,
                c,
                d
            ];
            const to = u(names[i]);
            if (sizes[i] === 1) gl.uniform1f(to, a);
            else if (sizes[i] === 2) gl.uniform2f(to, a, b);
            else if (sizes[i] === 3) gl.uniform3f(to, a, b, c);
            else gl.uniform4f(to, a, b, c, d);
        }
    };
    const shown = new WeakMap();
    const views = new Set();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let dead = false;
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = probeCanvas.height = 1;
    const probe = probeCanvas.getContext('2d', {
        willReadFrequently: true
    });
    const ABSOLUTE = /^(?:#[0-9a-f]{3,8}|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|black|white|transparent)$/i;
    const resolved = new Map();
    const resolveColor = (css)=>{
        if (!probe) return [
            1,
            1,
            1,
            1
        ];
        const fixed = ABSOLUTE.test(css) && !/currentcolor/i.test(css);
        const known = fixed ? resolved.get(css) : undefined;
        if (known) return [
            known[0],
            known[1],
            known[2],
            known[3]
        ];
        const span = document.createElement('span');
        span.style.color = css;
        document.body.appendChild(span);
        const computed = getComputedStyle(span).color;
        span.remove();
        probe.clearRect(0, 0, 1, 1);
        probe.fillStyle = computed;
        probe.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
        if (fixed) {
            if (resolved.size > 400) resolved.clear();
            resolved.set(css, [
                r / 255,
                g / 255,
                b / 255,
                a / 255
            ]);
        }
        return [
            r / 255,
            g / 255,
            b / 255,
            a / 255
        ];
    };
    const pointer = {
        x: 0,
        y: 0,
        active: false,
        moved: false,
        mix: 0
    };
    const beam = {
        x: 0,
        y: 0,
        over: null,
        id: -1
    };
    const lights = new Map();
    let relit = false;
    const hostOf = (v)=>v.canvas.parentElement;
    const onBlob = (s)=>!!s.blob && Math.abs(beam.x - (s.sx - s.bodyX + s.blob.x)) <= s.blob.hx && Math.abs(beam.y - (s.sy + s.blob.y)) <= s.blob.hy;
    const under = (v, s)=>{
        if ((Math.abs(beam.x - s.sx) > s.hx || Math.abs(beam.y - s.sy) > s.hy) && !onBlob(s)) return false;
        if (s.free) return true;
        const host = hostOf(v);
        return !!host && beam.over instanceof Node && host.contains(beam.over) && !host.matches(':disabled, [data-disabled], [aria-disabled="true"]');
    };
    const innermost = (v)=>{
        const host = hostOf(v);
        for (const [other, s] of lights){
            const inner = hostOf(other);
            if (other !== v && !s.free && other.visible && host && inner && inner !== host && host.contains(inner) && under(other, s)) return false;
        }
        return true;
    };
    const stepLight = (v, dt, still)=>{
        const s = lights.get(v);
        if (!s) return false;
        const held = s.press || s.key;
        const target = LIGHT.on && held ? LIGHT.press : 0;
        if (still) {
            const changed = s.glow.x !== target;
            s.glow.x = target;
            s.glow.v = 0;
            return changed;
        }
        return stepSpring(s.glow, target, held ? {
            omega: 2 * Math.PI / Math.max(LIGHT.rise, 0.01),
            zeta: clamp(1 - LIGHT.riseBounce, 0.05, 1)
        } : {
            omega: 2 * Math.PI / Math.max(LIGHT.fade, 0.01),
            zeta: 1
        }, dt);
    };
    const CHOICES = ':is([role=option],[role=menuitem],[data-glass-item],[data-glass-pick])';
    const flashes = new Map();
    const flashTune = (small, brief = false)=>{
        if (brief) return {
            ...flashTune(small),
            ...GLOW_BRIEF
        };
        if (small <= 0) return GLOW;
        if (small >= 1) return GLOW_SMALL;
        const mixed = {
            ...GLOW
        };
        for (const name of Object.keys(mixed))mixed[name] = lerp(GLOW[name], GLOW_SMALL[name], small);
        return mixed;
    };
    const flash = (v, x, y, choice, on, halo = false, brief = false)=>{
        const host = hostOf(v);
        if (!host) return null;
        let f = flashes.get(v);
        if (!f) flashes.set(v, f = {
            glow: {
                x: 0,
                v: 0
            },
            spread: {
                x: 0,
                v: 0
            },
            x: 0,
            y: 0,
            hold: 0,
            level: 0,
            small: 0,
            height: 0,
            by: -1,
            key: false,
            choice: false,
            halo: false,
            brief: false
        });
        const r = host.getBoundingClientRect();
        if (f.glow.x < 0.08) f.spread.x = f.spread.v = 0;
        f.x = x === undefined ? 0 : clamp(x - (r.left + r.width / 2), -r.width / 2, r.width / 2);
        f.y = y === undefined ? 0 : clamp(y - (r.top + r.height / 2), -r.height / 2, r.height / 2);
        f.choice = !!choice;
        f.halo = halo;
        f.brief = brief;
        f.height = (choice ?? on ?? host).offsetHeight;
        f.small = choice ? 0 : 1 - smooth(2, 2.4, (on ?? host).offsetWidth / Math.max(f.height, 1));
        const tune = flashTune(f.small, f.brief);
        f.level = Math.min(Math.max(f.glow.x, 0) + (choice ? tune.select : 1), tune.stack);
        f.hold = tune.hold;
        wake();
        return f;
    };
    const stepFlash = (v, dt, still)=>{
        const f = flashes.get(v);
        if (!f) return false;
        if (still) {
            const changed = f.glow.x !== 0;
            f.glow.x = f.glow.v = f.spread.x = f.spread.v = f.hold = 0;
            return changed;
        }
        const lit = f.by !== -1 || f.key || f.hold > 0;
        const holding = f.hold > 0;
        f.hold = Math.max(0, f.hold - dt);
        const tune = flashTune(f.small, f.brief);
        const a = stepSpring(f.glow, lit ? f.level : 0, {
            omega: lit ? tune.riseSpeed : tune.fadeSpeed,
            zeta: 1
        }, dt);
        const b = stepSpring(f.spread, lit || f.glow.x > 0.004 ? 1 : 0, {
            omega: tune.spreadSpeed,
            zeta: 1
        }, dt);
        return holding || a || b && f.glow.x > 0.004;
    };
    const flashOf = (v)=>{
        const f = flashes.get(v);
        if (!f || f.glow.x <= 0.004) return undefined;
        const tune = flashTune(f.small, f.brief);
        const k = Math.max(0.5, v.grow ?? 1);
        const far = clamp(f.spread.x);
        const reach = f.choice ? tune.selectReach + tune.selectSpread * far : tune.reach + tune.spread * far;
        return {
            x: f.x / k,
            y: f.y / k,
            r: f.height * reach,
            amount: Math.max(0, f.glow.x) * tune.amount,
            blob: 1,
            halo: f.halo ? {
                around: 'body',
                amount: tune.halo
            } : undefined
        };
    };
    const pulls = new Map();
    const pulledOf = (v)=>{
        let p = pulls.get(v);
        if (!p) pulls.set(v, p = {
            x: {
                x: 0,
                v: 0
            },
            y: {
                x: 0,
                v: 0
            },
            by: null,
            driftX: 0,
            driftY: 0,
            own: null,
            moved: '',
            scaled: ''
        });
        return p;
    };
    const restOf = (host, p)=>{
        const r = host.getBoundingClientRect();
        return {
            x: r.left + r.width / 2 - p.x.x,
            y: r.top + r.height / 2 - p.y.x
        };
    };
    const letGo = (v, p)=>{
        p.by = null;
        v.held = false;
    };
    const stepPull = (v, dt, still)=>{
        const p = pulls.get(v);
        if (!p && v.grow === undefined) return false;
        const host = hostOf(v);
        if (!host) return false;
        const s = p ?? pulledOf(v);
        if (s.by && (v.pull !== true || !PULL.on)) letGo(v, s);
        let sx = 1;
        let sy = 1;
        let moving = false;
        if (still) {
            s.x.x = s.x.v = s.y.x = s.y.v = s.driftX = s.driftY = 0;
        } else if (s.by || s.x.x !== 0 || s.y.x !== 0 || s.x.v !== 0 || s.y.v !== 0 || s.driftX !== 0 || s.driftY !== 0) {
            const w = Math.max(host.offsetWidth, 1);
            const h = Math.max(host.offsetHeight, 1);
            const size = Math.max(w, h);
            const small = size <= PULL.smallUntil;
            let tx = 0;
            let ty = 0;
            const by = s.by;
            if (by) {
                const at = restOf(host, s);
                const dx = small ? by.nowX - by.x - (at.x - by.cx) : by.nowX - clamp(by.nowX, at.x - w / 2, at.x + w / 2);
                const dy = small ? by.nowY - by.y - (at.y - by.cy) : by.nowY - clamp(by.nowY, at.y - h / 2, at.y + h / 2);
                const limit = small ? PULL.smallReach + PULL.smallReachPerPx * size : Math.min(PULL.reachMax, PULL.reach + PULL.reachPerPx * size);
                tx = rubberBand(dx, limit, PULL.resistance);
                ty = rubberBand(dy, limit, PULL.resistance);
                if (dt > 0) {
                    s.driftX += ((at.x - by.lastX) / dt - s.driftX) * Math.min(1, dt * PULL.driftIn);
                    s.driftY += ((at.y - by.lastY) / dt - s.driftY) * Math.min(1, dt * PULL.driftIn);
                }
                by.lastX = at.x;
                by.lastY = at.y;
            } else {
                s.driftX = Math.abs(s.driftX) < 1 ? 0 : s.driftX * Math.exp(-dt * PULL.driftOut);
                s.driftY = Math.abs(s.driftY) < 1 ? 0 : s.driftY * Math.exp(-dt * PULL.driftOut);
            }
            const spring = by ? {
                omega: 2 * Math.PI / (PULL.follow + PULL.followPerPx * by.size),
                zeta: 1
            } : {
                omega: 2 * Math.PI / PULL.release,
                zeta: 1 - PULL.releaseBounce
            };
            const mx = stepSpring(s.x, tx, spring, dt);
            const my = stepSpring(s.y, ty, spring, dt);
            const most = small ? PULL.smallStretchMax : PULL.stretchMax;
            const along = (pull, length, drift)=>Math.min(most, PULL.stretch * Math.abs(pull.x) / length + PULL.stretchPerSpeed * Math.abs(pull.v) + PULL.stretchPerDrift * Math.abs(drift));
            const kx = along(s.x, w, s.driftX);
            const ky = along(s.y, h, s.driftY);
            sx = (1 + kx) / Math.sqrt(1 + ky);
            sy = (1 + ky) / Math.sqrt(1 + kx);
            moving = !!by || mx || my || s.driftX !== 0 || s.driftY !== 0;
        }
        const on = Math.abs(s.x.x) > 0.01 || Math.abs(s.y.x) > 0.01;
        const px = `${s.x.x.toFixed(3)}px`;
        const py = `${s.y.x.toFixed(3)}px`;
        const moved = !on ? '' : s.own ? `calc(${s.own[0]} + ${px}) calc(${s.own[1] ?? '0px'} + ${py})` : `${px} ${py}`;
        const grow = v.grow ?? 1;
        const even = Math.abs(sx - 1) < 1e-4 && Math.abs(sy - 1) < 1e-4;
        const scaled = even ? grow === 1 ? '' : grow.toFixed(4) : `${(grow * sx).toFixed(5)} ${(grow * sy).toFixed(5)}`;
        if (moved !== s.moved || scaled !== s.scaled) moving = true;
        if (moved !== s.moved) host.style.translate = s.moved = moved;
        if (scaled !== s.scaled) host.style.scale = s.scaled = scaled;
        const at = v.pulled ?? (v.pulled = {
            x: 0,
            y: 0,
            sx: 1,
            sy: 1
        });
        at.x = on ? s.x.x : 0;
        at.y = on ? s.y.x : 0;
        at.sx = even ? 1 : sx;
        at.sy = even ? 1 : sy;
        return moving;
    };
    const aimOf = (m)=>{
        const dx = pointer.x - m.screenX;
        const dy = pointer.y - m.screenY;
        const d = Math.hypot(dx, dy);
        const mix = m.cursorLight ? pointer.mix : 0;
        const aim = mix > 0 && d > 0.5 ? Math.round(Math.atan2(dy, dx) * (360 / Math.PI)) * Math.PI / 360 : -Math.PI / 2;
        return {
            aim,
            mix
        };
    };
    const shineOf = (lit, m)=>{
        const shine = LIGHT.on && m.pointerLight !== false ? clamp(lit.glow.x) : 0;
        if (shine <= 0) return null;
        const pageL = 0.2126 * m.surface[0] + 0.7152 * m.surface[1] + 0.0722 * m.surface[2];
        const side = lit.onBlob && lit.blob ? Math.max(lit.blob.hx, lit.blob.hy) : Math.max(m.hx, m.hy);
        const span = clamp(LIGHT.size * 2 * side, LIGHT.sizeMin, Math.max(LIGHT.sizeMin, LIGHT.sizeMax));
        return [
            lit.x,
            lit.y,
            span,
            shine * clamp(lerp(LIGHT.strengthDark, LIGHT.strength, smooth(0.25, 0.6, pageL)))
        ];
    };
    const NEAR = 4;
    const NEAR_NAMES = Array.from({
        length: NEAR
    }, (_, i)=>[
            'uNear',
            'uNearShape',
            'uNearTint',
            'uNearLine',
            'uNearLook',
            'uNearShade',
            'uNearMirror',
            'uNearGlow',
            'uNearLight'
        ].map((name)=>`${name}[${i}]`));
    const NEAR_PAIR = Array.from({
        length: NEAR
    }, (_, i)=>`uNearPair[${i}]`);
    const NEAR_VALUES = NEAR_NAMES[0].length * 4 + 2;
    const mirrorOf = (m)=>m.refraction ? m.strength * Math.max(0, m.tune?.mirror ?? 1) * clamp((1 - m.refraction.frost) / 0.4) : 0;
    const mirrorShapeOf = (m)=>{
        const reached = m.reflection ? clamp(m.reflection.height * MIRROR.reach, MIRROR.reachMin, Math.max(MIRROR.reachMin, MIRROR.reachMax)) : 0;
        const deep = Math.max(0.01, MIRROR.depth) * Math.max(1, Math.min(m.hx, m.hy, reached || Infinity));
        return {
            deep,
            reach: mirrorOf(m) > 0 && m.reflection ? reached : 0,
            soft: Math.max(0, MIRROR.soft) * reached
        };
    };
    const nears = new Map();
    let shownButtons = new Set();
    let meltsChanged = false;
    const measure = (v, m)=>{
        const host = hostOf(v);
        if (!host || !m || m.width < 2 || m.height < 2) return null;
        const g = m.scale && m.scale > 0 ? m.scale : 1;
        const radius = Math.max(0, Math.min(m.radius, m.hx - 0.5, m.hy - 0.5));
        const band = m.refraction ? (m.band ?? 0) * m.unit : 0;
        return {
            v,
            m,
            host,
            g,
            sx: m.screenX,
            sy: m.screenY,
            x: m.screenX + m.bodyX * g,
            y: m.screenY,
            hx: Math.max(m.hx, 0.5 * m.unit) * g,
            hy: Math.max(m.hy, 0.5 * m.unit) * g,
            r: radius * g,
            fr: Math.min(Math.max(radius, band), Math.max(0, Math.min(m.hx, m.hy) - 0.5)) * g,
            rest: DESIGN_HEIGHT * m.unit * g,
            du: m.unit * g
        };
    };
    const nearValues = (a, b, k, join, out)=>{
        const to = 1 / a.du;
        const m = b.m;
        const r = m.refraction;
        const width = m.border ? Math.max(0, m.borderWidth ?? 1) : 0;
        const line = m.border ?? m.color;
        out.push((b.x - a.sx) * to, (b.y - a.sy) * to, b.hx * to, b.hy * to);
        out.push(b.r * to, b.fr * to, Math.max(k * to, 1e-3), Math.max(m.bevel, 2) * b.du * to);
        out.push(m.color[0], m.color[1], m.color[2], r ? clamp(r.frost) : 0);
        out.push(line[0], line[1], line[2], width > 0 ? clamp(m.borderAlpha ?? 1) : 0);
        out.push((r?.refract ?? 0) * b.du * to, r ? 1 : 0, width * b.g * to, aimOf(m).aim);
        out.push(m.shadow * m.strength, m.shadowSoftness * b.du * to, m.shadowOffset * b.du * to, b.du * to);
        const shapeB = mirrorShapeOf(m);
        const mine = mirrorOf(a.m);
        out.push(shapeB.deep * b.g * to, shapeB.reach * b.g * to, shapeB.soft * b.g * to, mine > 0 ? mirrorOf(m) / mine : 0);
        const glow = m.glow ?? flashOf(b.v);
        if (glow) out.push((b.sx + glow.x * b.g - a.sx) * to, (b.sy + glow.y * b.g - a.sy) * to, glow.r * b.g * to, Math.max(0, glow.amount));
        else out.push(0, 0, 1, 0);
        const lit = lights.get(b.v);
        const light = lit ? shineOf(lit, m) : null;
        if (light) out.push((b.sx + light[0] * b.g - a.sx) * to, (b.sy + light[1] * b.g - a.sy) * to, light[2] * b.g * to, light[3]);
        else out.push(0, 0, 1, 0);
        out.push(a.host.compareDocumentPosition(b.host) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : 0, join);
    };
    const cohere = (lensOf)=>{
        const pool = [];
        const showing = new Set();
        for (const v of views){
            if (v.button !== true || !v.visible) continue;
            showing.add(v);
            let m = lensOf.get(v);
            if (m === undefined) lensOf.set(v, m = v.lens(false));
            const at = measure(v, m);
            if (at) pool.push(at);
        }
        shownButtons = showing;
        const changed = new Set();
        const regrouped = new Set();
        const melted = new Set();
        for (const a of pool){
            const found = [];
            for (const b of pool){
                if (b === a || a.host.contains(b.host) || b.host.contains(a.host)) continue;
                const soft = cohesionSoftness(Math.min(a.rest, b.rest));
                if (soft <= 0) continue;
                const gap = Math.max(Math.abs(b.x - a.x) - a.hx - b.hx, Math.abs(b.y - a.y) - a.hy - b.hy);
                const k = soft * (1 - smooth(0.5, 1, gap / soft));
                if (k > 0.05) found.push({
                    b,
                    gap,
                    k,
                    join: (1 - smooth(soft / 4, soft / 2, gap)) * clamp(COHESION.light)
                });
            }
            found.sort((p, q)=>p.gap - q.gap);
            const values = [];
            const hosts = [];
            for (const { b, k, join } of found.slice(0, NEAR)){
                nearValues(a, b, k, join, values);
                hosts.push(b.host);
            }
            const was = nears.get(a.v);
            if ((was?.length ?? 0) !== values.length || values.some((x, i)=>x !== was[i])) changed.add(a.v);
            if (values.length) {
                nears.set(a.v, values);
                melted.add(a.v);
            } else nears.delete(a.v);
            const before = a.v.near ?? [];
            if (before.length !== hosts.length || hosts.some((h)=>!before.includes(h))) {
                a.v.near = hosts.length ? hosts : undefined;
                regrouped.add(a.v);
            }
        }
        for (const v of [
            ...nears.keys()
        ]){
            if (melted.has(v)) continue;
            nears.delete(v);
            changed.add(v);
        }
        return {
            changed,
            regrouped
        };
    };
    const PART = {
        grain: 32,
        most: 0.85
    };
    const partOf = (v, m, dpr, devW, devH, skip)=>{
        const r = m.refraction;
        if (!r?.part || skip || (r.blur ?? 0) > 0 || (r.radial ?? 0) > 0 || r.bezel && r.bezel.depth > 0 || r.magnify <= -1) return null;
        if (m.blob || m.droplet && m.droplet.r > 0 || m.droplets?.length) return null;
        if (v.button === true && COHESION.on && nears.get(v)?.length) return null;
        const unit = m.unit;
        const s = r.magnify >= 0 ? 1 : 1 / (1 + r.magnify);
        const hx = Math.max(m.hx, unit / 2) + 2;
        const hy = Math.max(m.hy, unit / 2) + 2;
        const push = Math.abs(r.refract) * (1 + 0.35 * Math.abs(r.dispersion)) * unit;
        const lod = Math.max(r.blurCenter, r.blurEdge) + Math.log2(Math.max(unit * dpr / 2.27, 1e-3));
        const reach = 2 ** (Math.ceil(Math.max(lod, 0)) + 2) + 4;
        const span = (lo, hi, size)=>{
            const from = Math.max(0, Math.floor(clamp(lo * dpr, 0, size) - reach));
            const to = Math.min(size, Math.ceil(clamp(hi * dpr, 0, size) + reach));
            const length = Math.min(size, Math.ceil((to - from) / PART.grain) * PART.grain);
            return [
                Math.max(0, Math.min(from, size - length)),
                length
            ];
        };
        const [x, w] = span(m.cx + Math.min(0, s * (m.bodyX - hx)) - push, m.cx + Math.max(0, s * (m.bodyX + hx)) + push, devW);
        const [y, h] = span(m.cy - s * hy - push, m.cy + s * hy + push, devH);
        return w * h < PART.most * devW * devH ? {
            x,
            y,
            w,
            h
        } : null;
    };
    const holds = (held, part)=>!held || !!part && held.x <= part.x && held.y <= part.y && held.x + held.w >= part.x + part.w && held.y + held.h >= part.y + part.h;
    const SHOWN = {
        pad: 3,
        most: 0.85
    };
    const shownOf = (m, dpr, devW, devH, melted, halo)=>{
        if (melted || halo || m.blob || m.droplet && m.droplet.r > 0 || m.droplets?.length) return null;
        const unit = m.unit;
        const hx = Math.max(m.hx / unit, 0.5);
        const hy = Math.max(m.hy / unit, 0.5);
        let side = hx;
        let up = hy;
        let down = hy;
        if (m.shadow * m.strength > 0) {
            const soft = m.shadowSoftness;
            const off = m.shadowOffset;
            if (!(soft > 0) || !Number.isFinite(off)) return null;
            side = hx + 1.5 * soft;
            up = hy + Math.max(0, soft - off, 1.5 * soft - 1.6 * off);
            down = hy + Math.max(0, soft + off, 1.5 * soft + 1.6 * off);
        }
        const k = unit * dpr;
        const cx = (m.cx + m.bodyX) / unit;
        const cy = m.cy / unit;
        const x0 = Math.max(0, Math.floor((cx - side) * k) - SHOWN.pad);
        const x1 = Math.min(devW, Math.ceil((cx + side) * k) + SHOWN.pad);
        const y0 = Math.max(0, Math.floor((cy - up) * k) - SHOWN.pad);
        const y1 = Math.min(devH, Math.ceil((cy + down) * k) + SHOWN.pad);
        if (!(x1 > x0 && y1 > y0)) return null;
        return (x1 - x0) * (y1 - y0) < SHOWN.most * devW * devH ? {
            x: x0,
            y: y0,
            w: x1 - x0,
            h: y1 - y0
        } : null;
    };
    const draw = (v, refresh, repaint, read)=>{
        const m = read !== undefined ? read : v.lens(refresh);
        let on = shown.get(v);
        if (!on) shown.set(v, on = {
            sent: [],
            box: ''
        });
        if (!m || m.width < 2 || m.height < 2) {
            v.ctx.clearRect(0, 0, v.canvas.width, v.canvas.height);
            on.sent.length = 0;
            return;
        }
        const box = `${m.left}|${m.top}|${m.width}|${m.height}`;
        if (box !== on.box) {
            on.box = box;
            const st = v.canvas.style;
            st.left = `${m.left}px`;
            st.top = `${m.top}px`;
            st.width = `${m.width}px`;
            st.height = `${m.height}px`;
        }
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const devW = Math.max(2, Math.round(m.width * dpr));
        const devH = Math.max(2, Math.round(m.height * dpr));
        if (v.canvas.width !== devW || v.canvas.height !== devH) {
            v.canvas.width = devW;
            v.canvas.height = devH;
            on.sent.length = 0;
        }
        const unit = m.unit;
        const r = m.refraction;
        let fresh = true;
        let p;
        let layers;
        const fronted = !!r && r.paint.length > 1;
        const skip = backSkipOf(m, dpr);
        const part = r?.part ? partOf(v, m, dpr, devW, devH, skip) : null;
        if (r) {
            p = painted.get(v);
            if (!p) painted.set(v, p = {
                back: {
                    tex: null,
                    w: 0,
                    h: 0
                },
                front: {
                    tex: null,
                    w: 0,
                    h: 0
                },
                w: 0,
                h: 0,
                skip: 0,
                at: 0,
                held: null
            });
            const now = performance.now();
            const sized = p.w === devW && p.h === devH && p.skip === skip;
            const held = holds(p.held, part);
            fresh = !repaint && sized && held && now - p.at < REPAINT_EVERY;
            if (!fresh) {
                const bw = skip ? Math.max(2, Math.ceil(devW / 2 ** skip)) : devW;
                const bh = skip ? Math.max(2, Math.ceil(devH / 2 ** skip)) : devH;
                const l = layersFor(bw, bh, fronted ? devW : 0, fronted ? devH : 0);
                l.back.ctx.setTransform(1, 0, 0, 1, 0, 0);
                l.back.ctx.clearRect(0, 0, bw, bh);
                if (skip) l.back.ctx.setTransform(bw / m.width, 0, 0, bh / m.height, 0, 0);
                else l.back.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                if (fronted && l.front) {
                    l.front.ctx.setTransform(1, 0, 0, 1, 0, 0);
                    l.front.ctx.clearRect(0, 0, devW, devH);
                    l.front.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                }
                fresh = r.paint(l.back.ctx, (l.front ?? front).ctx) === false && sized && held;
                if (!fresh) {
                    layers = l;
                    p.w = devW;
                    p.h = devH;
                    p.skip = skip;
                    p.at = now;
                }
            }
        }
        sent.length = names.length = sizes.length = 0;
        const clear = r ? clamp((1 - r.frost) / 0.4) : 0;
        const mirror = m.strength * Math.max(0, m.tune?.mirror ?? 1) * clear;
        const f = mirror > 1e-3 ? m.reflection : undefined;
        if (refresh && m.reflection && !f) {
            const idle = mirrored.get(v);
            if (idle) idle.due = true;
        }
        let picture;
        if (f) {
            let a = mirrored.get(v);
            if (!a) mirrored.set(v, a = {
                pic: {
                    tex: null,
                    w: 0,
                    h: 0
                },
                w: 0,
                h: 0,
                at: 0,
                left: 0,
                top: 0,
                reach: 0,
                due: true,
                timer: 0,
                busy: false
            });
            const taken = a;
            const reach = clamp(f.height * MIRROR.reach, MIRROR.reachMin, Math.max(MIRROR.reachMin, MIRROR.reachMax));
            const aw = Math.max(2, Math.ceil((m.width + 2 * reach) * AROUND_SCALE));
            const ah = Math.max(2, Math.ceil((m.height + 2 * reach) * AROUND_SCALE));
            const now = performance.now();
            if (refresh || f.live && repaint || a.w !== aw || a.h !== ah || a.reach !== reach) a.due = true;
            if (a.due && a.w && busy && !f.live && now - a.at < AROUND_WAIT) {
                a.busy = true;
            } else if (a.due && a.w && now - a.at < AROUND_EVERY) {
                if (!a.timer) a.timer = window.setTimeout(()=>{
                    taken.timer = 0;
                    if (mirrored.get(v) !== taken) return;
                    v.repaint = true;
                    wake();
                }, AROUND_EVERY - (now - a.at));
            } else if (a.due) {
                a.due = false;
                if (around.canvas.width !== aw || around.canvas.height !== ah) {
                    around.canvas.width = aw;
                    around.canvas.height = ah;
                }
                const c = around.ctx;
                c.setTransform(1, 0, 0, 1, 0, 0);
                c.clearRect(0, 0, aw, ah);
                c.setTransform(AROUND_SCALE, 0, 0, AROUND_SCALE, reach * AROUND_SCALE, reach * AROUND_SCALE);
                f.paint(c, reach);
                picture = a;
                a.w = aw;
                a.h = ah;
                a.at = now;
                a.left = m.left;
                a.top = m.top;
                a.reach = reach;
                pictured.push(a);
                fresh = false;
            }
            set('uAroundBox', (a.left - m.left - a.reach) / unit, (a.top - m.top - a.reach) / unit, a.w / AROUND_SCALE / unit, a.h / AROUND_SCALE / unit);
            set('uAroundScale', AROUND_SCALE * unit);
            set('uReach', reach / unit);
        } else {
            set('uAroundBox', 0, 0, 1, 1);
            set('uAroundScale', 1);
            set('uReach', 0);
        }
        set('uTextured', r ? 1 : 0);
        set('uRefract', r?.refract ?? 0);
        set('uMag', r?.magnify ?? 0);
        set('uDisp', r?.dispersion ?? 0);
        set('uBlurCenter', r?.blurCenter ?? 0);
        set('uBlurEdge', r?.blurEdge ?? 0);
        set('uBlurShift', Math.log2(Math.max(unit * dpr / 2.27, 1e-3)));
        set('uFrost', r?.frost ?? 0);
        set('uBackSkip', skip);
        set('uFrostBlur', Math.max(0, r?.blur ?? 0) / unit);
        set('uFrostMix', clamp(r?.blurMix ?? 1));
        const radial = Math.max(0, r?.radial ?? 0);
        set('uRadial', radial * window.innerWidth / unit, radial * window.innerHeight / unit);
        const bezel = r?.bezel && r.bezel.depth > 0 ? r.bezel : undefined;
        set('uBezel', bezel ? bezel.depth / unit : 0, bezel ? bezel.bend / unit : 0, bezel ? clamp(bezel.zoom ?? 1, 0.25, 8) : 1, bezel ? Math.max(0, bezel.split ?? 0) : 0);
        set('uBezelShine', bezel ? clamp(bezel.shine ?? 0) : 0);
        set('uCssPx', 1 / unit);
        set('uSize', devW, devH);
        set('uUnit', unit * dpr);
        set('uDevicePx', 1 / (unit * dpr));
        set('uCenter', m.cx / unit, m.cy / unit);
        set('uHalf', Math.max(m.hx / unit, 0.5), Math.max(m.hy / unit, 0.5));
        const radius = Math.max(0, Math.min(m.radius, m.hx - 0.5, m.hy - 0.5) / unit);
        set('uRadius', radius);
        const band = r ? bezel ? bezel.depth / unit : m.band ?? 0 : 0;
        set('uBand', band);
        const field = (corner)=>Math.min(Math.max(corner, band), Math.max(0, (Math.min(m.hx, m.hy) - 0.5) / unit));
        set('uFieldRadius', field(radius));
        const [tl, tr, br, bl] = m.corners ? m.corners.map((corner)=>Math.max(0, Math.min(corner, m.hx - 0.5, m.hy - 0.5) / unit)) : [
            radius,
            radius,
            radius,
            radius
        ];
        set('uCorners', tl, tr, br, bl);
        set('uFieldCorners', field(tl), field(tr), field(br), field(bl));
        set('uBodyX', m.bodyX / unit);
        set('uDrop', (m.droplet?.x ?? 0) / unit, (m.droplet?.r ?? 0) / unit, (m.droplet?.k ?? 0) / unit);
        const drops = m.droplets;
        const dropCount = drops ? Math.min(DROP_NAMES.length, drops.length) : 0;
        set('uDropCount', dropCount);
        for(let i = 0; i < dropCount; i++)set(DROP_NAMES[i], drops[i].x / unit, drops[i].y / unit, drops[i].r / unit, drops[i].k / unit);
        const blob = m.blob;
        set('uBlob', (blob?.x ?? 0) / unit, (blob?.y ?? 0) / unit, (blob?.hx ?? 0) / unit, (blob?.hy ?? 0) / unit);
        set('uBlobShape', (blob?.r ?? 0) / unit, (blob?.k ?? 0) / unit);
        set('uBlobNeck', (blob?.neck?.x ?? 0) / unit, (blob?.neck?.w ?? 0) / unit);
        set('uBlobFade', blob?.fade?.amount ?? 0, blob?.fade?.reach ?? 0.5);
        const mat = blob?.material;
        set('uBlobMat', clamp(mat?.frost ?? 0), Math.max(0, mat?.blur ?? 0) / unit, Math.max(0.05, mat?.bendCurve ?? 1.6), 0.35 * Math.max(0.05, mat?.bendDepth ?? 1));
        set('uBlobLine', Math.max(0, mat?.borderWidth ?? 0) / unit, clamp(mat?.borderAlpha ?? 0), mat ? 1 : 0, clamp(mat?.borderShade ?? 1));
        const look = mat?.color ?? m.color;
        set('uBlobLook', look[0], look[1], look[2], Math.max(0, mat?.saturation ?? m.tune?.saturation ?? 1));
        set('uBevel', Math.max(m.bevel, 2));
        const k = m.tune ?? {};
        set('uRim', 0.55 * m.strength * (k.rim ?? 1));
        set('uCaustic', 0.08 * m.strength * (k.caustic ?? 1));
        set('uInner', 0.1 * m.strength * (k.inner ?? 1));
        set('uTopRefl', 0.3 * m.strength * (k.reflection ?? 1));
        set('uTopBase', 0.02 * m.strength * (k.reflection ?? 1));
        set('uRimWidth', Math.max(0.05, k.rimWidth ?? 1));
        set('uFresnel', 0.02 * (k.fresnel ?? 1));
        const reached = m.reflection ? clamp(m.reflection.height * MIRROR.reach, MIRROR.reachMin, Math.max(MIRROR.reachMin, MIRROR.reachMax)) : 0;
        const deep = Math.max(0.01, MIRROR.depth) * Math.max(1, Math.min(m.hx, m.hy, reached || Infinity)) / unit;
        set('uMirror', clamp(MIRROR.line) * mirror, MIRROR.band * mirror, deep, clamp(MIRROR.dim));
        set('uSoft', Math.max(0, MIRROR.soft) * reached / unit);
        const shares = Math.max(MIRROR.near + MIRROR.mid + MIRROR.far, 1e-3);
        set('uSeen', MIRROR.near / shares, MIRROR.mid / shares, MIRROR.far / shares, Math.max(0, MIRROR.gain));
        set('uBounce', Math.max(0, MIRROR.bounce), clamp(MIRROR.tint) * clear);
        set('uFall', Math.max(0.05, MIRROR.fall));
        set('uUnder', Math.max(0, MIRROR.under), Math.max(MIRROR.under + 1e-3, MIRROR.underFull));
        set('uBendCurve', Math.max(0.05, k.bendCurve ?? 1.6));
        set('uEdgeBand', 0.35 * Math.max(0.05, k.bendDepth ?? 1));
        set('uSaturation', Math.max(0, k.saturation ?? 1));
        set('uFrostEdge', Math.max(0.05, k.frostEdge ?? 1));
        set('uShadow', m.shadow * m.strength);
        set('uShadowSoft', m.shadowSoftness);
        set('uShadowOffset', m.shadowOffset);
        set('uShadowFlush', m.shadowFlush ? 1 : 0);
        set('uSurface', ...m.surface);
        set('uColor', ...m.color);
        set('uEdgeClear', m.edgeClear);
        set('uBorder', ...m.border ?? m.color);
        const outlined = m.outline && m.outline.alpha > 0 ? Math.max(0, m.outline.width) : 0;
        set('uBorderWidth', m.border ? (Math.max(0, m.borderWidth ?? 1) + outlined) / unit : 0);
        set('uOutline', ...m.outline?.color ?? m.color, outlined ? clamp(m.outline.alpha) : 0);
        set('uOutlineWidth', outlined / unit);
        set('uBorderAlpha', clamp(m.borderAlpha ?? 1));
        const { aim, mix: lightMix } = aimOf(m);
        set('uLightDir', Math.cos(aim), Math.sin(aim));
        set('uLightMix', lightMix);
        const glow = m.glow ?? flashOf(v);
        set('uGlow', (glow?.x ?? 0) / unit, (glow?.y ?? 0) / unit, (glow?.r ?? 0) / unit, Math.max(0, glow?.amount ?? 0));
        set('uGlowHalo', glow?.halo ? glow.halo.around === 'blob' && blob ? 2 : 1 : 0, clamp(glow?.halo?.amount ?? 0));
        set('uGlowBlob', clamp(glow?.blob ?? 1));
        let lit = lights.get(v);
        const shared = m.lightOf && m.lightOf !== v ? lights.get(m.lightOf) : undefined;
        if (shared) {
            lit = {
                ...shared,
                x: shared.x + shared.sx - shared.bodyX - m.screenX,
                y: shared.y + shared.sy - m.screenY
            };
        } else if (LIGHT.on && m.pointerLight !== false) {
            if (!lit) {
                const host = hostOf(v);
                lit = {
                    glow: {
                        x: 0,
                        v: 0
                    },
                    x: 0,
                    y: 0,
                    press: false,
                    key: false,
                    free: !!host && getComputedStyle(host).pointerEvents === 'none',
                    sx: 0,
                    sy: 0,
                    hx: 0,
                    hy: 0,
                    bodyX: 0,
                    blob: null,
                    onBlob: false
                };
                lights.set(v, lit);
            }
            lit.sx = m.screenX + m.bodyX;
            lit.sy = m.screenY;
            lit.hx = m.hx;
            lit.hy = m.hy;
            lit.bodyX = m.bodyX;
            lit.blob = blob ? {
                x: blob.x,
                y: blob.y,
                hx: blob.hx,
                hy: blob.hy
            } : null;
            const press = lit.press || beam.id !== -1 && under(v, lit) && innermost(v);
            if (press !== lit.press) {
                relit = true;
                if (press) {
                    lit.x = beam.x - m.screenX;
                    lit.y = beam.y - m.screenY;
                    lit.onBlob = onBlob(lit) && (Math.abs(beam.x - lit.sx) > lit.hx || Math.abs(beam.y - lit.sy) > lit.hy);
                }
            }
            lit.press = press;
        }
        const light = lit ? shineOf(lit, m) : null;
        if (light) set('uLight', light[0] / unit, light[1] / unit, light[2] / unit, light[3]);
        else set('uLight', 0, 0, 1, 0);
        const near = v.button === true && COHESION.on ? nears.get(v) : undefined;
        const count = near ? Math.min(NEAR, near.length / NEAR_VALUES) : 0;
        set('uNearCount', count);
        if (count) set('uNearFade', Math.max(0.01, COHESION.lightFade));
        for(let i = 0; i < count; i++){
            const names = NEAR_NAMES[i];
            for(let j = 0; j < names.length; j++){
                const at = i * NEAR_VALUES + j * 4;
                set(names[j], near[at], near[at + 1], near[at + 2], near[at + 3]);
            }
            set(NEAR_PAIR[i], near[i * NEAR_VALUES + NEAR_VALUES - 2], near[i * NEAR_VALUES + NEAR_VALUES - 1]);
        }
        if (fresh && on.sent.length === sent.length && sent.every((value, i)=>value === on.sent[i])) return;
        on.sent = sent.slice();
        if (glCanvas.width < devW || glCanvas.height < devH) {
            glCanvas.width = Math.max(glCanvas.width, devW);
            glCanvas.height = Math.max(glCanvas.height, devH);
        }
        gl.viewport(0, 0, devW, devH);
        gl.activeTexture(gl.TEXTURE0);
        if (p && layers) p.held = upload(p.back, layers.back.canvas, true, part);
        else gl.bindTexture(gl.TEXTURE_2D, p?.back.tex ?? blank.back);
        gl.activeTexture(gl.TEXTURE1);
        if (p && layers?.front && fronted) upload(p.front, layers.front.canvas, false);
        else gl.bindTexture(gl.TEXTURE_2D, fronted && p?.front.tex || blank.front);
        gl.activeTexture(gl.TEXTURE2);
        if (picture) upload(picture.pic, around.canvas, true);
        else gl.bindTexture(gl.TEXTURE_2D, f && mirrored.get(v)?.pic.tex || blank.back);
        send();
        const sigma = r && !blob?.material ? Math.max(0, r.blur ?? 0) * Math.min(1, Math.max(0.05, k.frostEdge ?? 1)) * dpr : 0;
        const texel = sigma >= FROST_PASS.sigma && 4 * m.hx * m.hy * dpr * dpr >= FROST_PASS.area ? Math.min(FROST_PASS.most, Math.floor(sigma / FROST_PASS.texel)) : 0;
        const fw = texel >= 2 ? Math.ceil(devW / texel) + 1 : 0;
        const fh = texel >= 2 ? Math.ceil(devH / texel) + 1 : 0;
        if (texel >= 2 && frostRoom(fw, fh)) {
            const sx = 1 / (texel * frostPic.w);
            const sy = 1 / (texel * frostPic.h);
            gl.activeTexture(gl.TEXTURE3);
            gl.bindTexture(gl.TEXTURE_2D, blank.front);
            gl.bindFramebuffer(gl.FRAMEBUFFER, frostPic.fbo);
            gl.invalidateFramebuffer(gl.FRAMEBUFFER, [
                gl.COLOR_ATTACHMENT0
            ]);
            gl.viewport(0, 0, fw, fh);
            gl.uniform4f(frostPassAt, 1, texel, sx, sy);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.viewport(0, 0, devW, devH);
            gl.bindTexture(gl.TEXTURE_2D, frostPic.tex);
            gl.uniform4f(frostPassAt, 2, texel, sx, sy);
            frostPassHeld = 2;
        } else if (frostPassHeld) {
            gl.uniform4f(frostPassAt, 0, 1, 0, 0);
            frostPassHeld = 0;
        }
        const only = shownOf(m, dpr, devW, devH, count, !!glow?.halo);
        if (only) {
            gl.enable(gl.SCISSOR_TEST);
            gl.scissor(only.x, devH - only.y - only.h, only.w, only.h);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        v.ctx.clearRect(0, 0, devW, devH);
        if (only) {
            gl.disable(gl.SCISSOR_TEST);
            v.ctx.drawImage(glCanvas, only.x, glCanvas.height - devH + only.y, only.w, only.h, only.x, only.y, only.w, only.h);
        } else v.ctx.drawImage(glCanvas, 0, glCanvas.height - devH, devW, devH, 0, 0, devW, devH);
        v.drawn?.();
    };
    const drivers = new Set();
    const stepDrivers = (dt)=>{
        let moving = false;
        for (const step of [
            ...drivers
        ]){
            if (step(dt)) moving = true;
            else drivers.delete(step);
        }
        return moving;
    };
    let coasting = false;
    let coastedAt = 0;
    const coast = (now)=>{
        const dt = coastedAt ? Math.min((now - coastedAt) / 1000, 1 / 30) : 1 / 60;
        coastedAt = now;
        coasting = stepDrivers(dt);
        if (coasting) requestAnimationFrame(coast);
        else coastedAt = 0;
    };
    const startCoast = ()=>{
        if (coasting || !drivers.size) return;
        coasting = true;
        requestAnimationFrame(coast);
    };
    let raf = 0;
    let last = 0;
    const frame = (now)=>{
        raf = 0;
        if (dead) return;
        const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
        last = now;
        const still = reduced.matches;
        const target = pointer.active && !still ? 1 : 0;
        const before = pointer.mix;
        pointer.mix += (target - pointer.mix) * Math.min(1, dt * 6);
        if (Math.abs(pointer.mix - target) < 0.002) pointer.mix = target;
        const relight = pointer.moved || pointer.mix !== before;
        pointer.moved = false;
        let running = pointer.mix !== target;
        busy = ranLast || running;
        if (stepDrivers(dt)) running = busy = true;
        const melting = COHESION.on;
        if (!melting && nears.size) {
            for (const v of nears.keys()){
                v.near = undefined;
                v.dirty = true;
            }
            nears.clear();
        }
        const due = [];
        let regroup = meltsChanged;
        meltsChanged = false;
        for (const v of views){
            const stepped = v.step(dt, still);
            const pulled = stepPull(v, dt, still);
            const moving = stepped || pulled;
            const lit = stepLight(v, dt, still);
            const flashing = stepFlash(v, dt, still);
            const glowing = lit || flashing;
            if (moving || glowing) running = busy = true;
            const melts = melting && v.button === true;
            if (melts && v.visible !== shownButtons.has(v)) regroup = true;
            if (!v.visible) continue;
            const again = v.repaint === true;
            if (moving || glowing || v.dirty || again || relight) {
                const refresh = v.dirty;
                v.dirty = false;
                v.repaint = false;
                if (melts) due.push({
                    v,
                    refresh,
                    repaint: moving || refresh || again
                });
                else draw(v, refresh, moving || refresh || again);
            }
        }
        if (melting && (due.length || regroup)) {
            const lensOf = new Map();
            for (const d of due)lensOf.set(d.v, d.v.lens(d.refresh));
            const { changed, regrouped } = cohere(lensOf);
            for (const d of due)draw(d.v, d.refresh, d.repaint || regrouped.has(d.v), lensOf.get(d.v));
            for (const v of changed)if (v.visible && !due.some((d)=>d.v === v)) draw(v, false, regrouped.has(v), lensOf.get(v));
        }
        if (relit) running = true;
        relit = false;
        if (running) for (const a of pictured)a.busy = true;
        pictured.length = 0;
        ranLast = running;
        if (running) wake();
        else {
            if (!raf) last = 0;
            let again = false;
            for (const [v, a] of mirrored){
                if (!a.busy) continue;
                a.busy = false;
                a.due = true;
                a.at = 0;
                v.repaint = true;
                again = true;
            }
            if (again) wake();
        }
    };
    const wake = ()=>{
        if (!raf && !dead) raf = requestAnimationFrame(frame);
    };
    const invalidateAll = ()=>{
        for (const v of views)v.dirty = true;
        wake();
    };
    window.addEventListener('pointermove', (e)=>{
        if (e.pointerType !== 'mouse') return;
        pointer.x = e.clientX;
        pointer.y = e.clientY;
        pointer.active = true;
        pointer.moved = true;
        wake();
    }, {
        passive: true
    });
    document.documentElement.addEventListener('pointerleave', ()=>{
        pointer.active = false;
        pointer.moved = true;
        wake();
    });
    window.addEventListener('pointerdown', (e)=>{
        if (!PULL.on || e.button !== 0 || reduced.matches || !(e.target instanceof Node) || HANDED_ON.has(e)) return;
        let held = null;
        let heldHost = null;
        for (const v of views){
            const host = hostOf(v);
            if (v.pull !== true || !host || !host.contains(e.target) || host.matches(':disabled, [data-disabled], [aria-disabled="true"]')) continue;
            if (pulls.get(v)?.by) return;
            if (!heldHost || heldHost.contains(host)) {
                held = v;
                heldHost = host;
            }
        }
        if (!held || !heldHost) return;
        const p = pulledOf(held);
        if (!p.moved) {
            const own = getComputedStyle(heldHost).translate;
            p.own = !own || own === 'none' ? null : own.split(' ');
        }
        const at = restOf(heldHost, p);
        p.by = {
            id: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            nowX: e.clientX,
            nowY: e.clientY,
            cx: at.x,
            cy: at.y,
            lastX: at.x,
            lastY: at.y,
            size: Math.max(heldHost.offsetWidth, heldHost.offsetHeight)
        };
        p.driftX = p.driftY = 0;
        held.held = true;
        wake();
    }, {
        passive: true,
        capture: true
    });
    window.addEventListener('pointermove', (e)=>{
        for (const p of pulls.values()){
            if (p.by?.id !== e.pointerId) continue;
            p.by.nowX = e.clientX;
            p.by.nowY = e.clientY;
            wake();
        }
    }, {
        passive: true,
        capture: true
    });
    const unhold = (e)=>{
        for (const [v, p] of pulls){
            if (p.by?.id !== e.pointerId) continue;
            letGo(v, p);
            wake();
        }
    };
    window.addEventListener('pointerup', unhold, {
        passive: true,
        capture: true
    });
    window.addEventListener('pointercancel', unhold, {
        passive: true,
        capture: true
    });
    const lightMoved = ()=>{
        pointer.moved = true;
        wake();
    };
    window.addEventListener('pointermove', (e)=>{
        if (!LIGHT.on || e.pointerId !== beam.id) return;
        beam.x = e.clientX;
        beam.y = e.clientY;
        beam.over = e.target;
        lightMoved();
    }, {
        passive: true,
        capture: true
    });
    window.addEventListener('pointerdown', (e)=>{
        if (!LIGHT.on || e.button !== 0 || HANDED_ON.has(e)) return;
        beam.x = e.clientX;
        beam.y = e.clientY;
        beam.over = e.target;
        beam.id = e.pointerId;
        lightMoved();
    }, {
        passive: true,
        capture: true
    });
    const lift = (e)=>{
        if (e.pointerId !== beam.id) return;
        beam.id = -1;
        for (const s of lights.values())s.press = false;
        lightMoved();
    };
    window.addEventListener('pointerup', lift, {
        passive: true,
        capture: true
    });
    window.addEventListener('pointercancel', lift, {
        passive: true,
        capture: true
    });
    window.addEventListener('pointerdown', (e)=>{
        if (e.button !== 0 || HANDED_ON.has(e) || !(e.target instanceof Node)) return;
        const choice = e.target instanceof Element ? e.target.closest(CHOICES) : null;
        const chosen = choice && !choice.matches('[data-disabled], [aria-disabled="true"]') ? choice : null;
        let hit = null;
        let hitHost = null;
        for (const v of views){
            const host = hostOf(v);
            if (!host || host.matches(':disabled, [data-disabled], [aria-disabled="true"]')) continue;
            if (v.button === true ? !(v.pressArea ?? host).contains(e.target) : !chosen || v.choices === false || !v.visible || !host.contains(chosen)) continue;
            if (!hitHost || hitHost.contains(host)) {
                hit = v;
                hitHost = host;
            }
        }
        const f = hit && flash(hit, e.clientX, e.clientY, hit.button === true ? undefined : chosen ?? undefined);
        if (f) f.by = e.pointerId;
    }, {
        passive: true,
        capture: true
    });
    const unflash = (e)=>{
        for (const f of flashes.values()){
            if (f.by !== e.pointerId) continue;
            f.by = -1;
            wake();
        }
    };
    window.addEventListener('pointerup', unflash, {
        passive: true,
        capture: true
    });
    window.addEventListener('pointercancel', unflash, {
        passive: true,
        capture: true
    });
    const flashKey = (e)=>{
        if (e.key !== ' ' && e.key !== 'Enter') return;
        const down = e.type === 'keydown';
        if (down && e.repeat) return;
        if (!down) {
            for (const f of flashes.values())f.key = false;
            return wake();
        }
        const focused = document.activeElement;
        if (!focused) return;
        const choice = focused.closest(CHOICES);
        const chosen = choice && !choice.matches('[data-disabled], [aria-disabled="true"]') ? choice : null;
        let surface = null;
        let surfaceHost = null;
        for (const v of views){
            const host = hostOf(v);
            if (!host || host.matches(':disabled, [data-disabled], [aria-disabled="true"]')) continue;
            if (v.button === true) {
                if (!focused.contains(v.canvas)) continue;
                const f = flash(v);
                if (f) f.key = true;
            } else if (chosen && v.choices !== false && v.visible && host.contains(chosen) && (!surfaceHost || surfaceHost.contains(host))) {
                surface = v;
                surfaceHost = host;
            }
        }
        if (surface && chosen) {
            const r = chosen.getBoundingClientRect();
            const f = flash(surface, r.left + r.width / 2, r.top + r.height / 2, chosen);
            if (f) f.key = true;
        }
        wake();
    };
    window.addEventListener('keydown', flashKey, true);
    window.addEventListener('keyup', flashKey, true);
    window.addEventListener('focusout', ()=>{
        for (const f of flashes.values())f.key = false;
        wake();
    }, true);
    const key = (e)=>{
        if (e.key !== ' ' && e.key !== 'Enter') return;
        const down = e.type === 'keydown';
        if (down && (!LIGHT.on || e.repeat)) return;
        const focused = document.activeElement;
        for (const [v, s] of lights){
            const held = down && !s.free && !!focused && focused.contains(v.canvas);
            if (held && !s.key && !s.press) {
                s.x = s.bodyX;
                s.y = 0;
            }
            s.key = held;
        }
        wake();
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('keyup', key, true);
    window.addEventListener('focusout', ()=>{
        for (const s of lights.values())s.key = false;
        wake();
    }, true);
    new MutationObserver(invalidateAll).observe(document.documentElement, {
        attributes: true,
        attributeFilter: [
            'class',
            'data-theme',
            'style'
        ]
    });
    new MutationObserver(invalidateAll).observe(document.body, {
        attributes: true,
        attributeFilter: [
            'data-theme'
        ],
        subtree: true
    });
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', invalidateAll);
    window.addEventListener('resize', invalidateAll, {
        passive: true
    });
    glCanvas.addEventListener('webglcontextlost', ()=>{
        dead = true;
        for (const v of views){
            v.lost();
            v.ctx.clearRect(0, 0, v.canvas.width, v.canvas.height);
        }
        for (const [v, p] of pulls){
            const host = hostOf(v);
            v.held = false;
            if (host && p.moved) host.style.translate = '';
            if (host && p.scaled) host.style.scale = '';
        }
        pulls.clear();
        startCoast();
        engine = undefined;
    });
    return {
        add: (v)=>{
            views.add(v);
            meltsChanged = true;
            wake();
        },
        remove: (v)=>{
            views.delete(v);
            lights.delete(v);
            flashes.delete(v);
            if (v.button === true) {
                meltsChanged = true;
                wake();
            }
            nears.delete(v);
            shownButtons.delete(v);
            v.near = undefined;
            const pulled = pulls.get(v);
            if (pulled) {
                pulls.delete(v);
                v.held = false;
                const host = hostOf(v);
                if (host && pulled.moved) host.style.translate = '';
                if (host && pulled.scaled) host.style.scale = '';
            }
            const a = mirrored.get(v);
            if (a) {
                mirrored.delete(v);
                clearTimeout(a.timer);
                gl.deleteTexture(a.pic.tex);
            }
            const p = painted.get(v);
            if (!p) return;
            painted.delete(v);
            gl.deleteTexture(p.back.tex);
            gl.deleteTexture(p.front.tex);
        },
        wake,
        light: (v, how)=>{
            if (v.button === true || how?.press) flash(v, undefined, undefined, undefined, how?.on, how?.press === true && v.button !== true, how?.brief);
            else flash(v, undefined, undefined, how?.on ?? hostOf(v) ?? undefined, undefined, false, how?.brief);
        },
        lit: (v)=>(flashes.get(v)?.glow.x ?? 0) > 0.004 || (lights.get(v)?.glow.x ?? 0) > 0.004,
        drive: (step)=>{
            drivers.add(step);
            if (dead) startCoast();
            else wake();
            return ()=>void drivers.delete(step);
        },
        resolveColor
    };
}
let engine;
function getGlassEngine() {
    if (typeof window === 'undefined') return null;
    if (engine === undefined) engine = createEngine();
    return engine;
}

    return {
      BUD: typeof BUD !== 'undefined' ? BUD : null,
      DESIGN_HEIGHT: typeof DESIGN_HEIGHT !== 'undefined' ? DESIGN_HEIGHT : 120,
      HANDED_ON: typeof HANDED_ON !== 'undefined' ? HANDED_ON : null,
      LIGHT: typeof LIGHT !== 'undefined' ? LIGHT : null,
      PULL: typeof PULL !== 'undefined' ? PULL : null,
      SPRINGS: typeof SPRINGS !== 'undefined' ? SPRINGS : null,
      TEMPO_CSS: typeof TEMPO_CSS !== 'undefined' ? TEMPO_CSS : '',
      clamp: typeof clamp !== 'undefined' ? clamp : null,
      cohesionSoftness: typeof cohesionSoftness !== 'undefined' ? cohesionSoftness : null,
      getGlassEngine: typeof getGlassEngine !== 'undefined' ? getGlassEngine : null,
      lerp: typeof lerp !== 'undefined' ? lerp : null,
      mixRgb: typeof mixRgb !== 'undefined' ? mixRgb : null,
      rgbCss: typeof rgbCss !== 'undefined' ? rgbCss : null,
      smooth: typeof smooth !== 'undefined' ? smooth : null,
      stepSpring: typeof stepSpring !== 'undefined' ? stepSpring : null,
      surfaceColorOf: typeof surfaceColorOf !== 'undefined' ? surfaceColorOf : null,
      onGlassTempo: typeof onGlassTempo !== 'undefined' ? onGlassTempo : null,
      tempoOf: typeof tempoOf !== 'undefined' ? tempoOf : null
    };
  })();
  const __gather = (function() {
    const { drawDom } = __dom;
    const { clamp, getGlassEngine, surfaceColorOf } = __eng;


const GATHER = {
    span: 420,
    reach: 1.15,
    in: 360,
    release: 220,
    run: 1100,
    ramp: 140,
    ringIn: 120,
    peek: 0.08,
    tight: 28,
    pull: 0.16,
    falloff: 0.45,
    haze: 16,
    crest: 22,
    trough: 8,
    wake: 14,
    split: 2
};
const RETAKE = 120;
const VERTEX = `#version 300 es
in vec2 aPos;
out vec2 vUV;
void main() {
  vUV = aPos * 0.5 + 0.5;
  vUV.y = 1.0 - vUV.y;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 outColor;
uniform sampler2D uPage;
uniform vec2  uRes;     // the field, CSS px
uniform float uDpr;
uniform vec2  uO;       // the point, CSS px from the field's top left
uniform float uSpan;    // the length the lean is measured by, CSS px
uniform float uReach;   // where the field ends, CSS px from the point
uniform float uScale;   // 0..1, how hard the page moves, by the span
uniform float uGather;  // 0..1, pull towards the point (a lean its caller drives: up to 2)
uniform float uHaze;    // 0..1, how much the gather softens
uniform float uFront;   // the crest, CSS px from the point
uniform float uWidth;   // crest half-width, CSS px
uniform float uRing;    // 0..1, ripple strength (fades as it travels)
uniform vec2  uLean;    // the pull at the point, and the share of the span it fades over
uniform vec4  uWave;    // the haze, the crest, the trough and the wake, CSS px
uniform float uSplit;   // how far apart the colours are read at the crest, CSS px
uniform vec4  uKeep;    // what is left as it is: its centre and its half size, CSS px (no size: nothing is)
uniform float uKeepR;   // its corner radius, CSS px

vec4 page(vec2 p, float lod) {
  return textureLod(uPage, clamp(p / uRes, vec2(0.0), vec2(1.0)), lod);
}

vec4 soft(vec2 p, float r) {
  if (r < 0.4) return page(p, 0.0);
  float lod = max(0.0, log2(r * uDpr / 5.0));
  vec4 acc = page(p, lod);
  for (int i = 1; i < 16; i++) {
    float fi = float(i);
    float a = fi * 2.39996;
    acc += page(p + vec2(cos(a), sin(a)) * sqrt(fi / 16.0) * r, lod);
  }
  return acc / 16.0;
}

void main() {
  vec2 px = vUV * uRes;
  vec2 d = px - uO;
  float dist = length(d);
  vec2 dir = dist > 0.001 ? d / dist : vec2(0.0);
  // The field ends where nothing is moved any more: past it the page itself shows.
  float within = 1.0 - smoothstep(0.6 * uReach, uReach, dist);

  // Gather: read further out near the point, so the page there is drawn in towards it. The
  // softening rings it: the point is where something is about to stand, and the blur comes in around it.
  float near = exp(-dist / (uLean.y * uSpan));
  vec2 move = d * uGather * uLean.x * near;
  float blur = uHaze * uWave.x * uScale * near * near * smoothstep(48.0, 48.0 + 0.22 * uSpan, dist);

  // The crest pushes the page on as it passes and a weaker trough behind it pulls back, so the
  // surface ripples and springs flat. It runs out of the point, every way alike.
  float u = (dist - uFront) / uWidth;
  float crest = exp(-u * u);
  float trough = exp(-pow((u + 2.6) / 1.4, 2.0));
  move -= dir * (crest * uWave.y - trough * uWave.z) * uRing * uScale;
  // Heaviest just behind the crest, easing out ahead of it and over a longer run behind.
  blur += uWave.w * uScale * uRing * exp(-pow((u * 0.5 + 0.2) / 0.9, 2.0));

  move *= within;
  blur *= within;

  // The picture shows only where it differs from the page under it.
  float shown = smoothstep(0.2, 1.2, length(move) + blur);
  // What was pressed is left as it is, live: the page leans in around it.
  if (uKeep.z > 0.0) {
    vec2 q = abs(px - uKeep.xy) - uKeep.zw + uKeepR;
    shown *= smoothstep(-0.5, 0.5, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uKeepR);
  }
  // Where it does not show, the picture is not read at all. (Only this: the lines above stay as
  // they are written. Keeping the ripple's own lines for when a ripple runs would spare three
  // exponentials a pixel, and the compiler then rounds one value in two million another way.)
  if (shown <= 0.0) {
    outColor = vec4(0.0);
    return;
  }

  vec2 sp = px + move;
  vec4 col = soft(sp, blur);

  // A hairline of colour either side of the crest, as soft as the page around it.
  float split = crest * uRing * uSplit * uScale * within;
  if (split > 0.3) {
    float lod = max(0.0, log2(blur * uDpr / 5.0));
    col.r = page(sp + dir * split, lod).r;
    col.b = page(sp - dir * split, lod).b;
  }

  outColor = vec4(col.rgb * shown, shown);
}`;
const SHOWS = 0.19;
function shownWithin(a, b, l, reach) {
    const most = (dist)=>dist * a * Math.exp(-dist / l) + b * Math.exp(-2 * dist / l);
    if (a * l / Math.E + b * Math.exp(-96 / l) < SHOWS) return 0;
    if (most(reach) >= SHOWS) return reach;
    let lo = Math.min(l, reach);
    if (most(lo) < SHOWS) return lo;
    let hi = reach;
    for(let i = 0; i < 24; i++){
        const mid = (lo + hi) / 2;
        if (most(mid) >= SHOWS) lo = mid;
        else hi = mid;
    }
    return hi;
}
let field;
function fieldOf() {
    if (field !== undefined) return field;
    field = null;
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false
    });
    const picture = document.createElement('canvas');
    const ctx = picture.getContext('2d');
    if (!gl || !ctx) return null;
    const compile = (type, source)=>{
        const shader = gl.createShader(type);
        if (!shader) return null;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        return shader;
    };
    const vs = compile(gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vs || !fs || !program) return null;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        for (const s of [
            vs,
            fs
        ])if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn('[liquid-glass] gather shader failed to compile', gl.getShaderInfoLog(s));
        return null;
    }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
        -1,
        -1,
        3,
        -1,
        -1,
        3
    ]), gl.STATIC_DRAW);
    const attr = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(attr);
    gl.vertexAttribPointer(attr, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1i(gl.getUniformLocation(program, 'uPage'), 0);
    const at = {};
    for (const name of [
        'uRes',
        'uDpr',
        'uO',
        'uSpan',
        'uReach',
        'uScale',
        'uGather',
        'uHaze',
        'uFront',
        'uWidth',
        'uRing',
        'uLean',
        'uWave',
        'uSplit',
        'uKeep',
        'uKeepR'
    ])at[name] = gl.getUniformLocation(program, name);
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('data-glass-skip', '');
    canvas.setAttribute('data-glass-gather', '');
    canvas.style.cssText = 'position:fixed;z-index:2147482999;pointer-events:none;margin:0';
    canvas.addEventListener('webglcontextlost', ()=>{
        running?.end();
        field = null;
    });
    field = {
        canvas,
        gl,
        at,
        tex: null,
        tw: 0,
        th: 0,
        picture,
        ctx
    };
    return field;
}
let running = null;
const ease = (t)=>t * t * (3 - 2 * t);
function play(point, options, frame, fixed) {
    if (!canGather()) return null;
    const engine = getGlassEngine();
    const f = fieldOf();
    if (!engine || !f) return null;
    const { canvas, gl, at, picture, ctx } = f;
    const span = Math.max(120, options.span ?? GATHER.span);
    const reach = span * GATHER.reach;
    const left = Math.max(0, Math.floor(point.x - reach));
    const top = Math.max(0, Math.ceil(options.above ?? 0), Math.floor(point.y - reach));
    const right = Math.min(innerWidth, Math.ceil(point.x + reach));
    const bottom = Math.min(innerHeight, Math.ceil(point.y + reach));
    const w = right - left;
    const h = bottom - top;
    if (w < 8 || h < 8) return null;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const from = running?.gather ?? 0;
    running?.end();
    const skip = (el)=>el.hasAttribute('data-glass-skip') || !!options.skip?.(el);
    let stale = false;
    const take = ()=>{
        stale = false;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = surfaceColorOf(document.body);
        ctx.fillRect(0, 0, w, h);
        drawDom(ctx, document.body, {
            origin: {
                left,
                top
            },
            region: {
                left,
                top,
                right,
                bottom
            },
            skip,
            onStale: ()=>void (stale = true)
        });
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, picture);
        gl.generateMipmap(gl.TEXTURE_2D);
    };
    const moving = ()=>document.getAnimations().some((animation)=>{
            if (animation.playState !== 'running') return false;
            const target = animation.effect?.target;
            if (!target) return false;
            for(let el = target; el; el = el.parentElement)if (skip(el)) return false;
            const box = target.getBoundingClientRect();
            return box.width > 0 && box.height > 0 && box.right > left && box.left < right && box.bottom > top && box.top < bottom;
        });
    picture.width = Math.round(w * dpr);
    picture.height = Math.round(h * dpr);
    canvas.width = picture.width;
    canvas.height = picture.height;
    canvas.style.left = `${left}px`;
    canvas.style.top = `${top}px`;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.activeTexture(gl.TEXTURE0);
    if (!f.tex || f.tw !== picture.width || f.th !== picture.height) {
        if (f.tex) gl.deleteTexture(f.tex);
        f.tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, f.tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(picture.width, picture.height))) + 1, gl.RGBA8, picture.width, picture.height);
        f.tw = picture.width;
        f.th = picture.height;
    } else gl.bindTexture(gl.TEXTURE_2D, f.tex);
    take();
    let takenAt = performance.now();
    const scale = clamp(span / 600, 0.25, 1);
    const width = 0.5 * reach / Math.sqrt(GATHER.tight);
    gl.uniform2f(at.uRes, w, h);
    gl.uniform1f(at.uDpr, dpr);
    gl.uniform2f(at.uO, point.x - left, point.y - top);
    gl.uniform1f(at.uSpan, span);
    gl.uniform1f(at.uReach, reach);
    gl.uniform1f(at.uScale, scale);
    gl.uniform1f(at.uWidth, width);
    const pull = GATHER.pull;
    const fades = GATHER.falloff * span;
    const hazePx = (options.haze ?? GATHER.haze) * scale;
    gl.uniform2f(at.uLean, pull, GATHER.falloff);
    gl.uniform4f(at.uWave, options.haze ?? GATHER.haze, GATHER.crest, GATHER.trough, GATHER.wake);
    gl.uniform1f(at.uSplit, GATHER.split);
    const keepRadius = options.keep ? parseFloat(getComputedStyle(options.keep).borderTopLeftRadius) || 0 : 0;
    let keptAt = '';
    const keepWhere = ()=>{
        const kept = options.keep?.getBoundingClientRect();
        const where = kept ? `${kept.left},${kept.top},${kept.width},${kept.height}` : '';
        if (!kept || where === keptAt) return;
        keptAt = where;
        gl.uniform4f(at.uKeep, kept.left + kept.width / 2 - left, kept.top + kept.height / 2 - top, kept.width / 2, kept.height / 2);
        gl.uniform1f(at.uKeepR, Math.min(kept.width / 2, kept.height / 2, keepRadius));
    };
    gl.uniform4f(at.uKeep, 0, 0, 0, 0);
    gl.uniform1f(at.uKeepR, 0);
    keepWhere();
    const began = performance.now();
    let ended = false;
    let release = ()=>{};
    const end = ()=>{
        if (ended) return;
        ended = true;
        release();
        removeEventListener('scroll', scrolled, {
            capture: true
        });
        removeEventListener('resize', end);
        canvas.remove();
        if (running === run) running = null;
    };
    const scrolled = ()=>{
        if (!fixed?.()) end();
    };
    const run = {
        end,
        gather: from
    };
    running = run;
    let blank = true;
    const step = ()=>{
        if (ended) return false;
        const now = performance.now();
        if (!fixed?.()) {
            if (stale) take();
            else if (now - takenAt >= RETAKE) {
                takenAt = now;
                if (moving()) take();
            }
        }
        if (options.keep?.isConnected && !fixed?.()) keepWhere();
        const page = frame(now - began, from, reach);
        if (!page) {
            end();
            return false;
        }
        run.gather = page.gather;
        const far = page.ring > 0 ? reach : shownWithin(Math.abs(page.gather) * pull, Math.abs(page.haze) * hazePx, fades, reach);
        if (far <= 0) {
            if (!blank) {
                blank = true;
                gl.clearColor(0, 0, 0, 0);
                gl.clear(gl.COLOR_BUFFER_BIT);
            }
            return true;
        }
        blank = false;
        gl.uniform1f(at.uGather, page.gather);
        gl.uniform1f(at.uHaze, page.haze);
        gl.uniform1f(at.uFront, page.front);
        gl.uniform1f(at.uRing, page.ring);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        const x0 = Math.max(0, Math.floor((point.x - left - far - 1) * dpr));
        const x1 = Math.min(canvas.width, Math.ceil((point.x - left + far + 1) * dpr));
        const y0 = Math.max(0, Math.floor((point.y - top - far - 1) * dpr));
        const y1 = Math.min(canvas.height, Math.ceil((point.y - top + far + 1) * dpr));
        const part = x1 - x0 < canvas.width || y1 - y0 < canvas.height;
        if (part) {
            gl.enable(gl.SCISSOR_TEST);
            gl.scissor(x0, canvas.height - y1, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (part) gl.disable(gl.SCISSOR_TEST);
        return true;
    };
    addEventListener('scroll', scrolled, {
        capture: true,
        passive: true
    });
    addEventListener('resize', end);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    document.body.appendChild(canvas);
    release = engine.drive(step);
    return {
        end,
        canvas
    };
}
function canGather() {
    if (typeof window === 'undefined' || document.hidden) return false;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    return !!getGlassEngine() && !!fieldOf();
}
function gatherPage(point, options = {}) {
    let top0 = 1;
    const run = play(point, options, (t, from, reach)=>{
        if (t < GATHER.in) {
            const pull = t / GATHER.in;
            top0 = from + (1 - from) * ease(pull) * pull;
            return {
                gather: top0,
                haze: top0,
                front: 0,
                ring: 0
            };
        }
        const since = t - GATHER.in;
        const k = clamp(since / GATHER.run);
        if (k >= 1) return null;
        const gather = top0 * Math.max(0, 1 - since / GATHER.release) ** 2;
        const front = (GATHER.peek + (1 - GATHER.peek) * (1 - (1 - k) ** 2.4)) * reach;
        const ring = (1 - k) ** 1.2 * ease(clamp(since / GATHER.ramp)) * ease(clamp(since / GATHER.ringIn));
        return {
            gather,
            haze: gather,
            front,
            ring
        };
    });
    return run && run.end;
}
function warmLean(point, options = {}) {
    if (running) return;
    play(point, options, ()=>null)?.end();
}
const DEEPEST = 2;
function leanPage(point, options = {}) {
    let gather = 0;
    let haze = 0;
    let front = 0;
    let ring = 0;
    let fixed = false;
    const run = play(point, options, (_t, _from, reach)=>({
            gather,
            haze,
            front: front * reach,
            ring
        }), ()=>fixed);
    return run && {
        lean: (to, soft = to)=>{
            gather = clamp(to, 0, DEEPEST);
            haze = clamp(soft);
        },
        ripple: (along, strength)=>{
            front = clamp(along);
            ring = clamp(strength, 0, DEEPEST);
        },
        still: ()=>void (fixed = true),
        end: run.end,
        canvas: run.canvas
    };
}

    return {
      GATHER: typeof GATHER !== 'undefined' ? GATHER : null,
      canGather: typeof canGather !== 'undefined' ? canGather : null,
      gatherPage: typeof gatherPage !== 'undefined' ? gatherPage : null,
      leanPage: typeof leanPage !== 'undefined' ? leanPage : null
    };
  })();
  const __slider = (function() {
    const { HANDED_ON, LIGHT } = __eng;
    const __tokens = (function() {
const glassTokens = {
    light: {
        surface: '#dedfe2',
        track: '#c6c5c9',
        accent: '#3291FF',
        accentDeep: '#02458f',
        frostCenter: '#f9fafc',
        frostEdge: '#e2e4e9',
        text: '#1d1d1f',
        textMuted: '#6e6e75',
        well: 'rgba(0, 0, 0, 0.055)'
    },
    dark: {
        surface: '#17181c',
        track: '#34353b',
        accent: '#3291FF',
        accentDeep: '#02458f',
        frostCenter: '#2a2c31',
        frostEdge: '#1c1d21',
        text: '#f5f5f7',
        textMuted: '#8d8d95',
        well: 'rgba(255, 255, 255, 0.06)'
    }
};
function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h.slice(0, 6), 16);
    return [
        (n >> 16 & 255) / 255,
        (n >> 8 & 255) / 255,
        (n & 255) / 255
    ];
}

      return { glassTokens, hexToRgb };
    })();
    const __physics = (function() {
function stepSpring(s, target, omega, zeta, dt) {
    const d = s.x - target;
    if (zeta > 0.9995) {
        const b = s.v + omega * d;
        const e = Math.exp(-omega * dt);
        s.x = target + (d + b * dt) * e;
        s.v = (s.v - omega * b * dt) * e;
    } else {
        const wd = omega * Math.sqrt(1 - zeta * zeta);
        const b = (s.v + zeta * omega * d) / wd;
        const e = Math.exp(-zeta * omega * dt);
        const cos = Math.cos(wd * dt);
        const sin = Math.sin(wd * dt);
        const x = (d * cos + b * sin) * e;
        s.x = target + x;
        s.v = e * wd * (b * cos - d * sin) - zeta * omega * x;
    }
    const settled = Math.abs(s.x - target) < 5e-4 * Math.max(1, Math.abs(target)) && Math.abs(s.v) < 0.005;
    if (settled) {
        s.x = target;
        s.v = 0;
    }
    return !settled;
}
const PRESS = {
    omega: 16,
    zeta: 0.6
};
const HOVER_X = {
    omega: 17,
    zeta: 0.42
};
const HOVER_Y = {
    omega: 12,
    zeta: 0.34
};
const lerp = (a, b, t)=>a + (b - a) * t;
const saturate = (v)=>Math.max(0, Math.min(1, v));
const sliderOptics = {
    refraction: 37,
    restRefraction: 6,
    bevelWidth: 62,
    cornerRadius: 126,
    magnification: 0,
    dispersion: 0.12,
    blurCenter: 0.35,
    blurEdge: 2.2,
    frostBlur: 4,
    rimIntensity: 0.55,
    topReflection: 0.3,
    innerShading: 0.1,
    causticStrength: 0.08,
    shadowOpacity: 0.12,
    shadowSoftness: 34,
    shadowOffset: 22
};
function pressedLens(press, rest, lens, frostAtRest, o = sliderOptics) {
    const p = Math.max(-0.12, Math.min(1.15, press));
    const pc = saturate(press);
    const hx = lerp(rest.w / 2, lens.w / 2, p);
    const hy = lerp(rest.h / 2, lens.h / 2, p);
    const frost = frostAtRest * (1 - pc);
    const clear = 1 - frost;
    return {
        hx,
        hy,
        radius: Math.min(lerp(rest.h / 2, o.cornerRadius, pc), Math.min(hx, hy) - 1),
        bevel: Math.max(lerp(rest.h * 0.42, o.bevelWidth, pc), 2),
        refract: lerp(o.restRefraction, o.refraction, pc) * lerp(0.06, 1, clear),
        mag: o.magnification * pc,
        disp: o.dispersion * clear,
        blurCenter: lerp(o.blurCenter, o.frostBlur, frost),
        blurEdge: lerp(o.blurEdge, o.frostBlur, frost),
        frost,
        rim: o.rimIntensity * lerp(0.04, 1, clear),
        caustic: o.causticStrength * clear,
        inner: o.innerShading * clear,
        topRefl: o.topReflection * clear,
        shadowOpacity: o.shadowOpacity * lerp(0.55, 1, pc) * clear,
        shadowSoftness: o.shadowSoftness * lerp(0.6, 1, pc),
        shadowOffset: o.shadowOffset * lerp(0.5, 1, pc)
    };
}

      return {
        SLIDER_PRESS: PRESS,
        sliderOptics,
        pressedLens,
        sliderStepSpring: stepSpring,
        saturate
      };
    })();
    const __draw = (function() {
function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.roundRect(x, y, Math.max(w, 0), Math.max(h, 0), rr);
}
let cachedFont = '';
function fontFamily() {
    if (!cachedFont && typeof document !== 'undefined') cachedFont = getComputedStyle(document.body).fontFamily;
    return cachedFont || 'system-ui, sans-serif';
}
function drawTrack(ctx, o) {
    const { x, y, length, height, fillEnd } = o;
    roundRect(ctx, x, y - height / 2, length, height, height / 2);
    ctx.fillStyle = o.track;
    ctx.fill();
    const end = Math.max(x + height, fillEnd);
    if (fillEnd <= x || (o.fillOpacity ?? 1) <= 0) return;
    ctx.save();
    ctx.globalAlpha = o.fillOpacity ?? 1;
    roundRect(ctx, x, y - height / 2, end - x, height, height / 2);
    ctx.fillStyle = o.accent;
    ctx.fill();
    ctx.restore();
}
function drawLabel(ctx, text, cx, cy, size, color, weight = 600) {
    ctx.font = `${weight} ${size}px ${fontFamily()}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + size * 0.04);
}
const pathCache = new Map();
function drawIcon(ctx, shape, cx, cy, size, color, strokeWidth = 2) {
    ctx.save();
    ctx.translate(cx - size / 2, cy - size / 2);
    ctx.scale(size / 24, size / 24);
    ctx.strokeStyle = color;
    ctx.lineWidth = strokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [x, y, r] of shape.circles ?? []){
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
    }
    for (const d of shape.paths){
        let p = pathCache.get(d);
        if (!p) {
            p = new Path2D(d);
            pathCache.set(d, p);
        }
        ctx.stroke(p);
    }
    ctx.restore();
}
function scaleOptics(o, k) {
    return {
        ...o,
        refraction: o.refraction * k,
        restRefraction: o.restRefraction * k,
        bevelWidth: o.bevelWidth * k,
        shadowSoftness: o.shadowSoftness * k,
        shadowOffset: o.shadowOffset * k
    };
}

      return { sliderDrawTrack: drawTrack, sliderRoundRect: roundRect };
    })();
    const __runtime = (function() {
      const { stepSpring } = __eng;
      const { glassTokens, hexToRgb } = __tokens;


const SHADER_DPR_REF = 2.27;
function createUniforms() {
    return {
        size: [
            1,
            1
        ],
        unit: 1,
        devicePx: 1,
        blurShift: 0,
        center: [
            0,
            0
        ],
        half: [
            1,
            1
        ],
        radius: 1,
        bevel: 1,
        refract: 0,
        mag: 0,
        disp: 0,
        blurC: 0.35,
        blurE: 2.2,
        frost: 0,
        rim: 0.55,
        caustic: 0.08,
        inner: 0.1,
        topRefl: 0.3,
        shOp: 0.12,
        shSoft: 34,
        shOff: 22,
        stretch: [
            1,
            1
        ],
        shift: [
            0,
            0
        ],
        frostCenter: [
            0.98,
            0.98,
            0.99
        ],
        frostEdge: [
            0.89,
            0.89,
            0.91
        ],
        surface: [
            0.87,
            0.87,
            0.89
        ],
        lensOn: 1,
        lightDir: [
            0,
            -1
        ],
        lightMix: 0,
        light: [
            0,
            0,
            1,
            0
        ],
        fgHide: 0
    };
}
const QUAD = new Float32Array([
    -1,
    1,
    0,
    1,
    -1,
    -1,
    0,
    0,
    1,
    1,
    1,
    1,
    -1,
    -1,
    0,
    0,
    1,
    -1,
    1,
    0,
    1,
    1,
    1,
    1
]);
const VERTEX = `#version 300 es
in vec2 aPos;
in vec2 aUv;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;
const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

layout( std140 ) uniform Lens {
  vec2 uSize;
  float uUnit;
  vec2 uCenter;
  vec2 uStretch;
  vec2 uHalf;
  float uRadius;
  float uBevel;
  float uRefract;
  vec2 uShift;
  float uMag;
  float uDisp;
  float uBlurC;
  float uBlurE;
  float uBlurShift;
  vec3 uSurface;
  float uTopRefl;
  vec3 uFrostCenter;
  vec3 uFrostEdge;
  float uFrost;
  float uInner;
  vec2 uLightDir;
  float uLightMix;
  float uDevicePx;
  float uRim;
  float uCaustic;
  vec4 uLight;
  float uLensOn;
  float uFgHide;
  float uShSoft;
  float uShOff;
  float uShOp;
};
uniform sampler2D uBack;
uniform sampler2D uFront;

in vec2 vUv;
out vec4 outColor;

vec2 px;
vec2 p;
vec2 st;
vec2 stBack;
vec4 baseTexel;
vec4 base;
vec2 local;
vec2 q;
float dist;
vec2 qH;
float h;
vec2 qHx;
vec2 qHy;
vec3 normal;
float depth;
float edge;
vec2 qDx;
vec2 qDy;
vec2 sdfDir;
vec2 refr;
vec2 origin;
vec2 magnified;
vec2 atG;
vec2 uvG;
float disp;
vec2 atR;
vec2 uvR;
vec2 stR;
float lod;
vec4 texelR;
vec2 uvGreen;
vec2 stG;
vec4 texelG;
vec2 atB;
vec2 uvB;
vec2 stB;
vec4 texelB;
vec3 glass;
float nx;
float up;
float left;
float right;
float down;
float lightCos;
float facing;
vec3 rimCol;
float away;
float lean;
float rimW;
float aa;
float mask;
vec2 stFg;
vec2 stFront;
vec4 fgTexel;
vec4 fg;
vec2 qNear;
vec2 qFar;
float keep;
vec4 col;

void main() {
  px = ( vec2( vUv.x, ( 1.0 - vUv.y ) ) * uSize );
  p = ( px / vec2( uUnit ) );
  st = vec2( vUv.x, vUv.y );
  stBack = st;
  baseTexel = texture( uBack, stBack );
  base = baseTexel;

  // The lens: this pixel from its centre, and how far outside its edge (negative inside)
  local = ( ( p - uCenter ) / uStretch );
  q = ( ( abs( local ) - uHalf ) + vec2( uRadius ) );
  dist = ( ( length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) ) - uRadius );

  // Surface normal from the bevel height field (0 at the rim, 1 across the flat middle)
  qH = ( ( abs( local ) - uHalf ) + vec2( uRadius ) );
  h = sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qH, 0.0 ) ) + min( max( qH.x, qH.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) );
  qHx = ( ( abs( ( local + vec2( 1.25, 0.0 ) ) ) - uHalf ) + vec2( uRadius ) );
  qHy = ( ( abs( ( local + vec2( 0.0, 1.25 ) ) ) - uHalf ) + vec2( uRadius ) );
  normal = normalize( vec3( ( - ( ( vec2( ( sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qHx, 0.0 ) ) + min( max( qHx.x, qHx.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) ) - h ), ( sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qHy, 0.0 ) ) + min( max( qHy.x, qHy.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) ) - h ) ) / vec2( 1.25 ) ) * vec2( 42.0 ) ) ), 1.0 ) );
  depth = clamp( ( 1.0 - h ), 0.0, 1.0 );
  edge = smoothstep( ( uBevel * 0.35 ), 0.0, ( - dist ) );
  qDx = ( ( abs( ( local + vec2( 1.25, 0.0 ) ) ) - uHalf ) + vec2( uRadius ) );
  qDy = ( ( abs( ( local + vec2( 0.0, 1.25 ) ) ) - uHalf ) + vec2( uRadius ) );
  sdfDir = normalize( vec2( ( ( ( length( max( qDx, 0.0 ) ) + min( max( qDx.x, qDx.y ), 0.0 ) ) - uRadius ) - dist ), ( ( ( length( max( qDy, 0.0 ) ) + min( max( qDy.x, qDy.y ), 0.0 ) ) - uRadius ) - dist ) ) );

  // Refraction with chromatic dispersion; the layers are read where nothing was drawn as the
  // surface the control sits on
  refr = ( - ( ( sdfDir * vec2( uRefract ) ) * vec2( pow( edge, 1.6 ) ) ) );
  origin = ( uCenter + uShift );
  magnified = ( local * vec2( ( 1.0 / ( ( uMag * h ) + 1.0 ) ) ) );
  atG = ( ( ( origin + magnified ) + refr ) * vec2( uUnit ) );
  uvG = clamp( vec2( ( atG.x / uSize.x ), ( 1.0 - ( atG.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  disp = ( uDisp * 0.35 );
  atR = ( ( ( origin + magnified ) + ( refr * vec2( ( disp + 1.0 ) ) ) ) * vec2( uUnit ) );
  uvR = clamp( vec2( ( atR.x / uSize.x ), ( 1.0 - ( atR.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  stR = uvR;
  lod = max( ( mix( uBlurC, uBlurE, pow( edge, 1.3 ) ) + uBlurShift ), 0.0 );
  texelR = textureLod( uBack, stR, lod );
  uvGreen = uvG;
  stG = uvGreen;
  texelG = textureLod( uBack, stG, lod );
  atB = ( ( ( origin + magnified ) + ( refr * vec2( ( 1.0 - disp ) ) ) ) * vec2( uUnit ) );
  uvB = clamp( vec2( ( atB.x / uSize.x ), ( 1.0 - ( atB.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  stB = uvB;
  texelB = textureLod( uBack, stB, lod );
  glass = vec3( ( texelR.xyz + ( vec3( ( 1.0 - texelR.w ) ) * uSurface ) ).x, ( texelG.xyz + ( vec3( ( 1.0 - texelG.w ) ) * uSurface ) ).y, ( texelB.xyz + ( vec3( ( 1.0 - texelB.w ) ) * uSurface ) ).z );

  // Top reflection
  nx = ( local.x / uHalf.x );
  glass = ( glass * pow( clamp( ( vec3( 1.0 ) - ( vec3( 1.0, 1.0, 0.72 ) * vec3( ( ( ( ( smoothstep( 0.75, -0.05, ( local.y / uHalf.y ) ) * ( ( nx * -0.12 ) + 1.0 ) ) * uTopRefl ) * 0.6 ) + 0.02 ) ) ) ), vec3( 0.0 ), vec3( 1.0 ) ), vec3( 0.45454545454545453 ) ) );

  // Frosted resting state
  glass = mix( glass, mix( uFrostCenter, uFrostEdge, pow( depth, 1.6 ) ), uFrost );

  // Inner shading
  up = clamp( ( - sdfDir.y ), 0.0, 1.0 );
  left = clamp( ( - sdfDir.x ), 0.0, 1.0 );
  right = clamp( sdfDir.x, 0.0, 1.0 );
  down = clamp( sdfDir.y, 0.0, 1.0 );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( smoothstep( ( uBevel * -0.19 ), ( uBevel * -0.024 ), dist ) * ( ( ( up + ( left * 0.6 ) ) + ( right * 0.3 ) ) + ( down * 0.15 ) ) ) * uInner ) * 2.2 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( smoothstep( ( uBevel * -0.73 ), ( uBevel * -0.13 ), dist ) * left ) * uInner ) * 2.0 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( exp( ( - pow( ( ( dist + ( uBevel * 0.45 ) ) / ( uBevel * 0.26 ) ), 2.0 ) ) ) * ( ( ( ( right * 0.9 ) + ( up * 0.5 ) ) + ( left * 0.4 ) ) + ( down * 0.3 ) ) ) * uInner ) * 1.5 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );

  // Rim light + fresnel. With a pointer on the page the rim faces the cursor instead: a bright
  // lit side and a faint cool bounce on the far side, so the highlight drifts a little as the
  // cursor moves. Only lean the fixed studio lighting toward the cursor (0.4): a full swing
  // reads as fake.
  lightCos = dot( sdfDir, uLightDir );
  facing = clamp( lightCos, 0.0, 1.0 );
  rimCol = mix( vec3( 1.0, 1.0, 1.0 ), mix( vec3( 0.82, 0.9, 1.08 ), vec3( 1.2, 0.95, 0.78 ), smoothstep( 0.1, -0.5, nx ) ), ( down * 0.6 ) );
  away = clamp( ( - lightCos ), 0.0, 1.0 );
  lean = ( uLightMix * 0.4 );
  rimCol = mix( rimCol, vec3( 0.12, 0.6, 1.2 ), ( mix( left, away, lean ) * 0.85 ) );
  rimW = max( ( uDevicePx * 1.1 ), 1.0 );
  glass = ( glass + ( rimCol * vec3( ( ( ( smoothstep( ( rimW * 1.6 ), 0.0, abs( ( dist + ( rimW * 1.8 ) ) ) ) * mix( ( ( ( ( pow( right, 2.0 ) * exp( ( - pow( ( local.y / 30.0 ), 2.0 ) ) ) ) * 0.9 ) + ( pow( down, 2.0 ) * 0.2 ) ) + ( pow( left, 2.0 ) * 0.55 ) ), ( ( pow( facing, 2.0 ) * 0.9 ) + ( pow( away, 2.0 ) * 0.55 ) ), lean ) ) * uRim ) + ( ( pow( clamp( ( 1.0 - normal.z ), 0.0, 1.0 ), 6.0 ) * mix( right, facing, lean ) ) * 0.02 ) ) ) ) );

  // Caustic
  glass = ( glass + ( vec3( 1.0, 0.92, 0.86 ) * vec3( ( ( smoothstep( 0.72, 0.98, depth ) * down ) * uCaustic ) ) ) );

  // Pointer light (LIGHT in engine.ts): white laid over the glass, strongest under the
  // pointer and falling off evenly to nothing at its radius.
  glass = mix( glass, vec3( 1.0, 1.0, 1.0 ), ( uLight.w * max( ( 1.0 - ( length( ( ( p - uCenter ) - uLight.xy ) ) / max( uLight.z, 0.001 ) ) ), 0.0 ) ) );

  // The edge of the lens, one pixel soft
  aa = max( fwidth( dist ), 0.0001 );
  mask = ( smoothstep( aa, ( - aa ), dist ) * uLensOn );

  // Foreground layer on top (optionally hidden inside the clear lens)
  stFg = vec2( vUv.x, vUv.y );
  stFront = stFg;
  fgTexel = texture( uFront, stFront );
  fg = ( fgTexel * vec4( ( 1.0 - ( ( mask * ( 1.0 - uFrost ) ) * uFgHide ) ) ) );

  // Glass drop shadow (tight + ambient), kept close to the glass and faded at the canvas border
  qNear = ( ( abs( ( local - vec2( 0.0, uShOff ) ) ) - uHalf ) + vec2( uRadius ) );
  qFar = ( ( abs( ( local - vec2( 0.0, ( uShOff * 1.6 ) ) ) ) - uHalf ) + vec2( uRadius ) );
  keep = pow( clamp( ( 1.0 - ( ( clamp( ( ( ( ( ( 1.0 - smoothstep( -6.0, uShSoft, ( ( length( max( qNear, 0.0 ) ) + min( max( qNear.x, qNear.y ), 0.0 ) ) - uRadius ) ) ) * uShOp ) + ( ( 1.0 - smoothstep( -10.0, ( uShSoft * 1.5 ), ( ( length( max( qFar, 0.0 ) ) + min( max( qFar.x, qFar.y ), 0.0 ) ) - uRadius ) ) ) * uShOp ) ) * ( ( smoothstep( -0.1, 0.9, ( local.y / uHalf.y ) ) * 0.92 ) + 0.08 ) ) * smoothstep( -4.0, 14.0, dist ) ), 0.0, 0.85 ) * smoothstep( 0.0, 14.0, min( min( px.x, px.y ), min( ( uSize.x - px.x ), ( uSize.y - px.y ) ) ) ) ) * uLensOn ) ), 0.0, 1.0 ), 0.45454545454545453 );

  // Outside the lens the backdrop under its shadow, inside it the glass, and the foreground over both
  col = ( fg + ( mix( vec4( ( base.xyz * vec3( keep ) ), ( base.w + ( ( 1.0 - base.w ) * ( 1.0 - keep ) ) ) ), vec4( clamp( glass, vec3( 0.0 ), vec3( 1.0 ) ), 1.0 ), mask ) * vec4( ( 1.0 - fg.w ) ) ) );
  outColor = max( vec4( col.xyz, col.w ), 0.0 );
}
`;
const UNIFORMS = [
    'uSize',
    'uUnit',
    'uCenter',
    'uStretch',
    'uHalf',
    'uRadius',
    'uBevel',
    'uRefract',
    'uShift',
    'uMag',
    'uDisp',
    'uBlurC',
    'uBlurE',
    'uBlurShift',
    'uSurface',
    'uTopRefl',
    'uFrostCenter',
    'uFrostEdge',
    'uFrost',
    'uInner',
    'uLightDir',
    'uLightMix',
    'uDevicePx',
    'uRim',
    'uCaustic',
    'uLight',
    'uLensOn',
    'uFgHide',
    'uShSoft',
    'uShOff',
    'uShOp'
];
function makeLayer() {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    return canvas;
}
function themeOf(el) {
    const scoped = el.closest('[data-theme]')?.getAttribute('data-theme');
    if (scoped) return scoped === 'dark' ? 'dark' : 'light';
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}
function setVec3(u, hex) {
    const [r, g, b] = hexToRgb(hex);
    u[0] = r;
    u[1] = g;
    u[2] = b;
}
async function createRuntime() {
    const glCanvas = document.createElement('canvas');
    const context = glCanvas.getContext('webgl2', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        depth: false,
        stencil: false
    });
    if (!context) throw new Error('WebGL2 is not available');
    const gl = context;
    let glW = 0;
    let glH = 0;
    let at;
    let block = new Float32Array(0);
    let alive = false;
    function setUp() {
        const compile = (type, src)=>{
            const sh = gl.createShader(type);
            gl.shaderSource(sh, src);
            gl.compileShader(sh);
            return sh;
        };
        const vs = compile(gl.VERTEX_SHADER, VERTEX);
        const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT);
        const program = gl.createProgram();
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.bindAttribLocation(program, 0, 'aPos');
        gl.bindAttribLocation(program, 1, 'aUv');
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            if (gl.isContextLost()) return false;
            for (const sh of [
                vs,
                fs
            ])if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) console.warn('[liquid-glass] control shader failed to compile', gl.getShaderInfoLog(sh));
            throw new Error('The glass shader did not link');
        }
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, QUAD, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
        const lens = gl.getUniformBlockIndex(program, 'Lens');
        gl.uniformBlockBinding(program, lens, 0);
        const offsets = gl.getActiveUniforms(program, gl.getUniformIndices(program, [
            ...UNIFORMS
        ]), gl.UNIFORM_OFFSET);
        at = Object.fromEntries(UNIFORMS.map((name, i)=>[
                name,
                offsets[i] / 4
            ]));
        block = new Float32Array(gl.getActiveUniformBlockParameter(program, lens, gl.UNIFORM_BLOCK_DATA_SIZE) / 4);
        gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, gl.createBuffer());
        gl.bufferData(gl.UNIFORM_BUFFER, block.byteLength, gl.DYNAMIC_DRAW);
        gl.uniform1i(gl.getUniformLocation(program, 'uBack'), 0);
        gl.uniform1i(gl.getUniformLocation(program, 'uFront'), 1);
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        return true;
    }
    alive = setUp();
    function upload(tex, unit, layer, mipmapped) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        if (!tex) {
            tex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmapped ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
        } else gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, layer);
        if (mipmapped) gl.generateMipmap(gl.TEXTURE_2D);
        return tex;
    }
    const views = new Set();
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0;
    const wake = ()=>{
        if (!raf) raf = requestAnimationFrame(tick);
    };
    glCanvas.addEventListener('webglcontextlost', (e)=>{
        e.preventDefault();
        alive = false;
    });
    glCanvas.addEventListener('webglcontextrestored', ()=>{
        for (const v of views){
            v.bgTex = v.fgTex = null;
            v.dirty = true;
        }
        glW = glCanvas.width;
        glH = glCanvas.height;
        alive = setUp();
        wake();
    });
    const io = new IntersectionObserver((entries)=>{
        for (const entry of entries){
            for (const v of views){
                if (v.canvas === entry.target) {
                    v.visible = entry.isIntersecting;
                    if (v.visible) v.dirty = true;
                }
            }
        }
        wake();
    });
    const themeChanged = ()=>{
        views.forEach((v)=>v.dirty = true);
        wake();
    };
    new MutationObserver(themeChanged).observe(document.documentElement, {
        attributes: true,
        attributeFilter: [
            'data-theme'
        ],
        subtree: true
    });
    new MutationObserver(themeChanged).observe(document.documentElement, {
        attributes: true,
        attributeFilter: [
            'class'
        ]
    });
    function resizeLayers(v, spec) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const devW = Math.max(2, Math.round(spec.width * dpr));
        const devH = Math.max(2, Math.round(spec.height * dpr));
        if (devW === v.devW && devH === v.devH && dpr === v.dpr) return;
        v.devW = devW;
        v.devH = devH;
        v.dpr = dpr;
        v.canvas.width = devW;
        v.canvas.height = devH;
        for (const c of [
            v.bgCanvas,
            v.fgCanvas
        ]){
            c.width = devW;
            c.height = devH;
        }
    }
    const pointer = {
        x: 0,
        y: 0,
        active: false,
        moved: false,
        mix: 0
    };
    window.addEventListener('pointermove', (e)=>{
        pointer.x = e.clientX;
        pointer.y = e.clientY;
        pointer.active = true;
        pointer.moved = true;
        wake();
    }, {
        passive: true
    });
    window.addEventListener('scroll', ()=>{
        pointer.moved = true;
        wake();
    }, {
        passive: true,
        capture: true
    });
    document.documentElement.addEventListener('pointerleave', ()=>{
        pointer.active = false;
        pointer.moved = true;
        wake();
    });
    for (const type of [
        'pointerdown',
        'pointerup',
        'pointercancel',
        'pointerout'
    ]){
        window.addEventListener(type, wake, {
            passive: true,
            capture: true
        });
    }
    const beam = {
        x: 0,
        y: 0,
        over: null,
        id: -1
    };
    window.addEventListener('pointermove', (e)=>{
        if (!LIGHT.on || e.pointerId !== beam.id) return;
        beam.x = e.clientX;
        beam.y = e.clientY;
        beam.over = e.target;
    }, {
        passive: true,
        capture: true
    });
    window.addEventListener('pointerdown', (e)=>{
        if (!LIGHT.on || e.button !== 0 || HANDED_ON.has(e)) return;
        beam.x = e.clientX;
        beam.y = e.clientY;
        beam.over = e.target;
        beam.id = e.pointerId;
    }, {
        passive: true,
        capture: true
    });
    const lift = (e)=>{
        if (e.pointerId !== beam.id) return;
        beam.id = -1;
        for (const v of views)v.light.press = false;
    };
    window.addEventListener('pointerup', lift, {
        passive: true,
        capture: true
    });
    window.addEventListener('pointercancel', lift, {
        passive: true,
        capture: true
    });
    const key = (e)=>{
        if (e.key !== ' ' && e.key !== 'Enter') return;
        const down = e.type === 'keydown';
        if (down && (!LIGHT.on || e.repeat)) return;
        const focused = document.activeElement;
        for (const v of views){
            const host = v.canvas.parentElement;
            const held = down && !!focused && !!host && (host.contains(focused) || focused.contains(host));
            if (held && !v.light.key && !v.light.press) v.light.x = v.light.y = 0;
            v.light.key = held;
        }
        wake();
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('keyup', key, true);
    window.addEventListener('focusout', ()=>{
        for (const v of views)v.light.key = false;
        wake();
    }, true);
    function pointerLight(v, spec, dt, still) {
        const l = v.light;
        const u = v.u.light;
        if (!LIGHT.on && l.glow.x === 0 && u[3] === 0) return {
            changed: false,
            moving: false
        };
        if (LIGHT.on && v.lensHx > 0 && beam.id !== -1 && !l.press) {
            const rect = v.canvas.getBoundingClientRect();
            const cx = rect.left + v.lensX * spec.unit;
            const cy = rect.top + v.lensY * spec.unit;
            const host = v.canvas.parentElement;
            const over = Math.abs(beam.x - cx) <= v.lensHx * spec.unit && Math.abs(beam.y - cy) <= v.lensHy * spec.unit && !!host && beam.over instanceof Node && host.contains(beam.over) && !host.matches(':disabled, [data-disabled], [aria-disabled="true"]');
            if (over) {
                l.press = true;
                l.x = beam.x - cx;
                l.y = beam.y - cy;
            }
        }
        const held = l.press || l.key;
        const target = LIGHT.on && held ? LIGHT.press : 0;
        let moving = false;
        if (still) {
            l.glow.x = target;
            l.glow.v = 0;
        } else {
            moving = stepSpring(l.glow, target, held ? {
                omega: 2 * Math.PI / Math.max(LIGHT.rise, 0.01),
                zeta: Math.min(1, Math.max(0.05, 1 - LIGHT.riseBounce))
            } : {
                omega: 2 * Math.PI / Math.max(LIGHT.fade, 0.01),
                zeta: 1
            }, dt);
        }
        const shine = Math.min(1, Math.max(0, l.glow.x));
        const strength = themeOf(v.canvas) === 'dark' ? LIGHT.strengthDark : LIGHT.strength;
        const span = Math.min(Math.max(LIGHT.sizeMin, LIGHT.sizeMax), Math.max(LIGHT.sizeMin, LIGHT.size * 2 * Math.max(v.lensHx, v.lensHy) * spec.unit));
        const next = shine > 0 ? [
            l.x / spec.unit,
            l.y / spec.unit,
            span / spec.unit,
            shine * Math.min(1, Math.max(0, strength))
        ] : [
            0,
            0,
            1,
            0
        ];
        const changed = next[0] !== u[0] || next[1] !== u[1] || next[2] !== u[2] || next[3] !== u[3];
        if (changed) for(let i = 0; i < 4; i++)u[i] = next[i];
        return {
            changed,
            moving
        };
    }
    function aimLight(v, spec) {
        const rect = v.canvas.getBoundingClientRect();
        const dx = pointer.x - (rect.left + v.lensX * spec.unit);
        const dy = pointer.y - (rect.top + v.lensY * spec.unit);
        const d = Math.hypot(dx, dy);
        const aim = d > 0.5 ? Math.round(Math.atan2(dy, dx) * (360 / Math.PI)) : v.aim;
        const mix = spec.cursorLight ? pointer.mix : 0;
        const same = mix === v.u.lightMix && (mix === 0 || aim === v.aim);
        if (aim !== v.aim) {
            v.aim = aim;
            v.u.lightDir[0] = Math.cos(aim * Math.PI / 360);
            v.u.lightDir[1] = Math.sin(aim * Math.PI / 360);
        }
        v.u.lightMix = mix;
        return !same;
    }
    function present(v) {
        if (!alive || !v.bgTex || !v.fgTex) return;
        if (glW < v.devW || glH < v.devH) {
            glW = glCanvas.width = Math.max(glW, v.devW);
            glH = glCanvas.height = Math.max(glH, v.devH);
        }
        gl.viewport(0, glH - v.devH, v.devW, v.devH);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, v.bgTex);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, v.fgTex);
        const u = v.u;
        block.set(u.size, at.uSize);
        block[at.uUnit] = u.unit;
        block[at.uDevicePx] = u.devicePx;
        block[at.uBlurShift] = u.blurShift;
        block.set(u.center, at.uCenter);
        block.set(u.half, at.uHalf);
        block[at.uRadius] = u.radius;
        block[at.uBevel] = u.bevel;
        block[at.uRefract] = u.refract;
        block[at.uMag] = u.mag;
        block[at.uDisp] = u.disp;
        block[at.uBlurC] = u.blurC;
        block[at.uBlurE] = u.blurE;
        block[at.uFrost] = u.frost;
        block[at.uRim] = u.rim;
        block[at.uCaustic] = u.caustic;
        block[at.uInner] = u.inner;
        block[at.uTopRefl] = u.topRefl;
        block[at.uShOp] = u.shOp;
        block[at.uShSoft] = u.shSoft;
        block[at.uShOff] = u.shOff;
        block.set(u.stretch, at.uStretch);
        block.set(u.shift, at.uShift);
        block.set(u.frostCenter, at.uFrostCenter);
        block.set(u.frostEdge, at.uFrostEdge);
        block.set(u.surface, at.uSurface);
        block[at.uLensOn] = u.lensOn;
        block.set(u.lightDir, at.uLightDir);
        block[at.uLightMix] = u.lightMix;
        block.set(u.light, at.uLight);
        block[at.uFgHide] = u.fgHide;
        gl.bufferSubData(gl.UNIFORM_BUFFER, 0, block);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        v.ctx.clearRect(0, 0, v.devW, v.devH);
        v.ctx.drawImage(glCanvas, 0, 0, v.devW, v.devH, 0, 0, v.devW, v.devH);
    }
    function render(v, refresh) {
        const t0 = performance.now();
        const spec = v.spec();
        resizeLayers(v, spec);
        const theme = themeOf(v.canvas);
        const tokens = glassTokens[theme];
        const bg = v.bgCanvas.getContext('2d');
        const fg = v.fgCanvas.getContext('2d');
        for (const ctx of [
            bg,
            fg
        ]){
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, v.devW, v.devH);
            ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
        }
        const lens = spec.draw(bg, fg, tokens, theme);
        if (alive) {
            v.bgTex = upload(v.bgTex, 0, v.bgCanvas, true);
            v.fgTex = upload(v.fgTex, 1, v.fgCanvas, false);
        }
        const u = v.u;
        u.size[0] = v.devW;
        u.size[1] = v.devH;
        u.unit = spec.unit * v.dpr;
        u.devicePx = 1 / (spec.unit * v.dpr);
        u.blurShift = Math.log2(Math.max(spec.unit * v.dpr / SHADER_DPR_REF, 1e-3));
        u.center[0] = lens.x;
        u.center[1] = lens.y;
        u.half[0] = Math.max(lens.hx, 0.5);
        u.half[1] = Math.max(lens.hy, 0.5);
        u.radius = Math.max(0, Math.min(lens.radius, Math.min(lens.hx, lens.hy) - 0.5));
        u.bevel = Math.max(lens.bevel, 1);
        u.refract = lens.refract;
        u.mag = lens.mag;
        u.disp = lens.disp;
        u.blurC = lens.blurCenter;
        u.blurE = lens.blurEdge;
        u.frost = lens.frost;
        u.rim = lens.rim;
        u.caustic = lens.caustic;
        u.inner = lens.inner;
        u.topRefl = lens.topRefl;
        u.shOp = lens.shadowOpacity;
        u.shSoft = lens.shadowSoftness;
        u.shOff = lens.shadowOffset;
        u.stretch[0] = lens.stretchX;
        u.stretch[1] = lens.stretchY;
        u.shift[0] = lens.shiftX;
        u.shift[1] = 0;
        setVec3(u.frostCenter, lens.frostCenter ?? tokens.frostCenter);
        setVec3(u.frostEdge, lens.frostEdge ?? tokens.frostEdge);
        if (refresh || !v.surface) v.surface = getComputedStyle(v.canvas).getPropertyValue('--glass-surface').trim() || tokens.surface;
        setVec3(u.surface, v.surface.startsWith('#') ? v.surface : tokens.surface);
        u.lensOn = lens.visible === false ? 0 : 1;
        u.fgHide = spec.fgUnderLens ?? 0;
        v.lensX = lens.x;
        v.lensY = lens.y;
        v.lensHx = lens.visible === false ? 0 : lens.hx * lens.stretchX;
        v.lensHy = lens.visible === false ? 0 : lens.hy * lens.stretchY;
        aimLight(v, spec);
        present(v);
        v.renders++;
        v.renderMs += performance.now() - t0;
    }
    let last = 0;
    function tick(now) {
        raf = 0;
        const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
        last = now;
        const mixTarget = pointer.active ? 1 : 0;
        const mixBefore = pointer.mix;
        pointer.mix = reducedMotion.matches ? mixTarget : pointer.mix + (mixTarget - pointer.mix) * Math.min(1, dt * 6);
        if (Math.abs(pointer.mix - mixTarget) < 0.002) pointer.mix = mixTarget;
        const relight = pointer.moved || pointer.mix !== mixBefore;
        pointer.moved = false;
        let running = pointer.mix !== mixTarget;
        for (const v of views){
            const spec = v.spec();
            const moving = spec.step?.(dt, reducedMotion.matches) ?? false;
            if (moving) running = true;
            if (!v.visible) continue;
            const lit = pointerLight(v, spec, dt, reducedMotion.matches);
            if (lit.moving) running = true;
            if (moving || v.dirty || spec.alwaysRender) {
                const refresh = v.dirty;
                v.dirty = false;
                render(v, refresh);
                if (spec.alwaysRender) running = true;
            } else if (relight && v.devW > 0) {
                const spec = v.spec();
                if (spec.cursorLight && aimLight(v, spec) || lit.changed) present(v);
            } else if (lit.changed && v.devW > 0) {
                present(v);
            }
        }
        if (running) raf = requestAnimationFrame(tick);
        else last = 0;
    }
    wake();
    return {
        async createView (canvas, spec) {
            const view = {
                canvas,
                ctx: canvas.getContext('2d', {
                    willReadFrequently: false
                }),
                spec,
                bgCanvas: makeLayer(),
                fgCanvas: makeLayer(),
                bgTex: null,
                fgTex: null,
                u: createUniforms(),
                devW: 0,
                devH: 0,
                dpr: 0,
                dirty: true,
                visible: true,
                surface: '',
                lensX: 0,
                lensY: 0,
                aim: 9999,
                lensHx: 0,
                lensHy: 0,
                light: {
                    glow: {
                        x: 0,
                        v: 0
                    },
                    x: 0,
                    y: 0,
                    press: false,
                    key: false
                },
                renders: 0,
                renderMs: 0
            };
            views.add(view);
            io.observe(canvas);
            resizeLayers(view, spec());
            wake();
            return {
                invalidate: ()=>{
                    view.dirty = true;
                    wake();
                },
                stats: ()=>({
                        renders: view.renders,
                        ms: view.renderMs
                    }),
                dispose: ()=>{
                    views.delete(view);
                    io.unobserve(canvas);
                    gl.deleteTexture(view.bgTex);
                    gl.deleteTexture(view.fgTex);
                }
            };
        }
    };
}
let runtime = null;
function getGlassRuntime() {
    runtime ??= createRuntime();
    return runtime;
}

      return { getGlassRuntime };
    })();
    return Object.assign({}, __tokens, __physics, __draw, __runtime);
  })();
  return Object.assign({}, __dom, __eng, __gather, __slider);
})();
