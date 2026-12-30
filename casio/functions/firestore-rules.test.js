import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const project = process.env.GCLOUD_PROJECT ?? 'casio-a2116';
const enabled = Boolean(firestoreHost && authHost);
const docName = path => `projects/${project}/databases/(default)/documents/${path}`;
const string = stringValue => ({ stringValue });
const timestamp = date => ({ timestampValue: date.toISOString() });
const array = values => ({ arrayValue: { values } });
const map = fields => ({ mapValue: { fields } });

async function signUp() {
  const response = await fetch(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `${randomUUID()}@example.test`,
        password: 'test-password-123',
        returnSecureToken: true,
      }),
    },
  );
  const result = await response.json();
  assert.equal(response.ok, true, JSON.stringify(result));
  return result;
}

async function commit(idToken, writes) {
  return fetch(`http://${firestoreHost}/v1/projects/${project}/databases/(default)/documents:commit`, {
    method: 'POST',
    headers: { authorization: `Bearer ${idToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ writes }),
  });
}

async function read(idToken, path) {
  return fetch(`http://${firestoreHost}/v1/${docName(path)}`, {
    headers: { authorization: `Bearer ${idToken}` },
  });
}

async function assertAllowed(response) {
  const body = await response.text();
  assert.equal(response.ok, true, body);
}

test('Firestore rules allow valid group, message and image writes but reject cross-user access', {
  skip: !enabled && 'Set Firebase Auth and Firestore emulator hosts to run rules tests.',
}, async () => {
  const owner = await signUp(), outsider = await signUp();
  const groupId = 'rules_room';
  await assertAllowed(await commit(owner.idToken, [{
    update: {
      name: docName(`accounts/${owner.localId}`),
      fields: { username: string('rules_owner') },
    },
  }]));
  const usernameWrite = await commit(owner.idToken, [{
    update: {
      name: docName('usernames/rules_owner'),
      fields: { uid: string(owner.localId) },
    },
  }]);
  assert.equal(usernameWrite.status, 403, 'username registry writes are server-only');

  const groupWrites = [
    {
      update: {
        name: docName(`users/${owner.localId}`),
        fields: { groups: array([string(groupId)]) },
      },
    },
    {
      update: {
        name: docName(`groups/${groupId}`),
        fields: {
          name: string('Rules room'),
          owner: string(owner.localId),
          members: array([string(owner.localId)]),
        },
      },
    },
    {
      update: {
        name: docName(`groups/${groupId}/members/${owner.localId}`),
        fields: {
          username: string('rules_owner'),
          box: string('A'.repeat(43) + '='),
          sig: string('B'.repeat(43) + '='),
        },
      },
    },
    {
      update: {
        name: docName(`chatSecrets/${groupId}`),
        fields: { proof: string('not-readable-to-clients') },
      },
    },
  ];
  const created = await commit(owner.idToken, groupWrites);
  await assertAllowed(created);

  const requestPath = `groups/${groupId}/requests/${outsider.localId}`;
  const request = await commit(outsider.idToken, [
    {
      update: {
        name: docName(`users/${outsider.localId}`),
        fields: { groups: array([string(groupId)]) },
      },
    },
    {
      update: {
        name: docName(requestPath),
        fields: {
          username: string('rules_guest'),
          box: string('C'.repeat(43) + '='),
          sig: string('D'.repeat(43) + '='),
          proof: string('not-readable-to-clients'),
        },
      },
    },
  ]);
  await assertAllowed(request);
  assert.equal((await read(outsider.idToken, requestPath)).status, 200);
  assert.equal((await read(owner.idToken, requestPath)).status, 200);
  const badRequest = await commit(outsider.idToken, [{
    update: {
      name: docName(requestPath),
      fields: {
        username: string('rules_guest'),
        box: string('C'.repeat(43) + '='),
        sig: string('D'.repeat(43) + '='),
        proof: string('incorrect-proof'),
      },
    },
  }]);
  assert.equal(badRequest.status, 403, 'join proof must match the protected chat secret');

  const expiration = new Date(Date.now() + 60 * 60 * 1000);
  const messageId = 'rules_message';
  const message = {
    id: string(messageId),
    groupId: string(groupId),
    senderId: string(owner.localId),
    expiresAt: timestamp(expiration),
    iv: string('AA=='),
    ct: string('AA=='),
    sig: string('AA=='),
    keys: map({ [owner.localId]: map({ dek: string('AA==') }) }),
  };
  const messageWrite = {
    update: { name: docName(`messages/${messageId}`), fields: message },
  };
  const sent = await commit(owner.idToken, [messageWrite]);
  await assertAllowed(sent);

  const chunk = await commit(owner.idToken, [{
    update: {
      name: docName(`imageChunks/${messageId}_0`),
      fields: {
        groupId: string(groupId),
        senderId: string(owner.localId),
        messageId: string(messageId),
        expiresAt: timestamp(expiration),
        data: { bytesValue: Buffer.from([1, 2, 3]).toString('base64') },
      },
    },
  }]);
  await assertAllowed(chunk);

  for (const path of [`messages/${messageId}`, `imageChunks/${messageId}_0`]) {
    const denied = await read(outsider.idToken, path);
    assert.equal(denied.status, 403, `${path} should be private to group members`);
  }
  assert.equal((await read(owner.idToken, `groups/${groupId}/members/${owner.localId}`)).status, 200);
  assert.equal((await read(outsider.idToken, `groups/${groupId}/members/${owner.localId}`)).status, 403);
  const secret = await read(owner.idToken, `chatSecrets/${groupId}`);
  assert.equal(secret.status, 403, 'chat secret documents must not be readable by clients');

  const expiredWrite = await commit(owner.idToken, [{
    update: {
      name: docName('messages/expired_message'),
      fields: { ...message, id: string('expired_message'), expiresAt: timestamp(new Date(Date.now() - 1000)) },
    },
  }]);
  assert.equal(expiredWrite.status, 403, 'expired messages must not be created');
});
