import test from 'node:test';
import assert from 'node:assert/strict';
import { decideLite, isJanky, isWeakPc } from '../src/utils/liteMode.js';

test('слабый ПК: мало ядер или памяти; неизвестные значения слабостью не считаем', () => {
  assert.equal(isWeakPc({ cores: 2, memory: 8 }), true);
  assert.equal(isWeakPc({ cores: 8, memory: 4 }), true);
  assert.equal(isWeakPc({ cores: 8, memory: 8 }), false);
  assert.equal(isWeakPc({}), false);
});
test('ручной выбор сильнее автомата', () => {
  assert.equal(decideLite({ manual: '0', auto: '1', cores: 2 }), false);
  assert.equal(decideLite({ manual: '1', cores: 16, memory: 8 }), true);
  assert.equal(decideLite({ manual: null, auto: '1', cores: 16, memory: 8 }), true);
});
test('рывки — это доля длинных кадров, а не один запнувшийся', () => {
  assert.equal(isJanky(Array(120).fill(16.7)), false);
  assert.equal(isJanky([...Array(119).fill(16.7), 900]), false);
  assert.equal(isJanky([...Array(80).fill(16.7), ...Array(40).fill(70)]), true);
  assert.equal(isJanky([70, 70]), false, 'мало кадров — не судим');
});
