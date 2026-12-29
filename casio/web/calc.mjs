export const start = () => ({ shown: '0', acc: null, op: null, fresh: true });
const ops = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => a / b };
const fmt = n => Number.isFinite(n) ? String(Number(n.toPrecision(10))) : 'ERROR';
export function press(s, k) {
  if (k === 'C' || s.shown === 'ERROR') s = start();
  if (k === 'C') return s;
  if (/^[0-9.]$/.test(k)) {
    const cur = s.fresh ? '' : s.shown;
    if ((k === '.' && cur.includes('.')) || cur.length >= 12) return s;
    return { ...s, shown: k === '.' ? (cur || '0') + '.' : (cur === '0' ? '' : cur) + k, fresh: false };
  }
  if (k === '⌫') return s.fresh ? s : { ...s, shown: s.shown.slice(0, -1) || '0' };
  if (k === '%') return { ...s, shown: fmt(Number(s.shown) / 100), fresh: false };
  const value = s.op && !s.fresh ? fmt(ops[s.op](s.acc, Number(s.shown))) : s.shown;
  return { shown: value, acc: Number(value), op: k === '=' ? null : k, fresh: true };
}
