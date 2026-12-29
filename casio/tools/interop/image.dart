import 'dart:convert';
import 'dart:io';

import '../../android_app/lib/image.dart';

Future<void> main() async {
  final j = jsonDecode(stdin.readLineSync()!) as Map<String, dynamic>;
  final parts = [for (final p in j['parts']) base64Decode(p)];
  final plain = await unlockImage(parts, j['info'], 'm1');
  final (out, info) = await lockImage(plain, 'm2');
  print(
    jsonEncode({'parts': out.map(base64Encode).toList(), 'info': info, 'mono': toMono(base64Decode(j['pixels']), 8)}),
  );
}
