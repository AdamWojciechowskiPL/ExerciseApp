'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const SKIPPED_DIRS = new Set(['node_modules', 'netlify', 'tests', '.git', '.netlify']);

function frontendFiles(dir = '.') {
    return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) ? [] : frontendFiles(file);
        return file.endsWith('.js') ? [file] : [];
    });
}

test('każda metoda wywoływana na dataStore istnieje w którymś store', () => {
    const stores = frontendFiles().filter((file) => /Store\.js$/.test(file)).map(read).join('\n');
    const missing = [];

    for (const file of frontendFiles()) {
        for (const [, name] of read(file).matchAll(/(?<![\w/])dataStore\.(\w+)/g)) {
            const defined = name === 'callAPI' || new RegExp(`^\\s*(async\\s+)?${name}\\s*[(:]`, 'm').test(stores);
            if (!defined) missing.push(`${file}: dataStore.${name}`);
        }
    }

    assert.deepEqual(missing, []);
});

test('frontend nie usuwa dawnych danych lokalnych, których nie potrafi przenieść na konto', () => {
    const offenders = frontendFiles().filter((file) => /removeItem\(\s*['"]trainingApp(Progress|Settings)['"]/.test(read(file)));
    assert.deepEqual(offenders, []);
});
