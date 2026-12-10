import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = (f) => readFileSync(new URL(`../src/styles/${f}`, import.meta.url), 'utf8');

// Владелец 08.12.2026: «3д кнопки не эстетично» — залитые кнопки плоские, вариант «В» со стрелкой.
test('залитые кнопки плоские: без градиента и тени', () => {
    const gm = css('glass-modal.css');
    assert.match(gm, /--gm-btn: #1f8a5b;/);
    assert.doesNotMatch(gm, /--gm-btn: linear-gradient/);
    assert.doesNotMatch(gm, /--gm-btn-drop: (?!none)/);
    assert.match(gm, /:not\(\.no-arr\):not\(:disabled\)::after/);
    for (const f of ['liquid-glass.css', 'shifts.css']) {
        assert.doesNotMatch(css(f), /linear-gradient\(180deg, #3d926c/, f);
    }
});
