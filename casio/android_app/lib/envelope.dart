// Same wire format as crypto/envelope.mjs. Pure Dart, so it can be tested without Flutter.
import 'dart:convert';
import 'dart:math';

import 'package:cryptography/cryptography.dart';

final _gcm = AesGcm.with256bits(), _x = X25519(), _ed = Ed25519();
List<int> _rand(int n) => List.generate(n, (_) => Random.secure().nextInt(256));
String _header(Map m) => jsonEncode([1, m['id'], m['groupId'], m['senderId'], m['expiresAt']]);
List<int> _signed(Map m) {
  final keys = m['keys'] as Map, ids = keys.keys.cast<String>().toList()..sort();
  return utf8.encode(
    jsonEncode([
      _header(m),
      m['iv'],
      m['ct'],
      [
        for (final k in ids) [k, keys[k]['eph'], keys[k]['iv'], keys[k]['dek']],
      ],
    ]),
  );
}

Future<String> _encrypt(List<int> data, SecretKey key, List<int> iv, String aad) async {
  final b = await _gcm.encrypt(data, secretKey: key, nonce: iv, aad: utf8.encode(aad));
  return base64Encode([...b.cipherText, ...b.mac.bytes]); // WebCrypto appends the tag
}

Future<List<int>> _decrypt(String data, SecretKey key, String iv, String aad) {
  final b = base64Decode(data), end = b.length - 16;
  return _gcm.decrypt(
    SecretBox(b.sublist(0, end), nonce: base64Decode(iv), mac: Mac(b.sublist(end))),
    secretKey: key,
    aad: utf8.encode(aad),
  );
}

Future<SecretKey> _kek(KeyPair mine, List<int> theirs, List<int> ephPub, List<int> recipPub) async {
  final shared = await _x.sharedSecretKey(
    keyPair: mine,
    remotePublicKey: SimplePublicKey(theirs, type: KeyPairType.x25519),
  );
  return Hkdf(
    hmac: Hmac.sha256(),
    outputLength: 32,
  ).deriveKey(secretKey: shared, nonce: [...ephPub, ...recipPub], info: utf8.encode('casio/wrap/v1'));
}

/// recipients: id -> raw X25519 public key. sigSeed: sender's Ed25519 private bytes.
Future<Map<String, dynamic>> seal(
  Map<String, dynamic> meta,
  List<int> plain,
  List<int> sigSeed,
  Map<String, List<int>> recipients,
) async {
  final dek = _rand(32), iv = _rand(12), aad = _header(meta), keys = <String, dynamic>{};
  final ct = await _encrypt(plain, SecretKey(dek), iv, aad);
  for (final r in recipients.entries) {
    final eph = await _x.newKeyPair(), ephPub = (await eph.extractPublicKey()).bytes, wiv = _rand(12);
    final k = await _kek(eph, r.value, ephPub, r.value);
    keys[r.key] = {
      'eph': base64Encode(ephPub),
      'iv': base64Encode(wiv),
      'dek': await _encrypt(dek, k, wiv, aad + r.key),
    };
  }
  final m = <String, dynamic>{...meta, 'iv': base64Encode(iv), 'ct': ct, 'keys': keys};
  final sig = await _ed.sign(_signed(m), keyPair: await _ed.newKeyPairFromSeed(sigSeed));
  return m..['sig'] = base64Encode(sig.bytes);
}

/// senderPub must come from the member directory, never from the message.
Future<List<int>> open(Map m, String myId, List<int> boxSeed, List<int> senderPub) async {
  if (DateTime.now().millisecondsSinceEpoch >= (m['expiresAt'] as int)) throw StateError('expired');
  final ok = await _ed.verify(
    _signed(m),
    signature: Signature(base64Decode(m['sig']), publicKey: SimplePublicKey(senderPub, type: KeyPairType.ed25519)),
  );
  if (!ok) throw StateError('bad signature');
  final e = (m['keys'] as Map)[myId];
  if (e == null) throw StateError('not a recipient');
  final me = await _x.newKeyPairFromSeed(boxSeed), ephPub = base64Decode(e['eph']), aad = _header(m);
  final k = await _kek(me, ephPub, ephPub, (await me.extractPublicKey()).bytes);
  final dek = await _decrypt(e['dek'], k, e['iv'], aad + myId);
  return _decrypt(m['ct'], SecretKey(dek), m['iv'], aad);
}
