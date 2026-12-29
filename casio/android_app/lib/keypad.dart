import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// A text field that never opens the phone's keyboard, so keyboard apps see nothing.
Widget padField(BuildContext context, TextEditingController c, String label, {bool hide = false}) => TextField(
  controller: c,
  readOnly: true,
  obscureText: hide,
  decoration: InputDecoration(labelText: label),
  onTap: () => showModalBottomSheet(context: context, builder: (_) => KeyPad(c, hide)),
);

class KeyPad extends StatefulWidget {
  const KeyPad(this.c, this.hide, {super.key});
  final TextEditingController c;
  final bool hide;
  @override
  State<KeyPad> createState() => _KeyPadState();
}

class _KeyPadState extends State<KeyPad> {
  bool upper = false, symbols = false;

  Widget key(String label, VoidCallback tap) => Expanded(
    child: InkWell(
      onTap: () => setState(tap),
      child: SizedBox(
        height: 44,
        child: Center(child: Text(label, style: const TextStyle(fontSize: 18))),
      ),
    ),
  );

  void add(String s) {
    if (widget.c.text.length < 2000) widget.c.text += s;
  }

  @override
  Widget build(BuildContext context) {
    final rows = symbols
        ? ['1234567890', '-_@#&*+=/%', '.,?!:;\'"()']
        : ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
    final t = widget.c.text;
    return SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Padding(padding: const EdgeInsets.all(8), child: Text(widget.hide ? '•' * t.length : t, maxLines: 2)),
          for (final row in rows)
            Row(
              children: [
                for (final ch in row.split(''))
                  key(upper ? ch.toUpperCase() : ch, () => add(upper ? ch.toUpperCase() : ch)),
              ],
            ),
          Row(
            children: [
              key('⇧', () => upper = !upper),
              key(symbols ? 'abc' : '#+=', () => symbols = !symbols),
              key('SPACE', () => add(' ')),
              key('PASTE', () async {
                final data = await Clipboard.getData('text/plain');
                if (mounted) setState(() => add(data?.text ?? ''));
              }),
              key('⌫', () {
                if (t.isNotEmpty) widget.c.text = String.fromCharCodes(t.runes.toList()..removeLast());
              }),
              key('OK', () => Navigator.pop(context)),
            ],
          ),
        ],
      ),
    );
  }
}
