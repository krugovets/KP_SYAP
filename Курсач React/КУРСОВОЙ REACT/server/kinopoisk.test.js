const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtemp, readFile, writeFile, rm, rmdir } = require('node:fs/promises');
const { setTimeout: delay } = require('node:timers/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createKinopoisk, imageUrl, imageTarget } = require('./kinopoisk');
const { createApp } = require('./index');

const seed = require('./seed/films.json');
const testKey = require('node:crypto').randomUUID();

test('прокси принимает только пути изображений на разрешённых узлах', () => {
  assert.equal(imageUrl('https://example.org/get-ott/123/poster/orig'), undefined);
  assert.equal(imageUrl('https://avatars.mds.yandex.net/get-ott/123/../orig'), undefined);
  assert.equal(imageUrl('https://kinopoiskapiunofficial.tech/api/v2.2/films/301'), undefined);
  assert.equal(imageUrl('https://avatars.mds.yandex.net/get-ott/123/poster/orig'),
    '/api/kinopoisk/images/get-ott/123/poster/orig');
  assert.equal(imageUrl('https://cdn123.svc.cdn.yandex.net/get-ott/123/poster/orig'),
    '/api/kinopoisk/images/get-ott/123/poster/orig');
  assert.equal(imageUrl('https://cdn123.svc.cdn.yandex.net.example.org/get-ott/123/poster/orig'), undefined);
  assert.equal(imageTarget('posters/kp/258687.jpg'),
    imageTarget(seed.find((film) => film.id === 'interstellar').posterUrl.slice('/api/kinopoisk/images/'.length)));
});

test('прокси проходит оба перенаправления постера и отклоняет чужой адрес на втором шаге', async (context) => {
  const calls = [];
  const poster = 'https://kinopoiskapiunofficial.tech/images/posters/kp/326.jpg';
  const intermediate = 'https://st.kp.yandex.net/images/film_big/326.jpg';
  const cdn = 'https://avatars.mds.yandex.net/get-kinopoisk-image/123/poster/x1000';
  let destination = cdn;
  let firstCoverAttempt = true;
  async function fetchImage(url, options) {
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers, undefined);
    calls.push(url);
    if (url === poster) return Response.redirect(intermediate, 301);
    if (url === intermediate) return Response.redirect(destination, 302);
    if (url.includes('/get-ott/') && firstCoverAttempt) {
      firstCoverAttempt = false;
      throw new TypeError('connect timeout', { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } });
    }
    return new Response(new Uint8Array([255, 216, 255, 217]), { headers: { 'Content-Type': 'image/jpeg' } });
  }
  const app = createApp(createKinopoisk(), { read: async () => ({ films: [] }) }, fetchImage);
  const server = app.listen(0, '127.0.0.1');
  await require('node:events').once(server, 'listening');
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const address = 'http://127.0.0.1:' + server.address().port + imageUrl(poster);
  assert.equal((await fetch(address)).status, 200);
  assert.deepEqual(calls, [poster, intermediate, cdn]);
  destination = 'https://example.org/get-kinopoisk-image/123/poster/x1000';
  assert.equal((await fetch(address)).status, 502);
  assert.deepEqual(calls.slice(3), [poster, intermediate]);
  const cover = 'http://127.0.0.1:' + server.address().port + '/api/kinopoisk/images/get-ott/123/cover/orig';
  assert.equal((await fetch(cover)).status, 200);
  assert.equal(calls.length, 7);
  assert.equal(calls.at(-1), 'https://avatars.mds.yandex.net/get-ott/123/cover/960x540');
});

test('прокси постеров отменяет чтение после отключения клиента, Express продолжает работу', async (context) => {
  let markStarted;
  let markAborted;
  const started = new Promise((resolve) => { markStarted = resolve; });
  const aborted = new Promise((resolve) => { markAborted = resolve; });
  const jpeg = new Uint8Array([255, 216, 255, 217]);
  function fetchImage(url, { signal }) {
    const headers = { 'Content-Type': 'image/jpeg' };
    if (url.endsWith('ok/x1000')) return Promise.resolve(new Response(jpeg, { headers }));
    return Promise.resolve(new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(jpeg);
        markStarted();
        signal.addEventListener('abort', () => {
          controller.error(signal.reason);
          markAborted();
        }, { once: true });
      },
    }), { headers }));
  }
  const storage = { read: async () => ({ films: [] }) };
  const app = createApp(createKinopoisk({ apiKey: '' }), storage, fetchImage);
  const server = await new Promise((resolve, reject) => {
    const running = app.listen(0, '127.0.0.1', () => resolve(running));
    running.once('error', reject);
  });
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const address = 'http://127.0.0.1:' + server.address().port;
  const images = address + '/api/kinopoisk/images/get-kinopoisk-image/1/';
  assert.equal((await fetch(images + 'bad/file.exe?url=not-allowed')).status, 404);
  const controller = new AbortController();
  const interrupted = assert.rejects(fetch(images + 'pending/x1000', { signal: controller.signal }), { name: 'AbortError' });
  await started;
  controller.abort();
  await interrupted;
  await Promise.race([aborted, delay(2000, undefined, { ref: false }).then(() => assert.fail('CDN должен получить отмену'))]);
  const next = await fetch(images + 'ok/x1000');
  assert.equal(next.status, 200);
  assert.deepEqual(new Uint8Array(await next.arrayBuffer()), jpeg);
  assert.equal((await (await fetch(address + '/api/films')).json()).length, 35);
});

function movie(id) {
  return {
    kinopoiskId: id, type: 'FILM', nameRu: id === 258687 ? 'Интерстеллар' : 'Тестовый фильм',
    nameOriginal: 'Original Film', nameEn: 'English Film', year: 2025, filmLength: 95,
    description: 'Описание', genres: [{ genre: 'фантастика' }],
    ratingKinopoisk: 8.25, ratingKinopoiskVoteCount: 21,
    posterUrl: 'https://kinopoiskapiunofficial.tech/images/posters/kp/' + id + '.jpg',
    coverUrl: 'https://avatars.mds.yandex.net/get-ott/123/background/orig',
  };
}

const staff = [
  { professionKey: 'DIRECTOR', nameEn: 'Director Example' },
  { professionKey: 'ACTOR', nameRu: 'Актёр', nameEn: 'Actor Example' },
];

test('ключ отсутствует: доступны все локальные фильмы без обращений к API', async () => {
  let called = false;
  const catalog = createKinopoisk({ apiKey: '', fetcher: () => { called = true; } });
  await catalog.start();
  assert.equal(catalog.getStatus(), 'disabled');
  assert.equal(catalog.list().length, 35);
  assert.equal(new Set(catalog.list().map((film) => film.kinopoiskId)).size, 35);
  await assert.rejects(catalog.search('Arrival'), { status: 503 });
  assert.equal((await catalog.findFilm('arrival')).englishTitle, 'Arrival');
  assert.equal(called, false);
  for (const film of catalog.list()) {
    assert.ok(film.posterUrl.startsWith('/api/kinopoisk/images/get-kinopoisk-image/'));
    assert.equal(film.posterCreditUrl, 'https://www.kinopoisk.ru/film/' + film.kinopoiskId + '/');
    assert.ok(film.rating > 0 && film.rating <= 10);
  }
  assert.equal(seed.find((film) => film.id === 'whiplash').kinopoiskId, 725190);
});

test('объединяет три полки, обогащает резервный фильм и сохраняет последний успешный импорт', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'postcinenma-kinopoisk-'));
  const cachePath = join(directory, 'catalog.json');
  context.after(async () => {
    await rm(cachePath, { force: true });
    // Windows иногда удерживает каталог сразу после удаления файла.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        await rmdir(directory);
        return;
      } catch (error) {
        if (error.code !== 'ENOTEMPTY' || attempt === 3) throw error;
        await delay(50);
      }
    }
  });
  const calls = [];
  const catalog = createKinopoisk({
    apiKey: testKey,
    cachePath,
    fetcher: async (url, options) => {
      calls.push(url.pathname);
      assert.equal(url.origin, 'https://kinopoiskapiunofficial.tech');
      assert.ok(options.headers['X-API-KEY'] === testKey && !url.href.includes(testKey));
      if (url.pathname === '/api/v2.2/films/collections') {
        assert.equal(url.searchParams.get('type'), 'TOP_POPULAR_MOVIES');
        return Response.json({ items: [{ kinopoiskId: 258687 }, { kinopoiskId: 900 }] });
      }
      if (url.pathname === '/api/v2.2/films/premieres') {
        assert.match(url.searchParams.get('month'), /^[A-Z]+$/);
        assert.match(url.searchParams.get('year'), /^\d{4}$/);
        return Response.json({ items: [
          { kinopoiskId: 900, premiereRu: '2020-03-10' },
          { kinopoiskId: 901, premiereRu: '2099-03-10' },
        ] });
      }
      if (url.pathname === '/api/v1/staff') return Response.json(staff);
      const id = Number(url.pathname.split('/').at(-1));
      return id === 258687 || id === 900 || id === 901
        ? Response.json(movie(id)) : new Response(null, { status: 404 });
    },
  });
  const first = catalog.synchronize();
  assert.equal(catalog.synchronize(), first);
  await first;
  assert.equal(catalog.getStatus(), 'ready');
  assert.equal(calls.filter((path) => path === '/api/v2.2/films/premieres').length, 3);
  assert.equal(calls.filter((path) => path === '/api/v2.2/films/258687').length, 1);
  assert.equal(calls.filter((path) => path === '/api/v1/staff').length, 2);
  assert.equal(catalog.list().length, 37);
  assert.deepEqual(catalog.list().slice(0, 35).map((film) => film.id), seed.map((film) => film.id));
  const local = await catalog.findFilm('interstellar');
  assert.equal(local.rating, 8.25);
  assert.equal(local.id, 'interstellar');
  assert.equal(local.director, 'Кристофер Нолан');
  const imported = await catalog.findFilm('kp-900');
  assert.deepEqual(imported.shelves, ['popular', 'recent']);
  assert.equal(imported.releaseDate, '2020-03-10');
  assert.deepEqual((await catalog.findFilm('kp-901')).shelves, ['upcoming']);
  assert.deepEqual(imported.genres, ['Фантастика']);
  assert.equal(imported.englishTitle, 'English Film');
  assert.equal(imported.director, 'Director Example');
  assert.deepEqual(imported.cast, ['Актёр']);
  assert.ok(imported.peopleAliases.includes('Actor Example'));
  assert.equal(imported.posterUrl, '/api/kinopoisk/images/posters/kp/900.jpg');
  assert.equal(imported.backdropUrl, '/api/kinopoisk/images/get-ott/123/background/orig');

  // Свежий кеш не требует запросов. Просроченный кеш переживает отказ сервиса.
  const fail = async () => { throw new Error('Внешнее соединение недоступно'); };
  const cached = createKinopoisk({ apiKey: testKey, cachePath, fetcher: fail });
  await cached.start();
  assert.equal(cached.getStatus(), 'ready');
  const saved = JSON.parse(await readFile(cachePath, 'utf8'));
  await writeFile(cachePath, JSON.stringify({ ...saved, fetchedAt: 0 }));
  const stale = createKinopoisk({ apiKey: testKey, cachePath, fetcher: fail });
  await stale.start();
  assert.equal(stale.getStatus(), 'stale');
  assert.equal(stale.list().length, 37);

  const fallback = createKinopoisk({ apiKey: testKey, cachePath: join(directory, 'missing.json'), fetcher: fail });
  await fallback.start();
  assert.equal(fallback.getStatus(), 'unavailable');
  assert.equal(fallback.list().length, 35);
});

test('поиск передаёт год и название, исключает сериалы, убирает повторы и кеширует карточку', async () => {
  const calls = [];
  const catalog = createKinopoisk({
    apiKey: testKey,
    fetcher: async (url) => {
      calls.push(url.pathname);
      if (url.pathname === '/api/v2.2/films') {
        assert.equal(url.searchParams.get('keyword'), 'Original & Film');
        assert.equal(url.searchParams.get('type'), 'FILM');
        assert.equal(url.searchParams.get('yearFrom'), '2025');
        assert.equal(url.searchParams.get('yearTo'), '2025');
        return Response.json({ items: [{ kinopoiskId: 900 }, { kinopoiskId: 900 },
          { kinopoiskId: 901, type: 'TV_SERIES' }] });
      }
      if (url.pathname === '/api/v1/staff') {
        assert.equal(url.searchParams.get('filmId'), '900');
        return Response.json(staff);
      }
      return Response.json(movie(900));
    },
  });
  const result = await catalog.search('Original & Film', 2025);
  assert.equal(result.length, 1);
  assert.deepEqual(await catalog.findFilm('kp-900'), result[0]);
  assert.deepEqual(calls, ['/api/v2.2/films', '/api/v2.2/films/900', '/api/v1/staff']);
});

test('исчерпание квоты останавливает запросы и оставляет локальный каталог', async () => {
  let calls = 0;
  const catalog = createKinopoisk({ apiKey: testKey, fetcher: async () => {
    calls += 1;
    return new Response(null, { status: 402 });
  } });
  await assert.rejects(catalog.search('Film'), { status: 429 });
  await assert.rejects(catalog.findFilm('kp-900'), { status: 429 });
  assert.equal(calls, 1);
  assert.equal(catalog.list().length, 35);
});

test('отсутствие актёров и рейтинга не мешает открыть фильм по прямой ссылке', async () => {
  const catalog = createKinopoisk({
    apiKey: testKey,
    fetcher: async (url) => {
      if (url.pathname === '/api/v1/staff') return new Response(null, { status: 404 });
      return Response.json({ kinopoiskId: 900, type: 'FILM', nameOriginal: 'Original Film', ratingKinopoisk: null });
    },
  });
  const film = await catalog.findFilm('kp-900');
  assert.equal(film.id, 'kp-900');
  assert.equal(film.title, 'Original Film');
  assert.equal(film.rating, undefined);
  assert.deepEqual(film.cast, []);
  assert.deepEqual(film.genres, []);
  assert.equal((await catalog.findFilm('kp-258687')).id, 'interstellar');
});

test('ответ 429 откладывает запросы до истечения Retry-After', async () => {
  let calls = 0;
  const catalog = createKinopoisk({
    apiKey: testKey,
    fetcher: async () => {
      calls += 1;
      return new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
    },
  });
  await assert.rejects(catalog.search('Film'), (error) => error.status === 429 && error.retryAt > Date.now());
  await assert.rejects(catalog.search('Another Film'), { status: 429 });
  assert.equal(calls, 1);
  assert.equal(catalog.list().length, 35);
});

test('отклонённый ключ не вызывает повторных запросов и маскируется сообщением сервера', async () => {
  let calls = 0;
  const catalog = createKinopoisk({
    apiKey: testKey,
    fetcher: async () => {
      calls += 1;
      return Response.json({ status_message: testKey }, { status: 401 });
    },
  });
  // Проверяем ответ сервиса независимо от наличия свежего рабочего кеша.
  await catalog.synchronize();
  assert.equal(catalog.getStatus(), 'unavailable');
  await assert.rejects(catalog.search('Film'), { status: 502, message: 'Кинопоиск отклонил ключ API. Проверьте настройки сервера.' });
  assert.equal(calls, 1);
  assert.equal(catalog.list().length, 35);
});
