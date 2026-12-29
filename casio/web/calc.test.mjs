import test from 'node:test';
import assert from 'node:assert/strict';
import { start, press } from './calc.mjs';
const run = keys => [...keys].reduce(press, start()).shown;
test('arithmetic', () => {
  assert.equal(run('2+3*4='), '20');
  assert.equal(run('.1+.2='), '0.3');
  assert.equal(run('1/0='), 'ERROR');
  assert.equal(run('50%'), '0.5');
  assert.equal(run('12⌫='), '1');
});
