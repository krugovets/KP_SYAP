const express = require('express');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const { createKinopoisk, KinopoiskError, imageTarget, imageUrl } = require('./kinopoisk');
const { createUserStorage } = require('./userStorage');
const { createAccountRoutes } = require('./accountRoutes');
const { ApiError } = require('./userValidation');

const maxImageBytes = 4 * 1024 * 1024;

function createApp(catalog = createKinopoisk(), storage = createUserStorage(), fetchImage = fetch) {
  const app = express();
  const buildDirectory = path.resolve(__dirname, '../build');
  const indexFile = path.join(buildDirectory, 'index.html');

  function sendError(response, error) {
    if (error instanceof KinopoiskError) {
      if (error.retryAt) response.set('Retry-After', String(Math.ceil((error.retryAt - Date.now()) / 1000)));
      return response.status(error.status).json({ message: error.message });
    }
    return response.status(502).json({ message: 'Не удалось получить данные фильма.' });
  }

  const { router, resolveFilm } = createAccountRoutes(storage, catalog);
  app.use('/api', express.json({ limit: '3mb' }), router);

  app.get('/api/films', async (request, response) => {
    const state = await storage.read();
    response.set('X-Catalog-Status', catalog.getStatus()).json([...catalog.list(), ...state.films]);
  });

  app.get('/api/films/search', async (request, response) => {
    const query = typeof request.query.q === 'string' ? request.query.q.trim() : '';
    if (query.length < 2 || query.length > 100) {
      return response.status(400).json({ message: 'Введите от 2 до 100 символов для поиска на Кинопоиске.' });
    }
    try {
      return response.json(await catalog.search(query));
    } catch (error) {
      return sendError(response, error);
    }
  });

  app.get('/api/films/:filmId', async (request, response) => {
    try {
      const film = await resolveFilm(request.params.filmId);
      if (film) return response.json(film);
      return response.status(404).json({ message: 'Фильм не найден.' });
    } catch (error) {
      return sendError(response, error);
    }
  });

  app.get('/api/kinopoisk/images/*file', async (request, response) => {
    const url = imageTarget(request.params.file.join('/'));
    if (!url) return response.sendStatus(404);
    const connection = new AbortController();
    const abort = () => connection.abort();
    response.once('close', abort);
    try {
      // Общий таймаут на все переходы и чтение изображения при одновременной загрузке сетки.
      const signal = AbortSignal.any([connection.signal, AbortSignal.timeout(25000)]);
      async function loadImage(address) {
        const options = { signal, redirect: 'manual' };
        try {
          return await fetchImage(address, options);
        } catch (error) {
          if (signal.aborted || error.cause?.code !== 'UND_ERR_CONNECT_TIMEOUT') throw error;
          return fetchImage(address, options);
        }
      }
      let image = await loadImage(url);
      // Постер проходит через st.kp.yandex.net, затем через CDN. Проверяем каждый переход.
      for (let hop = 0; hop < 2 && image.status >= 300 && image.status < 400; hop += 1) {
        const target = image.headers.get('location');
        await image.body?.cancel().catch(() => {});
        const poster = /^https:\/\/st\.kp\.yandex\.net\/images\/(film_big\/|film_iphone\/iphone360_)\d{1,9}\.jpg$/;
        if (!poster.test(target) && !imageUrl(target)) return response.sendStatus(502);
        image = await loadImage(target);
      }
      const mime = image.headers.get('content-type')?.split(';')[0];
      if (!image.ok || !image.body || !['image/jpeg', 'image/png', 'image/webp'].includes(mime)) {
        await image.body?.cancel().catch(() => {});
        return response.sendStatus(image.status === 404 ? 404 : 502);
      }
      // Читаем ограниченный объём до отправки, чтобы отмена CDN не роняла поток ответа Express.
      const chunks = [];
      let total = 0;
      for await (const chunk of image.body) {
        total += chunk.byteLength;
        if (total > maxImageBytes) throw new Error('Изображение Кинопоиска слишком большое.');
        chunks.push(chunk);
      }
      if (!response.destroyed) {
        response.set('Cache-Control', 'public, max-age=86400').set('X-Content-Type-Options', 'nosniff').type(mime).send(Buffer.concat(chunks, total));
      }
    } catch {
      if (!response.headersSent && !response.destroyed) response.sendStatus(502);
    } finally {
      response.removeListener('close', abort);
    }
  });

  app.use('/api', (request, response) => {
    response.status(404).json({ message: 'Запрошенный ресурс не найден.' });
  });

  app.use('/api', (error, request, response, next) => {
    if (response.headersSent) return next(error);
    if (error instanceof ApiError) return response.status(error.status).json({ message: error.message });
    if (error instanceof KinopoiskError) return sendError(response, error);
    if (error.type === 'entity.too.large') return response.status(413).json({ message: 'Запрос слишком большой.' });
    if (error.type === 'entity.parse.failed') return response.status(400).json({ message: 'Некорректный формат данных.' });
    console.error('Ошибка обработки запроса:', error.code || error.name);
    return response.status(500).json({ message: 'Не удалось обработать запрос. Попробуйте ещё раз.' });
  });

  if (existsSync(indexFile)) {
    app.use(express.static(buildDirectory));
    app.get(/.*/, (request, response, next) => {
      if (path.extname(request.path) || !request.accepts('html')) return next();
      return response.sendFile(indexFile);
    });
  }

  return app;
}

if (require.main === module) {
  const envPath = path.join(__dirname, '.env');
  const config = existsSync(envPath) ? parseEnv(readFileSync(envPath, 'utf8')) : {};
  const catalog = createKinopoisk({ apiKey: config.KINOPOISK_API_KEY?.trim() });
  const port = Number(process.env.API_PORT || config.API_PORT || 3001);
  createApp(catalog).listen(port, '127.0.0.1', () => {
    console.log(`PostCinenma: http://127.0.0.1:${port}`);
    void catalog.start();
    setInterval(() => { void catalog.synchronize(); }, 60 * 60 * 1000).unref();
  });
}

module.exports = { createApp };
