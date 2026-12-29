import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';

import 'admin.dart';
import 'terminal.dart';

var accessCode = '789+789='; // disguise only, not a security control
bool appOff = false;
final dark = ValueNotifier(true);
const amber = Color(0xFFFFAB3D), lcd = Color(0xFF9DFF8A);

void main() => runApp(
  ValueListenableBuilder(
    valueListenable: dark,
    builder: (_, isDark, unused) => MaterialApp(
      title: 'Calculator',
      theme: isDark ? ThemeData.dark() : ThemeData.light(),
      home: const Calculator(),
    ),
  ),
);

/// Two doors slide apart from the middle.
Route garage(Widget page) => PageRouteBuilder(
  transitionDuration: const Duration(milliseconds: 1600),
  pageBuilder: (context, a, b) => page,
  transitionsBuilder: (context, a, b, child) => Stack(
    children: [
      child,
      if (a.value < 1)
        for (final side in [-1.0, 1.0])
          Align(
            alignment: Alignment(side, 0),
            child: FractionalTranslation(
              translation: Offset(side * a.value, 0),
              child: FractionallySizedBox(
                widthFactor: 0.5,
                heightFactor: 1,
                child: const ColoredBox(
                  color: Colors.black,
                  child: Center(child: CircularProgressIndicator()),
                ),
              ),
            ),
          ),
    ],
  ),
);

class Calculator extends StatefulWidget {
  const Calculator({super.key});
  @override
  State<Calculator> createState() => _CalculatorState();
}

class _CalculatorState extends State<Calculator> {
  String shown = '0', typed = '';
  String? op;
  double acc = 0;
  bool fresh = true;
  int taps = 0;

  StreamSubscription? config;

  @override
  void initState() {
    super.initState();
    watch();
  }

  Future<void> watch() async {
    try {
      await connect();
      config = FirebaseFirestore.instance.doc('config/app').snapshots().listen((d) {
        appOff = d.data()?['off'] == true;
        accessCode = d.data()?['code'] ?? '789+789=';
      });
    } catch (_) {} // offline: stays a calculator with the default code
  }

  @override
  void dispose() {
    config?.cancel();
    super.dispose();
  }

  void press(String k) {
    typed += k;
    if (!appOff && typed.endsWith(accessCode)) {
      setState(reset);
      Navigator.push(context, garage(const Terminal()));
      return;
    }
    setState(() {
      if (k == 'C' || shown == 'ERROR') reset();
      if (k == 'C') return;
      if ('0123456789.'.contains(k)) {
        final cur = fresh ? '' : shown;
        if ((k == '.' && cur.contains('.')) || cur.length >= 12) return;
        shown = k == '.' ? '${cur.isEmpty ? '0' : cur}.' : '${cur == '0' ? '' : cur}$k';
        fresh = false;
      } else if (k == '⌫') {
        if (!fresh) shown = shown.length > 1 ? shown.substring(0, shown.length - 1) : '0';
      } else if (k == '%') {
        shown = format(double.parse(shown) / 100);
        fresh = false;
      } else {
        var v = double.parse(shown);
        if (op != null && !fresh) {
          v = switch (op) {
            '+' => acc + v,
            '-' => acc - v,
            '*' => acc * v,
            _ => acc / v,
          };
          shown = format(v);
        }
        acc = double.tryParse(shown) ?? 0;
        op = k == '=' ? null : k;
        fresh = true;
      }
    });
  }

  void reset() {
    shown = '0';
    typed = '';
    op = null;
    acc = 0;
    fresh = true;
  }

  String format(double n) =>
      !n.isFinite ? 'ERROR' : double.parse(n.toStringAsPrecision(10)).toString().replaceAll(RegExp(r'\.0$'), '');

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          children: [
            // While the app is shut down, six taps here reach the way back in.
            GestureDetector(
              onTap: () {
                if (appOff && ++taps == 6) {
                  taps = 0;
                  Navigator.push(context, garage(const Admin()));
                }
              },
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.all(16),
                color: const Color(0xFF132016),
                child: Text(
                  shown,
                  textAlign: TextAlign.right,
                  style: const TextStyle(color: lcd, fontSize: 40, fontFamily: 'monospace'),
                ),
              ),
            ),
            const SizedBox(height: 12),
            Expanded(
              child: GridView.count(
                crossAxisCount: 4,
                mainAxisSpacing: 8,
                crossAxisSpacing: 8,
                children: [
                  for (final k in [
                    'C',
                    '⌫',
                    '%',
                    '/',
                    '7',
                    '8',
                    '9',
                    '*',
                    '4',
                    '5',
                    '6',
                    '-',
                    '1',
                    '2',
                    '3',
                    '+',
                    '0',
                    '.',
                    '=',
                  ])
                    OutlinedButton(
                      onPressed: () => press(k),
                      child: Text(k, style: const TextStyle(color: amber, fontSize: 22)),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    ),
  );
}
