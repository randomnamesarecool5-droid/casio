// Same format as web/image.mjs. Pure Dart, so it can be tested without Flutter.
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:cryptography/cryptography.dart';

const chunkSize = 200000, maxChunks = 5, imageMark = '\u0000img';
const _bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
final _gcm = AesGcm.with256bits();

/// RGBA pixels to 1-bit black and white, row by row, in place.
Uint8List toMono(Uint8List px, int width) {
  for (var i = 0; i < px.length; i += 4) {
    final x = (i ~/ 4) % width, y = i ~/ 4 ~/ width, a = px[i + 3] / 255;
    final grey = (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) * a + 255 * (1 - a);
    px[i] = px[i + 1] = px[i + 2] = grey > (_bayer[(y % 4) * 4 + (x % 4)] + 0.5) * 16 ? 255 : 0;
    px[i + 3] = 255;
  }
  return px;
}

Future<(List<Uint8List>, Map<String, dynamic>)> lockImage(List<int> bytes, String id) async {
  final rnd = Random.secure();
  final key = List.generate(32, (_) => rnd.nextInt(256)), iv = List.generate(12, (_) => rnd.nextInt(256));
  final b = await _gcm.encrypt(bytes, secretKey: SecretKey(key), nonce: iv, aad: utf8.encode(id));
  final ct = Uint8List.fromList([...b.cipherText, ...b.mac.bytes]);
  final parts = [for (var i = 0; i < ct.length; i += chunkSize) ct.sublist(i, min(i + chunkSize, ct.length))];
  if (parts.length > maxChunks) throw StateError('Image too large');
  return (parts, <String, dynamic>{'key': key, 'iv': iv, 'n': parts.length});
}

Future<Uint8List> unlockImage(List<List<int>> parts, Map info, String id) async {
  if (parts.length != info['n']) throw StateError('Missing chunk');
  final ct = [for (final p in parts) ...p], end = ct.length - 16;
  final box = SecretBox(ct.sublist(0, end), nonce: List<int>.from(info['iv']), mac: Mac(ct.sublist(end)));
  return Uint8List.fromList(
    await _gcm.decrypt(box, secretKey: SecretKey(List<int>.from(info['key'])), aad: utf8.encode(id)),
  );
}
