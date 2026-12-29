import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:cryptography/cryptography.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:image_picker/image_picker.dart';

import 'envelope.dart';
import 'image.dart';
import 'keypad.dart';

class Chat extends StatefulWidget {
  const Chat(this.me, {super.key});
  final Map<String, dynamic> me;
  @override
  State<Chat> createState() => _ChatState();
}

class _ChatState extends State<Chat> {
  final input = TextEditingController(), member = TextEditingController();
  StreamSubscription? sub;
  Timer? timer;
  List<Map<String, dynamic>> docs = [];
  List<(String, Uint8List?, bool)> lines = [];
  final images = <String, Uint8List>{};
  String status = '';

  FirebaseFirestore get db => FirebaseFirestore.instance;
  Map<String, dynamic> get me => widget.me;

  @override
  void initState() {
    super.initState();
    listen();
  }

  @override
  void dispose() {
    sub?.cancel();
    timer?.cancel();
    images.clear();
    PaintingBinding.instance.imageCache.clear();
    PaintingBinding.instance.imageCache.clearLiveImages();
    super.dispose();
  }

  void show(Object e) {
    if (mounted) setState(() => status = '$e');
  }

  void listen() {
    sub = db
        .collection('messages')
        .where('groupId', isEqualTo: me['groupId'])
        .where('expiresAt', isGreaterThan: Timestamp.fromDate(DateTime.now().add(const Duration(minutes: 1))))
        .orderBy('expiresAt')
        .snapshots()
        .listen((s) {
          docs = s.docs.map((d) => d.data()).toList();
          render();
        }, onError: show);
    timer = Timer.periodic(const Duration(seconds: 15), (_) => render());
  }

  Future<Map<String, dynamic>> keysOf(String uid) async =>
      (await db.doc('groups/${me['groupId']}/members/$uid').get()).data()!;

  Future<void> render() async {
    final out = <(String, Uint8List?, bool)>[];
    for (final d in docs) {
      final expires = (d['expiresAt'] as Timestamp).millisecondsSinceEpoch;
      if (expires <= DateTime.now().millisecondsSinceEpoch) {
        images.remove(d['id']);
        continue;
      }
      try {
        final sender = await keysOf(d['senderId']);
        final body = utf8.decode(
          await open({...d, 'expiresAt': expires}, me['uid'], base64Decode(me['box']), base64Decode(sender['sig'])),
        );
        if (!body.startsWith(imageMark)) {
          out.add(('${sender['username']}\n$body', null, d['senderId'] == me['uid']));
          continue;
        }
        if (!images.containsKey(d['id'])) {
          final info = jsonDecode(body.substring(imageMark.length)) as Map;
          final parts = <List<int>>[];
          for (var i = 0; i < (info['n'] as int) && i < maxChunks; i++) {
            final chunk = await db.doc('imageChunks/${d['id']}_$i').get();
            parts.add((chunk.data()!['data'] as Blob).bytes);
          }
          final png = await unlockImage(parts, info, d['id']);
          if (!mounted) return;
          images[d['id']] = png;
        }
        out.add(('${sender['username']}', images[d['id']], d['senderId'] == me['uid']));
      } catch (_) {
        out.add(('[unreadable]', null, false));
      }
    }
    if (mounted) setState(() => lines = out);
  }

  /// Empty target means leave. The server only lets the owner remove others.
  Future<void> leave() async {
    final target = member.text.trim();
    try {
      await FirebaseFunctions.instance.httpsCallable('removeMember').call({'chatId': me['groupId'], 'target': target});
      member.clear();
      if (target.isNotEmpty && target != me['uid']) return show('Member removed');
      if (mounted) Navigator.pop(context);
    } catch (e) {
      show(e);
    }
  }

  Future<void> newRecoveryCode() async {
    try {
      final r = await FirebaseFunctions.instance.httpsCallable('regenerate').call();
      if (!mounted) return;
      await showDialog(
        context: context,
        barrierDismissible: false,
        builder: (c) => AlertDialog(
          title: const Text('New recovery code. Shown once.'),
          content: Text('${(r.data as Map)['code']}', style: const TextStyle(fontSize: 32)),
          actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('I SAVED IT'))],
        ),
      );
    } catch (e) {
      show(e);
    }
  }

  Future<void> post(List<int> bytes, DocumentReference<Map<String, dynamic>> ref, int expiresAt) async {
    final to = <String, List<int>>{};
    final group = (await db.doc('groups/${me['groupId']}').get()).data()!;
    for (final id in List<String>.from(group['members'])) {
      to[id] = base64Decode((await keysOf(id))['box']);
    }
    final m = await seal(
      {'id': ref.id, 'groupId': me['groupId'], 'senderId': me['uid'], 'expiresAt': expiresAt},
      bytes,
      base64Decode(me['sig']),
      to,
    );
    await ref.set({...m, 'expiresAt': Timestamp.fromMillisecondsSinceEpoch(expiresAt)});
  }

  int expiry() => DateTime.now().millisecondsSinceEpoch + 86100000;

  Future<void> send() async {
    final body = input.text.trim();
    if (body.isEmpty) return;
    try {
      await post(utf8.encode(body), db.collection('messages').doc(), expiry());
      input.clear();
    } catch (e) {
      show(e);
    }
  }

  Future<void> sendImage() async {
    try {
      // The system photo picker needs no storage permission.
      final file = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 480, maxHeight: 480);
      if (file == null || !mounted) return;
      show('Sending image...');
      final codec = await ui.instantiateImageCodec(await file.readAsBytes());
      final frame = (await codec.getNextFrame()).image;
      if (frame.width > 480 || frame.height > 480) throw 'Image was not resized';
      final raw = (await frame.toByteData(format: ui.ImageByteFormat.rawStraightRgba))!;
      final buffer = await ui.ImmutableBuffer.fromUint8List(toMono(raw.buffer.asUint8List(), frame.width));
      final mono = await ui.ImageDescriptor.raw(
        buffer,
        width: frame.width,
        height: frame.height,
        pixelFormat: ui.PixelFormat.rgba8888,
      ).instantiateCodec();
      final png = (await (await mono.getNextFrame()).image.toByteData(format: ui.ImageByteFormat.png))!;
      final ref = db.collection('messages').doc(), expiresAt = expiry();
      final (parts, info) = await lockImage(png.buffer.asUint8List(), ref.id);
      for (var i = 0; i < parts.length; i++) {
        await db.doc('imageChunks/${ref.id}_$i').set({
          'groupId': me['groupId'],
          'senderId': me['uid'],
          'messageId': ref.id,
          'expiresAt': Timestamp.fromMillisecondsSinceEpoch(expiresAt),
          'data': Blob(parts[i]),
        });
      }
      await post(utf8.encode('$imageMark${jsonEncode(info)}'), ref, expiresAt);
      show('');
    } catch (e) {
      show(e);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text('${me['title']}'),
      leading: IconButton(
        icon: const Icon(Icons.circle, color: Colors.red, size: 36),
        onPressed: () => Navigator.popUntil(context, (r) => r.isFirst),
      ),
    ),
    body: SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          children: [
            StreamBuilder(
              stream: db.doc('config/alert').snapshots(),
              builder: (context, s) {
                final a = s.data?.data();
                if (a == null || (a['expiresAt'] as Timestamp).toDate().isBefore(DateTime.now())) {
                  return const SizedBox.shrink();
                }
                return Card(
                  color: Colors.amber.shade900,
                  child: ListTile(title: Text('CASIO: ${a['text']}')),
                );
              },
            ),
            if (status.isNotEmpty) Text(status),
            ...[
              Expanded(
                child: ListView(
                  children: [
                    for (final (text, image, mine) in lines)
                      Align(
                        alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
                        child: Card(
                          color: mine ? const Color(0xFF1F4D36) : const Color(0xFF242424),
                          child: Padding(
                            padding: const EdgeInsets.all(8),
                            child: Column(
                              children: [
                                SelectableText(text, style: const TextStyle(color: Colors.white)),
                                if (image != null) Image.memory(image, filterQuality: FilterQuality.none),
                              ],
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              Row(
                children: [
                  Expanded(child: padField(context, member, 'Member ID (empty = me)')),
                  TextButton(onPressed: leave, child: const Text('LEAVE / REMOVE')),
                ],
              ),
              TextButton(onPressed: newRecoveryCode, child: const Text('NEW RECOVERY CODE')),
              Row(
                children: [
                  Expanded(child: padField(context, input, 'Message')),
                  IconButton(icon: const Icon(Icons.image), onPressed: sendImage),
                  IconButton(icon: const Icon(Icons.send), onPressed: send),
                ],
              ),
            ],
          ],
        ),
      ),
    ),
  );
}
