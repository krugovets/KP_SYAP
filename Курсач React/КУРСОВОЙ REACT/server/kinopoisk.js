const { readFile, mkdir, writeFile, rename, rm } = require('node:fs/promises');
const path = require('node:path');
const seed = require('./seed/films.json');

const DAY = 24 * 60 * 60 * 1000;
const localById = new Map(seed.map((film) => [film.kinopoiskId, film]));
const genresInCatalog = { мультфильм: 'Анимация', 'научная фантастика': 'Фантастика' };
const months = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

class KinopoiskError extends Error {
  constructor(status, message, retryAt) {
    super(message);
    this.status = status;
    this.retryAt = retryAt;
  }
}

// Прокси принимает только известные пути постеров и обложек. Ключ на CDN не отправляем.
function imageOrigin(file) {
  if (/^get-(kinopoisk-image|ott)\/\d{1,12}\/[\w-]{1,100}\/[\w-]{1,32}$/.test(file)) {
    return 'https://avatars.mds.yandex.net/';
  }
  if (/^posters\/kp(_small)?\/\d{1,9}\.jpg$/.test(file)) {
    return 'https://kinopoiskapiunofficial.tech/images/';
  }
  return null;
}

function imageUrl(url) {
  if (typeof url !== 'string') return undefined;
  // Обложки с региональных узлов Яндекса доступны по тому же пути на основном CDN.
  const canonical = url.replace(/^https:\/\/[a-z0-9-]+\.svc\.cdn\.yandex\.net\//, 'https://avatars.mds.yandex.net/');
  const match = canonical.match(/^https:\/\/[^/]+\/(?:images\/)?([^?#]+)$/);
  if (match && imageOrigin(match[1]) + match[1] === canonical) return '/api/kinopoisk/images/' + match[1];
  return undefined;
}

function imageTarget(file) {
  // У 35 локальных фильмов уже есть прямой путь на CDN без двух перенаправлений.
  const poster = file.match(/^posters\/kp\/(\d{1,9})\.jpg$/);
  const local = poster && localById.get(Number(poster[1]));
  if (local?.posterUrl) file = local.posterUrl.slice('/api/kinopoisk/images/'.length);
  // Оригиналы обложек могут превышать лимит прокси в 4 МБ.
  if (file.startsWith('get-ott/')) file = file.replace(/\/orig$/, '/960x540');
  const origin = imageOrigin(file);
  return origin && origin + file;
}

function filmFromKinopoisk(data, staff, shelves, releaseDate) {
  const local = localById.get(data.kinopoiskId);
  const title = data.nameRu || data.nameOriginal || data.nameEn || local?.title;
  if (!title || !Array.isArray(staff)) throw new KinopoiskError(502, 'Неполные данные фильма.');
  const directors = staff.filter((person) => person.professionKey === 'DIRECTOR');
  const actors = staff.filter((person) => person.professionKey === 'ACTOR').slice(0, 10);
  const names = (people) => people.map((person) => person.nameRu || person.nameEn).filter(Boolean);
  const genres = (data.genres || []).map((item) => item.genre?.trim().toLowerCase()).filter(Boolean)
    .map((name) => genresInCatalog[name] || name.charAt(0).toUpperCase() + name.slice(1));
  const rating = data.ratingKinopoisk;

  return {
    ...local,
    id: local?.id || 'kp-' + data.kinopoiskId,
    kinopoiskId: data.kinopoiskId,
    source: 'kinopoisk',
    title,
    originalTitle: data.nameOriginal || local?.originalTitle,
    englishTitle: data.nameEn || local?.englishTitle,
    titleAliases: [local?.title, local?.originalTitle, data.nameRu, data.nameEn, data.nameOriginal].filter(Boolean),
    description: data.description || data.shortDescription || local?.description,
    releaseDate,
    year: local?.year || data.year,
    genres: genres.length ? genres : local?.genres || [],
    director: names(directors).join(', ') || local?.director,
    cast: actors.length ? names(actors) : local?.cast || [],
    peopleAliases: [...directors, ...actors].flatMap((person) => [person.nameRu, person.nameEn]).filter(Boolean),
    runtime: data.filmLength > 0 ? data.filmLength : undefined,
    rating: Number.isFinite(rating) && rating > 0 && rating <= 10 ? rating : undefined,
    voteCount: data.ratingKinopoiskVoteCount || undefined,
    posterUrl: imageUrl(data.posterUrl) || imageUrl(data.posterUrlPreview) || local?.posterUrl,
    backdropUrl: imageUrl(data.coverUrl),
    posterCreditUrl: 'https://www.kinopoisk.ru/film/' + data.kinopoiskId + '/',
    shelves,
  };
}

function createKinopoisk({
  apiKey,
  cachePath = path.join(__dirname, 'data', 'kinopoisk-catalog.json'),
  fetcher = fetch,
} = {}) {
  let imported = [];
  let fetchedAt = 0;
  let syncInProgress;
  let searchInProgress = false;
  let retryAt = 0;
  let authBlockedUntil = 0;
  let status = apiKey ? 'syncing' : 'disabled';
  const searchResults = new Map();
  const detailRequests = new Map();

  let nextRequestAt = 0;
  async function request(endpoint, params = {}) {
    // Синхронизация и поиск делят лимит запросов одного ключа.
    const now = Date.now();
    const startAt = Math.max(now, nextRequestAt);
    nextRequestAt = startAt + 120;
    if (startAt > now) await new Promise((resolve) => setTimeout(resolve, startAt - now));
    if (Date.now() < authBlockedUntil) {
      throw new KinopoiskError(502, 'Кинопоиск отклонил ключ API. Проверьте настройки сервера.');
    }
    if (Date.now() < retryAt) {
      throw new KinopoiskError(429, 'Кинопоиск временно ограничил запросы.', retryAt);
    }

    const url = new URL('https://kinopoiskapiunofficial.tech/api/' + endpoint);
    url.search = new URLSearchParams(params);

    let response;
    try {
      response = await fetcher(url, {
        headers: { Accept: 'application/json', 'X-API-KEY': apiKey },
        signal: AbortSignal.timeout(6000),
        redirect: 'error',
      });
    } catch {
      throw new KinopoiskError(502, 'Кинопоиск временно недоступен.');
    }

    if (response.status === 402) {
      retryAt = Date.now() + DAY;
      throw new KinopoiskError(429, 'Исчерпан лимит запросов Кинопоиска.', retryAt);
    }
    if (response.status === 429) {
      const header = response.headers.get('retry-after');
      const delay = header && /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
      retryAt = Date.now() + Math.max(1000, Number.isFinite(delay) ? delay : 60_000);
      throw new KinopoiskError(429, 'Кинопоиск временно ограничил запросы.', retryAt);
    }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        authBlockedUntil = Date.now() + DAY;
        throw new KinopoiskError(502, 'Кинопоиск отклонил ключ API. Проверьте настройки сервера.');
      }
      throw new KinopoiskError(response.status === 404 ? 404 : 502, 'Кинопоиск не вернул данные.');
    }
    try {
      return await response.json();
    } catch {
      throw new KinopoiskError(502, 'Кинопоиск вернул некорректный ответ.');
    }
  }

  async function getDetails(id, shelves = [], releaseDate) {
    const data = await request('v2.2/films/' + id);
    if (data?.kinopoiskId !== id) throw new KinopoiskError(502, 'Некорректный ответ Кинопоиска.');
    if (data.type !== 'FILM' || data.serial || /^nc-?17$/i.test(data.ratingMpaa)
      || data.genres?.some((item) => item.genre?.toLowerCase() === 'для взрослых')) {
      throw new KinopoiskError(404, 'Фильм не найден.');
    }
    // В локальном каталоге уже есть режиссёры и актёры.
    let staff = [];
    if (!localById.has(id)) {
      try {
        staff = await request('v1/staff', { filmId: id });
      } catch (error) {
        if (error.status !== 404) throw error;
      }
    }
    return filmFromKinopoisk(data, staff, shelves, releaseDate);
  }

  async function items(endpoint, params) {
    const data = await request('v2.2/films' + endpoint, params);
    if (!Array.isArray(data?.items)) throw new KinopoiskError(502, 'Кинопоиск вернул неполный список фильмов.');
    return data.items.filter((item) => Number.isSafeInteger(item?.kinopoiskId) && item.kinopoiskId > 0
      && (!item.type || item.type === 'FILM'));
  }

  async function readCache() {
    try {
      const cache = JSON.parse(await readFile(cachePath, 'utf8'));
      if (Array.isArray(cache.films) && cache.films.length
        && cache.films.every((film) => film?.id && Number.isSafeInteger(film.kinopoiskId) && Array.isArray(film.genres))
        && Number.isFinite(cache.fetchedAt)) {
        imported = cache.films;
        fetchedAt = cache.fetchedAt;
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Не удалось прочитать локальный кеш Кинопоиска.');
    }
  }

  async function updateCatalog() {
    status = 'syncing';
    try {
      const movies = new Map();
      function addShelf(shelf, films) {
        for (const { kinopoiskId, premiereRu } of films.slice(0, 5)) {
          const entry = movies.get(kinopoiskId) || { shelves: [] };
          if (!entry.shelves.includes(shelf)) entry.shelves.push(shelf);
          if (premiereRu) entry.releaseDate = premiereRu;
          movies.set(kinopoiskId, entry);
        }
      }

      addShelf('popular', await items('/collections', { type: 'TOP_POPULAR_MOVIES', page: 1 }));
      const today = new Date().toISOString().slice(0, 10);
      const premieres = [];
      // Российские премьеры приходят по календарным месяцам, включая повторы проката.
      for (const offset of [-1, 0, 1]) {
        const month = new Date(today);
        month.setUTCDate(1);
        month.setUTCMonth(month.getUTCMonth() + offset);
        premieres.push(...await items('/premieres', {
          year: month.getUTCFullYear(), month: months[month.getUTCMonth()],
        }));
      }
      const dated = premieres.filter(({ premiereRu }) => /^\d{4}-\d{2}-\d{2}$/.test(premiereRu)
        && Number.isFinite(Date.parse(premiereRu))).sort((a, b) => a.premiereRu.localeCompare(b.premiereRu));
      addShelf('recent', dated.filter((film) => film.premiereRu <= today).reverse());
      addShelf('upcoming', dated.filter((film) => film.premiereRu > today));

      // Обновляем и резервные карточки, сохраняя прежние адреса и пользовательские связи.
      for (const id of localById.keys()) if (!movies.has(id)) movies.set(id, { shelves: [] });

      // Сначала полностью собираем новый каталог, затем заменяем сохранённую копию.
      const films = [];
      for (const [id, { shelves, releaseDate }] of movies) {
        try {
          films.push(await getDetails(id, shelves, releaseDate));
        } catch (error) {
          if (error.status !== 404) throw error;
        }
      }
      if (!films.length) throw new KinopoiskError(502, 'Кинопоиск не вернул фильмы.');

      const timestamp = Date.now();
      const temporaryPath = cachePath + '.tmp';
      try {
        await mkdir(path.dirname(cachePath), { recursive: true });
        await writeFile(temporaryPath, JSON.stringify({ fetchedAt: timestamp, films }), 'utf8');
        await rename(temporaryPath, cachePath);
      } catch {
        await rm(temporaryPath, { force: true }).catch(() => {});
        console.warn('Кеш Кинопоиска остался доступен только в памяти.');
      }
      imported = films;
      fetchedAt = timestamp;
      status = 'ready';
    } catch {
      status = imported.length ? 'stale' : 'unavailable';
      console.warn('Обновление Кинопоиска завершилось ошибкой. Используется сохранённый каталог.');
    }
  }

  function synchronize() {
    if (!apiKey || Date.now() - fetchedAt < DAY || Date.now() < Math.max(retryAt, authBlockedUntil)) {
      return Promise.resolve();
    }
    if (!syncInProgress) {
      syncInProgress = updateCatalog().finally(() => { syncInProgress = undefined; });
    }
    return syncInProgress;
  }

  async function start() {
    if (!apiKey) return;
    await readCache();
    if (imported.length && Date.now() - fetchedAt < DAY) status = 'ready';
    await synchronize();
  }

  function list() {
    const byId = new Map(seed.map((film) => [film.id, film]));
    for (const film of imported) byId.set(film.id, film);
    return [...byId.values()];
  }

  async function search(query, year) {
    if (!apiKey) throw new KinopoiskError(503, 'Поиск на Кинопоиске недоступен без ключа.');
    if (searchInProgress) throw new KinopoiskError(429, 'Подождите завершения поиска на Кинопоиске.');
    searchInProgress = true;
    try {
      const results = await items('', {
        keyword: query, type: 'FILM', page: 1, ...(year ? { yearFrom: year, yearTo: year } : {}),
      });
      const ids = [...new Set(results.map((item) => item.kinopoiskId))].slice(0, 5);
      const known = new Map(imported.map((film) => [film.kinopoiskId, film]));
      const films = [];
      for (const id of ids) {
        try {
          const film = known.get(id) || searchResults.get(id) || await getDetails(id);
          films.push(film);
          searchResults.delete(id);
          searchResults.set(id, film);
          if (searchResults.size > 30) searchResults.delete(searchResults.keys().next().value);
        } catch (error) {
          if (error.status !== 404) throw error;
        }
      }
      return films;
    } finally {
      searchInProgress = false;
    }
  }

  async function findFilm(id) {
    const film = list().find((item) => item.id === id);
    if (film) return film.source === 'kinopoisk' ? film : searchResults.get(film.kinopoiskId) || film;
    if (!/^kp-[1-9]\d{0,8}$/.test(id)) return null;
    const remoteId = Number(id.slice(3));
    const known = localById.get(remoteId);
    if (known) return list().find((item) => item.id === known.id);
    if (!apiKey) return null;
    if (searchResults.has(remoteId)) return searchResults.get(remoteId);
    if (!detailRequests.has(remoteId)) {
      if (detailRequests.size >= 2) throw new KinopoiskError(429, 'Слишком много запросов фильмов. Попробуйте ещё раз.');
      detailRequests.set(remoteId, getDetails(remoteId).finally(() => detailRequests.delete(remoteId)));
    }
    return detailRequests.get(remoteId);
  }

  return { start, synchronize, list, search, findFilm, getStatus: () => status };
}

module.exports = { createKinopoisk, KinopoiskError, imageTarget, imageUrl };
