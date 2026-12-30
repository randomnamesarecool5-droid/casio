import 'dart:convert';

import 'package:cryptography/cryptography.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:local_auth/local_auth.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

class Admin extends StatefulWidget {
  const Admin({super.key});
  @override
  State<Admin> createState() => _AdminState();
}

class _AdminState extends State<Admin> {
  final email = TextEditingController(), password = TextEditingController();
  final code = TextEditingController(), confirm = TextEditingController();
  final alert = TextEditingController(), limit = TextEditingController();
  List users = [];
  bool inside = false, sent = false;
  final otp = TextEditingController();
  String status = '';

  Future<void> run(Future<void> Function() f) async {
    var result = 'DONE';
    try {
      await f();
    } catch (e) {
      result = '$e';
    }
    if (mounted) setState(() => status = result);
  }

  Future<dynamic> call(String name, [Map<String, dynamic>? data]) async =>
      (await FirebaseFunctions.instanceFor(region: 'us-central1').httpsCallable(name).call(data)).data;

  Future<void> load() async {
    users = (await call('adminList'))['users'] as List;
    inside = true;
  }

  Future<void> signIn() async {
    await FirebaseAuth.instance.signInWithEmailAndPassword(email: email.text.trim(), password: password.text);
    password.clear();
    await call('adminStart');
    sent = true;
  }

  Future<void> verify() async {
    final touched = await LocalAuthentication().authenticate(localizedReason: 'Confirm it is you', biometricOnly: true);
    if (!touched) throw 'Fingerprint not confirmed';
    const store = FlutterSecureStorage();
    var seed = await store.read(key: 'adminSeed');
    if (seed == null) {
      seed = base64Encode(await (await Ed25519().newKeyPair()).extractPrivateKeyBytes());
      await store.write(key: 'adminSeed', value: seed);
    }
    final pair = await Ed25519().newKeyPairFromSeed(base64Decode(seed));
    final code = otp.text.trim();
    final signature = await Ed25519().sign(utf8.encode('casio-admin:$code'), keyPair: pair);
    await call('adminVerify', {
      'otp': code,
      'publicKey': base64Encode((await pair.extractPublicKey()).bytes),
      'signature': base64Encode(signature.bytes),
    });
    await load();
  }

  Widget button(String label, Future<void> Function() f) => OutlinedButton(onPressed: () => run(f), child: Text(label));

  Widget field(TextEditingController c, String label, {bool hide = false}) => TextField(
    controller: c,
    obscureText: hide,
    autocorrect: false,
    decoration: InputDecoration(labelText: label),
  );

  @override
  void dispose() {
    if (inside) FirebaseAuth.instance.signOut();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('CASIO')),
    body: ListView(
      padding: const EdgeInsets.all(16),
      children: [
        if (sent && !inside) ...[field(otp, 'Code from email'), button('VERIFY WITH FINGERPRINT', verify)],
        if (!inside) ...[
          field(email, 'Email'),
          field(password, 'Password', hide: true),
          button('LOG IN', signIn),
          button('SET PASSWORD BY EMAIL', () => FirebaseAuth.instance.sendPasswordResetEmail(email: email.text.trim())),
        ] else ...[
          button('SHUT APP DOWN', () => call('adminSet', {'off': true, 'action': 'off'})),
          button('BRING APP BACK', () => call('adminSet', {'off': false, 'action': 'on'})),
          field(code, 'New entry code, ending in ='),
          button('CHANGE ENTRY CODE', () => call('adminSet', {'code': code.text.trim(), 'action': 'code'})),
          field(alert, 'Message to all users'),
          button('SEND ALERT', () => call('adminAlert', {'text': alert.text.trim(), 'action': 'alert'})),
          field(limit, 'Members per chat (2-17)'),
          button('SET LIMIT', () => call('adminSet', {'maxMembers': int.tryParse(limit.text), 'action': 'limit'})),
          field(confirm, 'Deletion code', hide: true),
          button('REFRESH', load),
          for (final u in users)
            ListTile(
              title: Text('${u['username']}'),
              subtitle: Text('chat: ${u['groupId'] ?? '-'}\nlast active: ${u['lastActive'] ?? '-'}'),
              trailing: const Icon(Icons.delete),
              onLongPress: () => run(() async {
                await call('adminDelete', {'uid': u['uid'], 'confirm': confirm.text, 'action': 'delete'});
                await load();
              }),
            ),
          const Text('Hold an account to delete it.'),
        ],
        Text(status),
      ],
    ),
  );
}
