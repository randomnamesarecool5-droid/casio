import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:cloud_functions/cloud_functions.dart';
import 'package:cryptography/cryptography.dart';
import 'package:firebase_app_check/firebase_app_check.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'admin.dart';
import 'chats.dart';
import 'keypad.dart';
import 'main.dart';

const _store = FlutterSecureStorage(); // encrypted with an Android Keystore key
const _debugToken = String.fromEnvironment('APPCHECK_TOKEN');
bool _ready = false;

Future<void> connect() async {
  if (!_ready) {
    await Firebase.initializeApp();
    await FirebaseAppCheck.instance.activate(
      providerAndroid: kDebugMode
          ? AndroidDebugProvider(debugToken: _debugToken.isEmpty ? null : _debugToken)
          : const AndroidPlayIntegrityProvider(),
    );
    _ready = true;
  }
  await FirebaseAuth.instance.authStateChanges().first;
}

Future<Map<String, dynamic>> _call(String name, [Map<String, dynamic>? data]) async =>
    Map<String, dynamic>.from(
      (await FirebaseFunctions.instanceFor(region: 'us-central1').httpsCallable(name).call(data)).data as Map,
    );

Future<String> _pinHash(String pin, List<int> salt) async {
  final key = await Pbkdf2(
    macAlgorithm: Hmac.sha256(),
    iterations: 100000,
    bits: 256,
  ).deriveKeyFromPassword(password: pin, nonce: salt);
  return base64Encode(await key.extractBytes());
}

/// New X25519 and Ed25519 keys, saved on this phone. Returns the public halves.
Future<Map<String, String>> _remember(String pin, String? groupId) async {
  final box = await X25519().newKeyPair(), sig = await Ed25519().newKeyPair();
  final salt = List<int>.generate(16, (_) => Random.secure().nextInt(256));
  await _store.write(
    key: 'me',
    value: jsonEncode({
      'uid': FirebaseAuth.instance.currentUser!.uid,
      'salt': base64Encode(salt),
      'pin': await _pinHash(pin, salt),
      'box': base64Encode(await box.extractPrivateKeyBytes()),
      'sig': base64Encode(await sig.extractPrivateKeyBytes()),
      'groupId': groupId,
    }),
  );
  return {
    'box': base64Encode((await box.extractPublicKey()).bytes),
    'sig': base64Encode((await sig.extractPublicKey()).bytes),
  };
}

class Terminal extends StatefulWidget {
  const Terminal({super.key});
  @override
  State<Terminal> createState() => _TerminalState();
}

class _TerminalState extends State<Terminal> {
  final user = TextEditingController(),
      code = TextEditingController(),
      pin = TextEditingController(),
      password = TextEditingController(),
      answer = TextEditingController();
  String status = '';
  String? newCode;
  bool busy = false;
  int taps = 0;
  Timer? tapTimer;

  /// 6 taps: control screen. 7 taps: light or dark.
  void tapLogo() {
    taps++;
    tapTimer?.cancel();
    tapTimer = Timer(const Duration(milliseconds: 700), () async {
      final n = taps;
      taps = 0;
      if (n == 7) dark.value = !dark.value;
      if (n == 6 && mounted) {
        await connect();
        if (mounted) Navigator.push(context, garage(const Admin()));
      }
    });
  }

  Future<void> run(Future<String> Function() action) async {
    setState(() {
      busy = true;
      status = 'WORKING...';
    });
    String result;
    try {
      if (pin.text.length < 6) throw 'PIN: 6+ characters';
      await connect();
      result = await action();
    } catch (e) {
      result = 'FAILED: $e';
    }
    if (mounted) {
      setState(() {
        busy = false;
        status = result;
        pin.clear();
        code.clear();
        password.clear();
        answer.clear();
      });
    }
  }

  Future<void> enter() async {
    final me = jsonDecode((await _store.read(key: 'me'))!) as Map<String, dynamic>;
    if (mounted) await Navigator.push(context, MaterialPageRoute(builder: (_) => Chats(me)));
  }

  Future<FirebaseAuth> anon() async {
    final auth = FirebaseAuth.instance;
    if (auth.currentUser == null) await auth.signInAnonymously();
    return auth;
  }

  Future<String> signup() async {
    if (await _store.read(key: 'me') != null) throw 'This phone already holds an account';
    await anon();
    final r = await _call('signup', {'username': user.text, 'password': password.text, 'answer': answer.text});
    await _remember(pin.text, null);
    newCode = r['code'] as String;
    return 'ACCOUNT CREATED';
  }

  Future<String> login() async => signIn('login', {'username': user.text, 'password': password.text});

  Future<String> recoverAccount() async => signIn('recoverAccount', {
    'username': user.text,
    'password': password.text,
    'answer': answer.text,
    'code': code.text.trim(),
  });

  Future<String> signIn(String name, Map<String, dynamic> data) async {
    final auth = await anon();
    final r = await _call(name, data);
    await auth.signInWithCustomToken(r['token'] as String);
    await _call('rekey', await _remember(pin.text, null));
    if (r['code'] != null) {
      newCode = r['code'] as String;
    } else {
      enter();
    }
    return '';
  }

  Future<String> unlock() async {
    final saved = await _store.read(key: 'me');
    if (saved == null) throw 'No account on this phone';
    final me = jsonDecode(saved) as Map<String, dynamic>;
    if (await _pinHash(pin.text, base64Decode(me['salt'] as String)) != me['pin']) throw 'Wrong PIN';
    if (FirebaseAuth.instance.currentUser?.uid != me['uid']) throw 'Session ended. Log in again';
    enter();
    return '';
  }

  Widget field(TextEditingController c, String label, {bool hide = false}) => padField(context, c, label, hide: hide);

  Widget button(String label, Future<String> Function() action) => Padding(
    padding: const EdgeInsets.only(top: 8),
    child: OutlinedButton(onPressed: busy ? null : () => run(action), child: Text(label)),
  );

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('SECURE TERMINAL'),
      leading: IconButton(
        icon: const Icon(Icons.circle, color: Colors.red, size: 36),
        onPressed: () => Navigator.pop(context),
      ),
    ),
    body: ListView(
      padding: const EdgeInsets.all(16),
      children: [
        GestureDetector(onTap: tapLogo, child: Image.asset('assets/logo.png', height: 140)),
        if (newCode != null) ...[
          const Text('Save this recovery code. It is shown once.'),
          Text(newCode!, style: const TextStyle(fontSize: 32, fontFamily: 'monospace')),
          OutlinedButton(
            onPressed: () {
              setState(() => newCode = null);
              enter();
            },
            child: const Text('I SAVED IT'),
          ),
        ] else ...[
          const Text(
            'Messages are end-to-end encrypted. CASIO can see usernames and activity, and can delete accounts.',
          ),
          field(user, 'Username'),
          field(password, 'Password (new password if recovering)', hide: true),
          field(answer, 'Pet name (sign up and recovery)', hide: true),
          field(code, '9-digit recovery code (recovery only)'),
          field(pin, 'Device PIN (6+ characters)', hide: true),
          button('CREATE ACCOUNT', signup),
          button('LOG IN', login),
          button('FORGOT PASSWORD: RECOVER', recoverAccount),
          button('UNLOCK WITH PIN', unlock),
        ],
        Padding(padding: const EdgeInsets.only(top: 16), child: Text(status)),
      ],
    ),
  );
}
