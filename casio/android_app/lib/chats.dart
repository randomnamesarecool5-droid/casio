import 'dart:convert';

import 'package:cloud_functions/cloud_functions.dart';
import 'package:cryptography/cryptography.dart';
import 'package:flutter/material.dart';

import 'chat.dart';
import 'keypad.dart';

class Chats extends StatefulWidget {
  const Chats(this.me, {super.key});
  final Map<String, dynamic> me;
  @override
  State<Chats> createState() => _ChatsState();
}

class _ChatsState extends State<Chats> {
  final name = TextEditingController(), chatId = TextEditingController(), password = TextEditingController();
  List chats = [];
  String status = '';

  @override
  void initState() {
    super.initState();
    act(null);
  }

  Future<void> act(String? fn, [Map<String, dynamic> data = const {}]) async {
    var result = '';
    try {
      final f = FirebaseFunctions.instanceFor(region: 'us-central1');
      if (fn != null) {
        final box = await X25519().newKeyPairFromSeed(base64Decode(widget.me['box']));
        final sig = await Ed25519().newKeyPairFromSeed(base64Decode(widget.me['sig']));
        await f.httpsCallable(fn).call({
          ...data,
          'box': base64Encode((await box.extractPublicKey()).bytes),
          'sig': base64Encode((await sig.extractPublicKey()).bytes),
        });
        if (fn == 'joinGroup') result = 'Request sent. Wait for approval.';
        password.clear();
      }
      chats = ((await f.httpsCallable('myChats').call()).data as Map)['chats'] as List;
    } catch (e) {
      result = '$e';
    }
    if (mounted) setState(() => status = result);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('CHATS'),
      leading: IconButton(
        icon: const Icon(Icons.circle, color: Colors.red, size: 36),
        onPressed: () => Navigator.popUntil(context, (r) => r.isFirst),
      ),
      actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: () => act(null))],
    ),
    body: ListView(
      padding: const EdgeInsets.all(12),
      children: [
        for (final c in chats) ...[
          ListTile(
            leading: CircleAvatar(child: Text('${c['name']}'[0].toUpperCase())),
            title: Text('${c['name']}'),
            subtitle: Text('Chat ID: ${c['id']}'),
            onTap: () async {
              await Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => Chat({...widget.me, 'groupId': c['id'], 'title': c['name']})),
              );
              act(null);
            },
          ),
          for (final r in c['requests'] as List)
            ListTile(
              title: Text('${r['username']} wants to join'),
              trailing: Wrap(
                children: [
                  IconButton(
                    icon: const Icon(Icons.check),
                    onPressed: () => act('approve', {'chatId': c['id'], 'uid': r['uid'], 'ok': true}),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close),
                    onPressed: () => act('approve', {'chatId': c['id'], 'uid': r['uid'], 'ok': false}),
                  ),
                ],
              ),
            ),
        ],
        Text(status),
        padField(context, name, 'New chat name'),
        padField(context, chatId, 'Chat ID (you choose it when creating)'),
        padField(context, password, 'Chat password', hide: true),
        OutlinedButton(
          onPressed: () => act('createGroup', {'chatId': chatId.text, 'name': name.text, 'password': password.text}),
          child: const Text('CREATE CHAT'),
        ),
        OutlinedButton(
          onPressed: () => act('joinGroup', {'chatId': chatId.text.trim(), 'password': password.text}),
          child: const Text('ASK TO JOIN'),
        ),
      ],
    ),
  );
}
