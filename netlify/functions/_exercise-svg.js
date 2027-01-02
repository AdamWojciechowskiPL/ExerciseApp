// netlify/functions/_exercise-svg.js
'use strict';

/**
 * Animacja trafia wprost do strony, więc musi być poprawnym XML i zawierać wyłącznie elementy rysunkowe.
 * Style i klasy są zabronione: działałyby na całą aplikację, nie tylko na rysunek.
 * Wartości atrybutów sprawdzamy po zamianie encji, bo tak widzi je przeglądarka.
 */

const MAX_BYTES = 200 * 1024;
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
// Wielkość liter ma w XML znaczenie.
const ALLOWED_ELEMENTS = new Set([
    'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
    'text', 'tspan', 'textPath', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'marker', 'pattern', 'filter',
    'feBlend', 'feColorMatrix', 'feComponentTransfer', 'feComposite', 'feDropShadow', 'feFlood', 'feFuncA', 'feFuncB', 'feFuncG', 'feFuncR',
    'feGaussianBlur', 'feMerge', 'feMergeNode', 'feMorphology', 'feOffset',
    'animate', 'animateTransform', 'animateMotion', 'mpath', 'set'
]);
const ALLOWED_FUNCTIONS = new Set(['url', 'rotate', 'translate', 'scale', 'matrix', 'skewx', 'skewy', 'rgb', 'rgba', 'hsl', 'hsla']);
const TEXT_ONLY = new Set(['title', 'desc']);
const LEAKING_ATTRIBUTES = new Set(['style', 'class']);
const NOT_ANIMATABLE = /^(?:style|class|id|href|on.*)$/i;
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

// Tylko białe znaki z XML: \s w JavaScript obejmuje też np. twardą spację.
const SPACE = '[ \\t\\r\\n]';
const NAME = '[A-Za-z_][\\w.-]*(?::[A-Za-z_][\\w.-]*)?';
const TOKEN = new RegExp(`<!--([\\s\\S]*?)-->|<(/?)(${NAME})((?:${SPACE}+${NAME}${SPACE}*=${SPACE}*(?:"[^"<]*"|'[^'<]*'))*)${SPACE}*(/?)>|([^<]+)`, 'y');
const ATTRIBUTE = new RegExp(`(${NAME})${SPACE}*=${SPACE}*(?:"([^"]*)"|'([^']*)')`, 'g');

const MALFORMED = 'Kod SVG nie jest poprawnym XML';
const EXTERNAL = 'SVG nie może odwoływać się do zewnętrznych adresów.';

const isXmlCharacter = (code) => code === 9 || code === 10 || code === 13 || (code >= 32 && code < 0xD800) || (code > 0xDFFF && code < 0xFFFE) || (code > 0xFFFF && code <= 0x10FFFF);

/** Tekst po zamianie encji albo null, gdy któraś jest nieznana lub niedozwolona. */
function decode(text) {
    let isValid = true;
    const decoded = text.replace(/&(?:#(\d+)|#x([\da-fA-F]+)|(\w+));|&/g, (match, decimal, hex, name) => {
        if (name && Object.hasOwn(ENTITIES, name)) return ENTITIES[name];
        const code = decimal ? Number(decimal) : parseInt(hex, 16);
        if (isXmlCharacter(code)) return String.fromCodePoint(code);
        isValid = false;
        return match;
    });
    return isValid ? decoded : null;
}

function findValueProblem(name, value) {
    const localName = name.split(':').pop();
    if (/^on/i.test(localName)) return 'SVG nie może zawierać zdarzeń (atrybutów on…).';
    if (LEAKING_ATTRIBUTES.has(localName.toLowerCase())) return `Zamiast atrybutu ${localName} użyj fill, stroke i podobnych. Style działałyby na całą aplikację.`;
    if (localName.toLowerCase() === 'href') return value.startsWith('#') ? null : EXTERNAL;
    if (localName === 'attributeName' && NOT_ANIMATABLE.test(value.trim().split(':').pop())) return `Nie można animować atrybutu ${value.trim()}.`;
    if (name.startsWith('aria-')) return null;

    // Odwrotny ukośnik zaczyna w CSS zapis zakodowanego znaku, którym można ukryć url().
    if (/\\|:\/\/|^\s*\/\/|(?:javascript|data)\s*:/i.test(value)) return EXTERNAL;
    if (/url\s*\((?!\s*["']?#)/i.test(value)) return EXTERNAL;
    const functions = [...value.matchAll(/(?<![\w-])([\w-]+)\s*\(/g)].map((match) => match[1].toLowerCase());
    const unknown = functions.find((fn) => !ALLOWED_FUNCTIONS.has(fn));
    return unknown ? `Niedozwolona funkcja ${unknown}() w atrybucie ${name}.` : null;
}

/** Sprawdza atrybuty jednego elementu. prefixes: przedrostki zadeklarowane wyżej; ids: identyfikatory z całego pliku. */
function readAttributes(source, prefixes, ids) {
    const attributes = new Map();
    for (const [, name, double, single] of source.matchAll(ATTRIBUTE)) {
        if (attributes.has(name)) return { problem: `${MALFORMED}: powtórzony atrybut ${name}.` };
        const value = decode(double ?? single);
        if (value === null) return { problem: `${MALFORMED}: nieznana encja w atrybucie ${name}.` };
        attributes.set(name, value);
    }
    const declared = new Set(prefixes);
    for (const [name, value] of attributes) {
        if (name === 'xmlns' && value !== SVG_NAMESPACE) return { problem: 'Niedozwolona przestrzeń nazw w SVG.' };
        if (name.startsWith('xmlns:')) {
            if (!value) return { problem: `${MALFORMED}: pusta deklaracja ${name}.` };
            declared.add(name.slice(6));
        }
    }
    for (const [name, value] of attributes) {
        if (name === 'xmlns' || name.startsWith('xmlns:')) continue;
        const prefix = name.includes(':') ? name.split(':')[0] : null;
        if (prefix && prefix !== 'xml' && !declared.has(prefix)) return { problem: `${MALFORMED}: brak deklaracji xmlns:${prefix}.` };
        const problem = findValueProblem(name, value);
        if (problem) return { problem };
        if (name === 'id') {
            if (ids.has(value)) return { problem: `Powtórzony identyfikator w SVG: ${value}.` };
            ids.add(value);
        }
    }
    return { declared };
}

/** Zwraca komunikat błędu albo null. */
function findSvgProblem(svg) {
    const source = String(svg);
    if (Buffer.byteLength(source, 'utf8') > MAX_BYTES) return 'Animacja jest za duża (najwyżej 200 KB).';
    if (![...source].every((character) => isXmlCharacter(character.codePointAt(0)))) return `${MALFORMED}: niedozwolony znak sterujący.`;
    const content = source.replace(/^\uFEFF?<\?xml\s[^<>]*\?>/, '').trim();
    if (/<[!?](?!--)/.test(content)) return 'Usuń z kodu SVG deklaracje DOCTYPE, ENTITY i CDATA.';

    const openElements = [];
    const ids = new Set();
    let hasRoot = false;
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < content.length) {
        const position = TOKEN.lastIndex;
        const token = TOKEN.exec(content);
        if (!token) return `${MALFORMED}: błąd w pobliżu „${content.slice(position, position + 30)}”.`;
        const [, comment, closing, name, attributes, selfClosing, text] = token;
        const parent = openElements.at(-1);

        if (comment !== undefined) {
            // „<!-->” kończy komentarz w HTML, ale nie w XML; jego dalsza część stałaby się kodem strony.
            if (/[<>]|--|-$/.test(comment)) return 'Komentarz w SVG nie może zawierać znaków <, > ani --.';
        } else if (text !== undefined) {
            if (text.trim() && !parent) return 'To nie jest kompletny kod SVG.';
            if (text.includes(']]>') || decode(text) === null) return `${MALFORMED}: niedozwolony tekst lub encja.`;
        } else if (closing) {
            if (attributes || selfClosing || parent?.name !== name) return `${MALFORMED}: nieoczekiwane </${name}>.`;
            openElements.pop();
        } else {
            if (!ALLOWED_ELEMENTS.has(name)) return `Niedozwolony element w SVG: ${name}.`;
            if (!parent && (hasRoot || name !== 'svg')) return 'Kod musi zawierać dokładnie jeden element główny <svg>.';
            // Przeglądarka czyta wnętrze title i desc jak zwykły HTML.
            if (parent && TEXT_ONLY.has(parent.name)) return `Element ${parent.name} może zawierać tylko tekst.`;
            hasRoot = true;
            const { problem, declared } = readAttributes(attributes, parent?.prefixes || [], ids);
            if (problem) return problem;
            if (!selfClosing) openElements.push({ name, prefixes: declared });
        }
    }
    if (openElements.length > 0) return `${MALFORMED}: brakuje </${openElements.at(-1).name}>.`;
    return hasRoot ? null : 'To nie jest kompletny kod SVG.';
}

module.exports = { findSvgProblem };
