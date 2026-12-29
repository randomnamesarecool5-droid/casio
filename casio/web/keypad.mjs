// On touch screens, replaces the phone keyboard with our own.
export function keypad() {
  if (!matchMedia('(pointer: coarse)').matches) return;
  const pad = Object.assign(document.createElement('div'), { id: 'pad', hidden: true });
  let target, upper = false;
  const draw = () => pad.replaceChildren(...['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', '.,?!-_@#'].map(row => line([...row].map(c => upper ? c.toUpperCase() : c))), line(['⇧', 'SPACE', '⌫', 'OK']));
  const line = keys => {
    const row = document.createElement('div');
    row.append(...keys.map(k => Object.assign(document.createElement('button'), { textContent: k, onclick: e => {
      e.stopPropagation();
      if (k === '⇧') { upper = !upper; return draw(); }
      if (k === 'OK') return pad.hidden = true;
      const v = target.value;
      target.value = k === '⌫' ? v.slice(0, -1) : (v + (k === 'SPACE' ? ' ' : k)).slice(0, target.maxLength > 0 ? target.maxLength : 2000);
    } })));
    return row;
  };
  draw(); document.body.append(pad);
  for (const i of document.querySelectorAll('input:not([type=file])')) {
    i.readOnly = true; i.inputMode = 'none';
    i.addEventListener('click', () => { target = i; pad.hidden = false; });
  }
  return () => { pad.hidden = true; };
}
