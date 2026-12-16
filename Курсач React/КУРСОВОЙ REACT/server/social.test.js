const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtemp, readFile, readdir, writeFile, rm, rmdir } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createApp } = require('./index');
const { createKinopoisk } = require('./kinopoisk');
const { createUserStorage, validMediaName } = require('./userStorage');

const credentials = { username: 'CineFan', email: 'fan@example.test', password: 'Test-only password 42' };
const fields = { title: 'Кино Японии', description: 'Обсуждаем фильмы.', topic: 'Страны' };
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2cAAAAASUVORK5CYII=';

async function start(directory) {
  const app = createApp(createKinopoisk({ apiKey: '' }), createUserStorage(directory));
  const server = await new Promise((resolve, reject) => {
    const running = app.listen(0, '127.0.0.1', () => resolve(running));
    running.once('error', reject);
  });
  return { url: 'http://127.0.0.1:' + server.address().port, close: () => new Promise((resolve) => server.close(resolve)) };
}

function api({ url }, cookie) {
  return async (method, path, body, expected = 200) => {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    const options = { method, headers };
    if (method !== 'GET') {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body || {});
    }
    const response = await fetch(url + '/api' + path, options);
    const data = await response.json();
    assert.equal(response.status, expected, method + ' ' + path + ' ' + JSON.stringify(data));
    return { data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
}

test('сохраняет прежние аккаунты, изолирует чаты и применяет права после перезапуска', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'postcinenma-social-'));
  const filename = join(directory, 'accounts.json');
  let service = await start(directory);
  context.after(async () => {
    await service?.close();
    const media = join(directory, 'media');
    for (const name of await readdir(media).catch(() => [])) {
      if (validMediaName(name)) await rm(join(media, name), { force: true });
    }
    await rm(filename, { force: true });
    await rmdir(media).catch(() => {});
    await rmdir(directory).catch(() => {});
  });

  const registered = await api(service)('POST', '/auth/register', credentials, 201);
  const partner = await api(service)('POST', '/auth/register', {
    ...credentials, email: 'other@example.test', username: 'OtherFan',
  }, 201);
  await api(service, registered.cookie)('PUT', '/films/arrival/rating', { value: 8 });
  await service.close();
  service = null;
  const previous = JSON.parse(await readFile(filename, 'utf8'));
  for (const key of ['communities', 'memberships', 'messages', 'messageSequence']) delete previous[key];
  await writeFile(filename, JSON.stringify(previous), 'utf8');
  service = await start(directory);

  let guest = api(service);
  let owner = api(service, registered.cookie);
  let member = api(service, partner.cookie);
  assert.equal((await owner('GET', '/auth/me')).data.id, registered.data.id);
  assert.equal((await owner('GET', '/films/arrival/activity')).data.ownRating, 8);
  assert.equal((await guest('GET', '/films')).data.length, 35);

  const chat = '/chat/messages';
  assert.deepEqual((await guest('GET', chat)).data.messages, []);
  await guest('POST', chat, { text: 'Гость' }, 401);
  await owner('POST', chat, { text: 'x'.repeat(1001) }, 400);
  const first = (await owner('POST', chat, { text: '  Первый  ', userId: partner.data.id }, 201)).data;
  assert.equal(first.userId, registered.data.id);
  assert.equal(first.text, 'Первый');
  assert.ok(Number.isFinite(Date.parse(first.createdAt)));
  const otherView = (await member('GET', chat)).data.messages;
  assert.equal(otherView[0].author.displayName, credentials.username);
  assert.equal(otherView[0].author.email, undefined);
  await member('DELETE', chat + '/' + first.id, {}, 403);

  // Последовательная нумерация не теряет записи при одновременной отправке.
  await Promise.all(Array.from({ length: 60 }, (_, index) =>
    (index % 2 ? owner : member)('POST', chat, { text: 'Сообщение ' + index }, 201)));
  const last = (await guest('GET', chat)).data;
  assert.equal(last.messages.length, 60);
  assert.equal(last.hasOlder, true);
  const expanded = (await guest('GET', chat + '?from=' + last.from + '&older=1')).data;
  assert.equal(expanded.messages.length, 61);
  assert.equal(expanded.messages[0].id, first.id);
  const sequences = expanded.messages.map((message) => message.sequence);
  assert.equal(new Set(sequences).size, sequences.length);
  assert.deepEqual(sequences, sequences.slice().sort((a, b) => a - b));
  await owner('DELETE', chat + '/' + first.id);
  assert.equal((await guest('GET', chat + '?from=' + expanded.from)).data.messages.length, 60);

  await guest('POST', '/communities', fields, 401);
  await owner('POST', '/communities', { ...fields, image: 'data:image/png;base64,AAAA' }, 400);
  const community = (await owner('POST', '/communities', { ...fields, image, userId: partner.data.id }, 201)).data;
  const path = '/communities/' + community.id;
  const discussion = path + '/messages';
  assert.equal((await fetch(service.url + community.imageUrl)).status, 200);
  const initial = (await guest('GET', path)).data;
  assert.equal(initial.creator.id, registered.data.id);
  assert.equal(initial.memberCount, 1);
  assert.equal(initial.members[0].email, undefined);
  assert.equal(initial.isMember, false);
  await guest('PUT', path + '/membership', {}, 401);
  await guest('GET', discussion);
  await member('POST', discussion, { text: 'До вступления' }, 403);
  await member('PATCH', path, fields, 403);
  await member('DELETE', path, {}, 403);
  await Promise.all([member('PUT', path + '/membership'), member('PUT', path + '/membership')]);
  assert.equal((await member('GET', path)).data.memberCount, 2);
  assert.equal((await member('GET', path)).data.isMember, true);
  const note = (await member('POST', discussion, { text: 'Только здесь' }, 201)).data;
  assert.equal((await guest('GET', discussion)).data.messages[0].text, note.text);
  assert.ok(!(await guest('GET', chat)).data.messages.some((item) => item.id === note.id));
  await member('DELETE', chat + '/' + note.id, {}, 404);
  await owner('DELETE', discussion + '/' + note.id, {}, 403);
  await member('DELETE', path + '/membership');
  await member('POST', discussion, { text: 'После выхода' }, 403);
  await member('PUT', path + '/membership');
  await owner('PATCH', path, { ...fields, title: 'Японское кино', removeImage: true });
  assert.equal((await fetch(service.url + community.imageUrl)).status, 404);
  const profile = (await guest('GET', '/profiles/' + registered.data.id)).data;
  assert.equal(profile.createdCommunities[0].title, 'Японское кино');
  assert.equal(profile.joinedCommunities[0].id, community.id);
  assert.equal((await guest('GET', '/profiles/' + partner.data.id)).data.joinedCommunities[0].id, community.id);

  await service.close();
  service = null;
  service = await start(directory);
  guest = api(service);
  owner = api(service, registered.cookie);
  member = api(service, partner.cookie);
  assert.equal((await guest('GET', chat)).data.messages.length, 60);
  assert.equal((await member('GET', path)).data.memberCount, 2);
  assert.equal((await guest('GET', discussion)).data.messages[0].id, note.id);
  await member('DELETE', discussion + '/' + note.id);
  assert.deepEqual((await guest('GET', discussion)).data.messages, []);
  await owner('POST', discussion, { text: 'Удалится вместе с сообществом' }, 201);
  await owner('DELETE', path);
  await guest('GET', discussion, undefined, 404);
  assert.deepEqual((await guest('GET', '/communities')).data, []);
  const saved = JSON.parse(await readFile(filename, 'utf8'));
  assert.ok(saved.messages.every((item) => item.communityId === null));
  assert.deepEqual(saved.memberships, []);
});
