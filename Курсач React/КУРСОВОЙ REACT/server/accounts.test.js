const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtemp, readFile, readdir, rm, rmdir } = require('node:fs/promises');
const { setTimeout: delay } = require('node:timers/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createApp } = require('./index');
const { createKinopoisk } = require('./kinopoisk');
const { createUserStorage, validMediaName } = require('./userStorage');

const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2cAAAAASUVORK5CYII=';
const password = 'Test-only password 42';

async function launch(directory, catalog = createKinopoisk({ apiKey: '' })) {
  const app = createApp(catalog, createUserStorage(directory));
  const server = await new Promise((resolve, reject) => {
    const running = app.listen(0, '127.0.0.1', () => resolve(running));
    running.once('error', reject);
  });
  const url = 'http://127.0.0.1:' + server.address().port;
  return { url, close: () => new Promise((resolve) => server.close(resolve)) };
}

function api({ url }, cookie) {
  return async (method, path, body, expected = 200, extra = {}) => {
    const headers = { ...extra };
    if (cookie) headers.Cookie = cookie;
    const options = { method, headers };
    if (method !== 'GET') {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body || {});
    }
    const response = await fetch(url + '/api' + path, options);
    const data = await response.json();
    assert.equal(response.status, expected, method + ' ' + path + ' ' + JSON.stringify(data));
    return { data, cookie: response.headers.get('set-cookie') };
  };
}

async function clean(directory) {
  const media = join(directory, 'media');
  for (const name of await readdir(media).catch(() => [])) {
    if (validMediaName(name)) await rm(join(media, name), { force: true });
  }
  await rm(join(directory, 'accounts.json'), { force: true });
  for (const target of [media, directory]) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        await rmdir(target);
        break;
      } catch (error) {
        if (error.code === 'ENOENT') break;
        if (error.code !== 'ENOTEMPTY' || attempt === 3) throw error;
        await delay(50);
      }
    }
  }
}

test('две сессии, каталог, права владельца и сохранение данных при перезапуске Express', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'postcinenma-accounts-'));
  let service = await launch(directory);
  context.after(async () => {
    await service?.close();
    await clean(directory);
  });
  const guest = api(service);
  assert.equal((await guest('GET', '/films')).data.length, 35);
  await guest('POST', '/films', {}, 401);
  await guest('PUT', '/films/arrival/rating', { value: 8 }, 401);
  await guest('PATCH', '/profiles/me', {}, 401);

  const firstDetails = { username: 'CineFan', email: 'fan@example.test', password };
  const secondDetails = { username: 'OtherFan', email: 'other@example.test', password };
  const [first, second] = await Promise.all([
    guest('POST', '/auth/register', firstDetails, 201),
    guest('POST', '/auth/register', secondDetails, 201),
  ]);
  assert.match(first.cookie, /HttpOnly/i);
  assert.match(first.cookie, /SameSite=Lax/i);
  assert.match(first.cookie, /Max-Age=604800/i);
  assert.equal(first.data.email, undefined);
  const firstCookie = first.cookie.split(';')[0];
  const secondCookie = second.cookie.split(';')[0];
  let owner = api(service, firstCookie);
  let outsider = api(service, secondCookie);
  await guest('POST', '/auth/register', { ...firstDetails, username: 'Unique' }, 409);
  await guest('POST', '/auth/register', { ...firstDetails, username: 'cinefan', email: 'unique@example.test' }, 409);
  await guest('POST', '/auth/login', { ...firstDetails, password: 'wrong' }, 401);
  const ownerId = first.data.id;

  assert.equal((await owner('GET', '/auth/me')).data.email, firstDetails.email);
  const changes = { displayName: 'Новый автор', bio: 'О кино', avatar: image };
  await owner('PATCH', '/profiles/me', changes, 403, { 'Sec-Fetch-Site': 'cross-site' });
  const edited = (await owner('PATCH', '/profiles/me', changes)).data;
  const avatar = await fetch(service.url + edited.avatarUrl);
  assert.equal(avatar.status, 200);
  assert.match(avatar.headers.get('content-type'), /image\/png/);
  const publicProfile = (await outsider('GET', '/profiles/' + ownerId)).data;
  assert.equal(publicProfile.user.displayName, 'Новый автор');
  assert.equal(publicProfile.email, undefined);
  assert.equal(publicProfile.user.email, undefined);
  assert.equal(publicProfile.user.hash, undefined);
  await outsider('PATCH', '/profiles/' + ownerId, { displayName: 'Чужое имя' }, 404);

  const fields = { title: 'Пробный фильм', originalTitle: 'Fixture Film', year: 2020, description: 'Короткое описание.', genres: 'Драма, Приключения', director: 'Режиссёр', cast: 'Актёр', poster: image };
  await owner('POST', '/films', { ...fields, poster: 'data:image/png;base64,AAAA' }, 400);
  await owner('POST', '/films', { ...fields, poster: 'data:image/png;base64,' + 'A'.repeat(2_900_000) }, 413);
  await owner('POST', '/films', { ...fields, title: 'Arrival', year: 2016 }, 409);
  const film = (await owner('POST', '/films', { ...fields, userId: second.data.id }, 201)).data;
  assert.equal(film.userId, ownerId);
  assert.equal((await guest('GET', '/films')).data.length, 36);
  assert.equal((await guest('GET', '/films/' + film.id)).data.posterUrl, film.posterUrl);

  const root = '/films/' + film.id;
  await owner('PUT', root + '/rating', { value: 5 });
  await owner('PUT', root + '/rating', { value: 9 });
  await outsider('PUT', root + '/rating', { value: 7 });
  const review = (await owner('POST', root + '/reviews', { text: 'Первый отзыв.', userId: second.data.id }, 201)).data;
  const comment = (await owner('POST', root + '/comments', { text: 'Первый комментарий.' }, 201)).data;
  assert.equal(review.userId, ownerId);
  await outsider('PATCH', root + '/reviews/' + review.id, { text: 'Чужое правление' }, 403);
  await outsider('DELETE', root + '/comments/' + comment.id, {}, 403);
  await owner('PATCH', root + '/reviews/' + review.id, { text: 'Изменённый отзыв.' });
  await owner('PATCH', root + '/comments/' + comment.id, { text: 'Изменённый комментарий.' });
  const activity = (await owner('GET', root + '/activity')).data;
  assert.equal(activity.average, 8);
  assert.equal(activity.ratingCount, 2);
  assert.equal(activity.ownRating, 9);
  assert.equal(activity.reviews[0].author.displayName, 'Новый автор');

  await owner('PUT', root + '/list', { kind: 'watchlist' });
  assert.equal((await outsider('GET', '/profiles/' + ownerId)).data.watchlist[0].id, film.id);
  await owner('PUT', root + '/list', { kind: 'watched' });
  assert.equal((await outsider('GET', '/profiles/' + ownerId)).data.watchlist.length, 0);
  await owner('PUT', root + '/list', { kind: '' });
  assert.equal((await outsider('GET', '/profiles/' + ownerId)).data.watched.length, 0);
  await owner('PUT', root + '/list', { kind: 'watched' });

  const collection = (await owner('POST', '/collections', { title: 'Весна', description: 'Первый список' }, 201)).data;
  const collectionPath = '/collections/' + collection.id;
  await outsider('PATCH', collectionPath, { title: 'Чужая папка' }, 403);
  await owner('PATCH', collectionPath, { title: 'Новая коллекция', description: 'Описание' });
  await owner('PUT', collectionPath + '/films/' + film.id);
  await owner('PUT', collectionPath + '/films/' + film.id);
  assert.equal((await outsider('GET', collectionPath)).data.films.length, 1);
  await owner('DELETE', collectionPath + '/films/' + film.id);
  assert.equal((await outsider('GET', collectionPath)).data.films.length, 0);
  await owner('PUT', collectionPath + '/films/' + film.id);

  const saved = await readFile(join(directory, 'accounts.json'), 'utf8');
  assert.ok(!saved.includes(password));
  assert.ok(!saved.includes(firstCookie.split('=')[1]));
  const [firstAccount, secondAccount] = JSON.parse(saved).users;
  assert.notEqual(firstAccount.salt, secondAccount.salt);
  assert.notEqual(firstAccount.hash, secondAccount.hash);
  await service.close();
  service = null;
  service = await launch(directory);
  owner = api(service, firstCookie);
  outsider = api(service, secondCookie);

  assert.equal((await owner('GET', '/auth/me')).data.displayName, 'Новый автор');
  const persisted = (await outsider('GET', '/profiles/' + ownerId)).data;
  assert.equal(persisted.watched[0].id, film.id);
  assert.equal(persisted.collections[0].id, collection.id);
  assert.equal(persisted.ratings[0].value, 9);
  assert.equal(persisted.reviews[0].text, 'Изменённый отзыв.');
  assert.equal(persisted.comments[0].text, 'Изменённый комментарий.');
  await owner('DELETE', root + '/reviews/' + review.id);
  await owner('DELETE', root + '/comments/' + comment.id);
  await owner('DELETE', collectionPath);
  await outsider('GET', collectionPath, undefined, 404);
  assert.equal((await outsider('GET', root + '/activity')).data.comments.length, 0);
  assert.equal((await outsider('GET', root + '/activity')).data.reviews.length, 0);
  await owner('POST', '/auth/logout');
  assert.equal((await owner('GET', '/auth/me')).data, null);
  const login = await api(service)('POST', '/auth/login', firstDetails);
  assert.equal((await api(service, login.cookie.split(';')[0])('GET', '/auth/me')).data.id, ownerId);
});

test('поиск Кинопоиска отклоняет добавление фильма за пределами импортированных полок', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'postcinenma-duplicates-'));
  const calls = [];
  const service = await launch(directory, {
    list: () => [],
    getStatus: () => 'ready',
    search: async (title, year) => {
      calls.push([title, year]);
      return [{ id: 'kp-900', title: 'Дальняя премьера', originalTitle: 'Remote Film', year: 2020 }];
    },
  });
  context.after(async () => {
    await service.close();
    await clean(directory);
  });
  const guest = api(service);
  const result = await guest('POST', '/auth/register', { username: 'CineFan', email: 'fan@example.test', password }, 201);
  const owner = api(service, result.cookie.split(';')[0]);
  await owner('POST', '/films', {
    title: 'Remote Film', year: 2020, description: 'Описание.', genres: 'Драма', director: 'Режиссёр', cast: 'Актёр', poster: image,
  }, 409);
  assert.deepEqual(calls, [['Remote Film', 2020]]);
  assert.deepEqual((await guest('GET', '/films')).data, []);
});
