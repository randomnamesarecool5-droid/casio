import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const functionsConfig = JSON.parse(read('../firebase.json'));
const packageConfig = JSON.parse(read('./package.json'));
const functionSources = ['index.js', 'groups.js', 'admin.js'].map(path => read(`./${path}`));
const flutterSources = ['terminal.dart', 'chats.dart', 'chat.dart', 'admin.dart']
  .map(path => read(`../android_app/lib/${path}`));

test('Firebase deploy config includes the Node 22 Functions source', () => {
  assert.equal(functionsConfig.functions.source, 'functions');
  assert.equal(functionsConfig.functions.runtime, 'nodejs22');
  assert.equal(packageConfig.engines.node, '22');
});

test('Flutter callable names are exported by Functions in the configured region', () => {
  const exports = new Set(functionSources.flatMap(source =>
    [...source.matchAll(/export const ([A-Za-z]\w*)\s*=/g)].map(match => match[1])));
  const calls = new Set();
  const patterns = [
    /_call\('([^']+)'/g,
    /httpsCallable\('([^']+)'/g,
    /(?:act|call)\('([^']+)'/g,
  ];
  for (const source of flutterSources)
    for (const pattern of patterns)
      for (const match of source.matchAll(pattern)) calls.add(match[1]);

  assert.ok(calls.size > 0);
  for (const name of calls) assert.ok(exports.has(name), `Flutter calls unexported function ${name}`);
  for (const source of functionSources)
    if (/export const \w+ = (?:onCall|call|gate)\(/.test(source))
      assert.match(source, /region: 'us-central1'/);
  for (const source of flutterSources)
    if (/FirebaseFunctions\.instance/.test(source))
      assert.match(source, /FirebaseFunctions\.instanceFor\(region: 'us-central1'\)/);
});

test('Flutter auth and App Check requirements match callable handlers', () => {
  const terminal = read('../android_app/lib/terminal.dart');
  assert.match(terminal, /signInAnonymously/);
  assert.match(terminal, /signInWithCustomToken/);
  assert.match(terminal, /providerAndroid: kDebugMode\s*\?\s*AndroidDebugProvider/);
  assert.match(terminal, /:\s*const AndroidPlayIntegrityProvider\(\)/);
  assert.match(functionSources[0], /defineSecret\('CASIO_PEPPER'\)/);
  assert.match(functionSources[0], /enforceAppCheck: true/);
  assert.match(functionSources[1], /defineSecret\('CASIO_PEPPER'\)/);
  assert.match(functionSources[1], /enforceAppCheck: true/);
  assert.match(functionSources[2], /defineSecret\('ADMIN_DELETE_CODE'\)/);
  assert.match(functionSources[2], /defineSecret\('ADMIN_MAIL_PASSWORD'\)/);
  assert.match(functionSources[2], /defineString\('ADMIN_EMAIL'\)/);
});
