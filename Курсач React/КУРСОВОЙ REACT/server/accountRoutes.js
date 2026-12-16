const express = require('express');
const { randomUUID } = require('node:crypto');
const { authRoutes, requireUser } = require('./authRoutes');
const { ApiError, field, imageData, publicUser, sameFilm } = require('./userValidation');
const { validMediaName } = require('./userStorage');
const { profileCommunities, registerSocialRoutes } = require('./socialRoutes');

function requireRecord(record, message = 'Запись не найдена.') {
  if (!record) throw new ApiError(404, message);
  return record;
}

function checkOwner(record, userId) {
  if (record.userId !== userId) throw new ApiError(403, 'Изменять эту запись может только её автор.');
  return record;
}

function filmIndex(state, catalog) {
  return new Map(
    [...Object.values(state.referencedFilms), ...catalog.list(), ...state.films].map((film) => [film.id, film])
  );
}

function createAccountRoutes(storage, catalog) {
  const router = express.Router();
  authRoutes(router, storage);
  registerSocialRoutes(router, storage);

  async function resolveFilm(id) {
    const state = await storage.read();
    const known = filmIndex(state, catalog).get(id);
    return known || await catalog.findFilm(id);
  }

  async function requireFilm(id) {
    return requireRecord(await resolveFilm(id), 'Фильм не найден.');
  }

  router.get('/media/:filename', (request, response, next) => {
    const { filename } = request.params;
    if (!validMediaName(filename)) throw new ApiError(404, 'Изображение не найдено.');
    response.set('X-Content-Type-Options', 'nosniff');
    response.sendFile(filename, { root: storage.mediaDirectory, maxAge: 86400000 }, (error) => {
      if (error) next(new ApiError(404, 'Изображение не найдено.'));
    });
  });

  router.get('/profiles/:userId', async (request, response) => {
    const state = await storage.read();
    const user = requireRecord(state.users.find((item) => item.id === request.params.userId), 'Профиль не найден.');
    const index = filmIndex(state, catalog);
    const mine = (records) => records.filter((item) => item.userId === user.id);
    const list = (kind) => mine(state.lists).filter((item) => item.kind === kind)
      .map((item) => index.get(item.filmId)).filter(Boolean);
    const activity = (records) => mine(records).map((record) => ({ ...record, film: index.get(record.filmId) }));

    response.json({
      user: publicUser(user),
      ...(request.userId === user.id ? { email: user.email } : {}),
      films: mine(state.films),
      watchlist: list('watchlist'),
      watched: list('watched'),
      ratings: activity(state.ratings),
      reviews: activity(state.reviews),
      comments: activity(state.comments),
      ...profileCommunities(state, user.id),
      collections: mine(state.collections).map((collection) => ({
        id: collection.id, title: collection.title, description: collection.description, count: collection.filmIds.length,
      })),
    });
  });

  router.patch('/profiles/me', requireUser, async (request, response) => {
    const displayName = field(request.body?.displayName, 'Имя отображения', 60);
    const bio = field(request.body?.bio, 'О себе', 1000, 0);
    const avatar = imageData(request.body?.avatar);
    const avatarUrl = avatar && await storage.saveImage(avatar);
    let result;
    try {
      result = await storage.update((state) => {
        const user = requireRecord(state.users.find((item) => item.id === request.userId));
        const oldAvatar = user.avatarUrl;
        Object.assign(user, { displayName, bio });
        if (avatarUrl) user.avatarUrl = avatarUrl;
        return { user: { ...publicUser(user), email: user.email }, oldAvatar };
      });
    } catch (error) {
      if (avatarUrl) await storage.removeImage(avatarUrl).catch(() => {});
      throw error;
    }
    if (avatarUrl && result.oldAvatar) await storage.removeImage(result.oldAvatar).catch(() => {});
    response.json(result.user);
  });

  router.post('/films', requireUser, async (request, response) => {
    const body = request.body || {};
    const film = {
      id: randomUUID(),
      source: 'user',
      userId: request.userId,
      title: field(body.title, 'Название', 150),
      originalTitle: field(body.originalTitle, 'Оригинальное название', 150, 0),
      year: Number(body.year),
      description: field(body.description, 'Описание', 4000),
      genres: [...new Set(textList(body.genres, 'Жанры', 8).map((genre) =>
        genre.charAt(0).toUpperCase() + genre.slice(1).toLowerCase()))],
      director: field(body.director, 'Режиссёр', 160),
      cast: textList(body.cast, 'Актёрский состав', 25),
    };
    if (!Number.isInteger(film.year) || film.year < 1888 || film.year > new Date().getFullYear() + 5) {
      throw new ApiError(400, 'Укажите год выпуска фильма.');
    }
    const poster = imageData(body.poster, true);
    const state = await storage.read();
    const duplicate = [...filmIndex(state, catalog).values()].find((item) => sameFilm(film, item));
    if (duplicate) throw new ApiError(409, 'Фильм с таким названием и годом уже есть в каталоге.');

    if (['ready', 'syncing', 'stale'].includes(catalog.getStatus())) {
      // Проверяем внешний каталог, включая записи, которые не попали на главные полки.
      for (const title of new Set([film.title, film.originalTitle].filter(Boolean))) {
        const matches = await catalog.search(title, film.year).catch(() => []);
        if (matches.some((item) => sameFilm(film, item))) {
          throw new ApiError(409, 'Фильм с таким названием и годом уже есть на Кинопоиске.');
        }
      }
    }

    film.posterUrl = await storage.saveImage(poster);
    try {
      await storage.update((draft) => {
        if ([...filmIndex(draft, catalog).values()].some((item) => sameFilm(film, item))) {
          throw new ApiError(409, 'Фильм с таким названием и годом уже есть в каталоге.');
        }
        draft.films.push(film);
      });
    } catch (error) {
      await storage.removeImage(film.posterUrl).catch(() => {});
      throw error;
    }
    response.status(201).json(film);
  });

  router.get('/films/:filmId/activity', async (request, response) => {
    const film = await requireFilm(request.params.filmId);
    const state = await storage.read();
    const userId = request.userId;
    const authors = new Map(state.users.map((user) => [user.id, publicUser(user)]));
    function entries(records) {
      return records.filter((item) => item.filmId === film.id).map((item) => ({
        ...item, author: authors.get(item.userId),
      })).reverse();
    }
    const ratings = state.ratings.filter((item) => item.filmId === film.id);
    response.json({
      ratingCount: ratings.length,
      average: ratings.length ? ratings.reduce((sum, item) => sum + item.value, 0) / ratings.length : null,
      ownRating: ratings.find((item) => item.userId === userId)?.value || null,
      reviews: entries(state.reviews),
      comments: entries(state.comments),
      list: state.lists.find((item) => item.userId === userId && item.filmId === film.id)?.kind || '',
      collections: state.collections.filter((item) => item.userId === userId).map((item) => ({
        id: item.id, title: item.title, contains: item.filmIds.includes(film.id),
      })),
      addedBy: authors.get(film.userId) || null,
    });
  });

  function mutateFilm(method, route, change, status = 200) {
    router[method]('/films/:filmId/' + route, requireUser, async (request, response) => {
      const film = await requireFilm(request.params.filmId);
      const result = await storage.update((state) => {
        state.referencedFilms[film.id] = film;
        return change(state, film.id, request);
      });
      response.status(status).json(result || { ok: true });
    });
  }

  mutateFilm('put', 'rating', (state, filmId, request) => {
    const value = request.body?.value;
    if (!Number.isInteger(value) || value < 1 || value > 10) throw new ApiError(400, 'Оценка должна быть целым числом от 1 до 10.');
    const match = state.ratings.find((item) => item.userId === request.userId && item.filmId === filmId);
    if (match) match.value = value;
    else state.ratings.push({ userId: request.userId, filmId, value });
  });

  mutateFilm('put', 'list', (state, filmId, request) => {
    const kind = request.body?.kind;
    if (!['watchlist', 'watched', ''].includes(kind)) throw new ApiError(400, 'Выберите список просмотра.');
    state.lists = state.lists.filter((item) => item.userId !== request.userId || item.filmId !== filmId);
    if (kind) state.lists.push({ userId: request.userId, filmId, kind });
  });

  for (const [kind, max] of Object.entries({ reviews: 4000, comments: 1000 })) {
    mutateFilm('post', kind, (state, filmId, request) => {
      const item = { id: randomUUID(), userId: request.userId, filmId, text: field(request.body?.text, 'Текст', max), createdAt: new Date().toISOString() };
      state[kind].push(item);
      return item;
    }, 201);
    mutateFilm('patch', kind + '/:entryId', (state, filmId, request) => {
      const item = checkOwner(requireRecord(state[kind].find((entry) => entry.id === request.params.entryId && entry.filmId === filmId)), request.userId);
      item.text = field(request.body?.text, 'Текст', max);
      item.updatedAt = new Date().toISOString();
    });
    mutateFilm('delete', kind + '/:entryId', (state, filmId, request) => {
      const item = checkOwner(requireRecord(state[kind].find((entry) => entry.id === request.params.entryId && entry.filmId === filmId)), request.userId);
      state[kind] = state[kind].filter((entry) => entry.id !== item.id);
    });
  }

  function collectionFields(body) {
    return { title: field(body?.title, 'Название коллекции', 100), description: field(body?.description, 'Описание', 1000, 0) };
  }

  router.get('/collections/:collectionId', async (request, response) => {
    const state = await storage.read();
    const collection = requireRecord(state.collections.find((item) => item.id === request.params.collectionId), 'Коллекция не найдена.');
    const index = filmIndex(state, catalog);
    const author = state.users.find((item) => item.id === collection.userId);
    response.json({ ...collection, author: publicUser(author), films: collection.filmIds.map((id) => index.get(id)).filter(Boolean) });
  });

  router.post('/collections', requireUser, async (request, response) => {
    const collection = { id: randomUUID(), userId: request.userId, ...collectionFields(request.body), filmIds: [] };
    await storage.update((state) => state.collections.push(collection));
    response.status(201).json(collection);
  });

  async function updateCollection(request, change) {
    return storage.update((state) => {
      const collection = checkOwner(requireRecord(state.collections.find((item) => item.id === request.params.collectionId)), request.userId);
      return change(collection, state);
    });
  }

  router.patch('/collections/:collectionId', requireUser, async (request, response) => {
    const fields = collectionFields(request.body);
    const collection = await updateCollection(request, (item) => Object.assign(item, fields));
    response.json(collection);
  });

  router.delete('/collections/:collectionId', requireUser, async (request, response) => {
    await updateCollection(request, (item, state) => {
      state.collections = state.collections.filter((entry) => entry.id !== item.id);
    });
    response.json({ ok: true });
  });

  router.put('/collections/:collectionId/films/:filmId', requireUser, async (request, response) => {
    const film = await requireFilm(request.params.filmId);
    await updateCollection(request, (item, state) => {
      if (!item.filmIds.includes(film.id)) item.filmIds.push(film.id);
      state.referencedFilms[film.id] = film;
    });
    response.json({ ok: true });
  });

  router.delete('/collections/:collectionId/films/:filmId', requireUser, async (request, response) => {
    await updateCollection(request, (item) => {
      item.filmIds = item.filmIds.filter((id) => id !== request.params.filmId);
    });
    response.json({ ok: true });
  });

  return { router, resolveFilm };
}

function textList(value, label, max) {
  const items = [...new Set(field(value, label, 1600).split(',').map((item) => item.trim()).filter(Boolean))];
  if (!items.length || items.length > max || items.some((item) => item.length > 100)) {
    throw new ApiError(400, `Поле «${label}» должно содержать от 1 до ${max} элементов через запятую.`);
  }
  return items;
}

module.exports = { createAccountRoutes };
