// netlify/functions/_exercise-svg.js
'use strict';

/** Animacja trafia wprost do strony, więc przechodzą tylko elementy rysunkowe, bez skryptów i odwołań na zewnątrz. */

const MAX_BYTES = 200 * 1024;
const ALLOWED_ELEMENTS = new Set([
    'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc', 'style', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
    'text', 'tspan', 'textpath', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'marker', 'pattern', 'filter',
    'animate', 'animatetransform', 'animatemotion', 'mpath', 'set'
]);
const isAllowedElement = (name) => ALLOWED_ELEMENTS.has(name) || /^fe[a-z]+$/.test(name);

/** Zwraca komunikat błędu albo null. */
function findSvgProblem(svg) {
    const source = String(svg);
    if (Buffer.byteLength(source, 'utf8') > MAX_BYTES) return 'Animacja jest za duża (najwyżej 200 KB).';

    const content = source.replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*<\?xml[^>]*\?>/, '').trim();
    if (!/^<svg[\s>]/i.test(content) || !/<\/svg>$/i.test(content)) return 'To nie jest kompletny kod SVG.';
    if (/<[!?]/.test(content)) return 'Usuń z kodu SVG deklaracje DOCTYPE, ENTITY i CDATA.';

    const forbidden = [...content.matchAll(/<\/?\s*([a-z][\w:.-]*)/gi)].map((match) => match[1]).find((name) => !isAllowedElement(name.toLowerCase()));
    if (forbidden) return `Niedozwolony element w SVG: ${forbidden}.`;
    if (/[\s"'/]on[a-z]+\s*=/i.test(content)) return 'SVG nie może zawierać zdarzeń (atrybutów on…).';

    const hrefs = [...content.matchAll(/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*))/gi)].map((match) => match[1] ?? match[2] ?? match[3]);
    const hasExternalLink = hrefs.some((href) => !href.trim().startsWith('#'))
        || /url\(\s*(?!["']?\s*#)/i.test(content.replace(/&(?:quot|apos);/gi, '"'))
        || /@import|attributeName\s*=\s*["']?\s*(?:xlink:)?href/i.test(content);
    return hasExternalLink ? 'SVG nie może odwoływać się do zewnętrznych adresów.' : null;
}

module.exports = { findSvgProblem };
