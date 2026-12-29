// Opens a web-sealed message, then seals a reply for the web to open.
import 'dart:convert';
import 'dart:io';

import '../../android_app/lib/envelope.dart';

Future<void> main() async {
  final j = jsonDecode(stdin.readLineSync()!) as Map<String, dynamic>;
  List<int> b(String k) => base64Decode(j[k]);
  final m = j['message'] as Map<String, dynamic>;
  final got = utf8.decode(await open(m, 'dart', b('box'), b('webSig')));
  var tamperRejected = false;
  try {
    await open({...m, 'expiresAt': (m['expiresAt'] as int) + 1}, 'dart', b('box'), b('webSig'));
  } catch (_) {
    tamperRejected = true;
  }
  final reply = await seal(
    {'id': 'm2', 'groupId': 'g', 'senderId': 'dart', 'expiresAt': m['expiresAt']},
    utf8.encode('from android ✓'),
    b('sig'),
    {'web': b('webBox')},
  );
  print(jsonEncode({'got': got, 'tamperRejected': tamperRejected, 'reply': reply}));
}
