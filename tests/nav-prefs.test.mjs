import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const code = readFileSync(new URL('../src/hooks/useNavPrefs.js', import.meta.url), 'utf8');

// Владелец 08.12.2026: «меню всегда снизу, хотя каждый раз меняю на боковую». Флаг
// skipSaveRef пропускал запись в базу после каждого снимка — место меню оставалось
// только на компьютере, а при входе база возвращала старое.
test('место меню всегда пишется в базу', () => {
    assert.doesNotMatch(code, /skipSaveRef/);
    const save = code.slice(code.indexOf('const save'));
    assert.match(save, /setDoc\(fsDocRef\(userId\), \{ navPrefs: next \}/);
    assert.doesNotMatch(save, /if \(userId && !/);
});
