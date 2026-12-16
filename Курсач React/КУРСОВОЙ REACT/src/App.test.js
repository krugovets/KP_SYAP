import { fireEvent, render, screen, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import seed from '../server/seed/films.json';
import App from './App';
import { createStore } from './store';

const initialFetch = global.fetch;

afterEach(() => {
  global.fetch = initialFetch;
  window.localStorage.clear();
});

function renderPage(path = '/') {
  const fetchCatalog = global.fetch;
  global.fetch = (url, ...options) => {
    if (url === '/api/auth/me') return Promise.resolve(catalogResponse(null));
    if (url.endsWith('/activity')) {
      return Promise.resolve(catalogResponse({ reviews: [], comments: [] }));
    }
    return fetchCatalog(url, ...options);
  };
  Object.assign(global.fetch, fetchCatalog);
  return render(
    <Provider store={createStore()}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <App />
      </MemoryRouter>
    </Provider>
  );
}

function catalogResponse(films = seed) {
  return { ok: true, json: async () => films };
}

test('показывает подборки на главной и открывает карточку из каталога', async () => {
  global.fetch = jest.fn().mockResolvedValue(catalogResponse());
  renderPage();

  const popular = await screen.findByRole('region', { name: 'Популярное' });
  expect(within(popular).getAllByRole('link')).toHaveLength(6);
  expect(screen.getByRole('region', { name: 'Новинки каталога' })).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Подборки' })).toBeTruthy();
  expect(screen.getByText('Круговец Руслан Николаевич')).toBeTruthy();
  expect(global.fetch).toHaveBeenCalledWith('/api/films');

  fireEvent.click(screen.getByRole('link', { name: 'Открыть каталог' }));
  expect(await screen.findByRole('heading', { name: 'Каталог фильмов' })).toBeTruthy();
  expect(screen.getAllByRole('listitem')).toHaveLength(seed.length);
  fireEvent.click(screen.getByRole('link', { name: /Интерстеллар/ }));
  expect(await screen.findByRole('heading', { name: 'Интерстеллар' })).toBeTruthy();
  expect(screen.getByText('Кристофер Нолан')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Страница фильма на Кинопоиске' }).getAttribute('href'))
    .toBe('https://www.kinopoisk.ru/film/258687/');
  expect(document.title).toBe('Интерстеллар | PostCinenma');
});

test('после ошибки повторяет запрос и показывает пустой каталог', async () => {
  global.fetch = jest.fn()
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce(catalogResponse([]));

  renderPage('/catalog');

  expect(screen.getByRole('status').textContent).toBe('Загружаем фильмы…');
  expect(await screen.findByRole('alert')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  expect(await screen.findByText('В каталоге пока нет фильмов.')).toBeTruthy();
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('открывает редакционную подборку по прямой ссылке', async () => {
  global.fetch = jest.fn().mockResolvedValue(catalogResponse());
  renderPage('/collections/animation');

  expect(screen.getByRole('heading', { name: 'Миры анимации' })).toBeTruthy();
  expect(await screen.findByRole('link', { name: /Дикий робот/ })).toBeTruthy();
  expect(screen.getAllByRole('listitem')).toHaveLength(5);
});

test('показывает страницу 404 для неизвестного маршрута', async () => {
  global.fetch = jest.fn().mockImplementation(() => new Promise(() => {}));
  renderPage('/missing');

  expect(screen.getByRole('heading', { name: 'Страница не найдена' })).toBeTruthy();
  expect(within(screen.getByRole('main')).getByRole('link', { name: 'Каталог' })).toBeTruthy();
  expect(document.title).toBe('Страница не найдена | PostCinenma');
});

function setControl(name, value) {
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
}

function resultTitles() {
  return within(screen.getByRole('main')).getAllByRole('listitem').map((item) =>
    within(item).getByRole('link').getAttribute('href')
  );
}

test('фильтрует поиск по русскому и английскому названию, режиссёру и актёрам', async () => {
  global.fetch = jest.fn().mockResolvedValue(catalogResponse());
  renderPage('/catalog');
  await screen.findByRole('searchbox');

  for (const [query, id] of [
    ['прибытие', 'arrival'],
    ['Arrival', 'arrival'],
    ['Дени Вильнев', 'arrival'],
    ['Эми Адамс', 'arrival'],
  ]) {
    setControl('Поиск фильмов', query);
    expect(resultTitles()).toContain('/films/' + id);
    expect(resultTitles()).not.toContain('/films/interstellar');
  }

  setControl('Поиск фильмов', 'такого фильма нет');
  expect(screen.getByRole('heading', { name: 'Фильмы не найдены' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Случайный фильм' }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Очистить поиск и фильтры' }));
  expect(resultTitles()).toHaveLength(35);
});

function rankedFilms() {
  return [
    { ...seed[0], id: 'alpha', title: 'Альфа', year: 2020, releaseDate: '2020-03-01', genres: ['Драма'], rating: 7 },
    { ...seed[1], id: 'beta', title: 'Бета', year: 2020, releaseDate: '2020-12-01', genres: ['Драма'], rating: 9 },
    { ...seed[2], id: 'gamma', title: 'Гамма', year: 2023, releaseDate: '2023-02-01', genres: ['Фантастика'], rating: 8 },
    { ...seed[3], id: 'delta', rating: undefined, title: 'Дельта', year: 2019, genres: ['Драма'] },
  ];
}

test('применяет сортировки, сочетает жанр, год и рейтинг и выбирает фильм из результатов', async () => {
  global.fetch = jest.fn().mockResolvedValue(catalogResponse(rankedFilms()));
  renderPage('/catalog');
  await screen.findByRole('searchbox');

  for (const [sort, ids] of [
    ['newest', ['gamma', 'beta', 'alpha', 'delta']],
    ['oldest', ['delta', 'alpha', 'beta', 'gamma']],
    ['rating', ['beta', 'gamma', 'alpha', 'delta']],
    ['title', ['alpha', 'beta', 'gamma', 'delta']],
  ]) {
    setControl('Сортировка', sort);
    expect(resultTitles()).toEqual(ids.map((id) => '/films/' + id));
  }
  expect(window.localStorage.getItem('postcinenma.catalog-sort')).toBe('title');
  const randomButton = screen.getByRole('button', { name: 'Случайный фильм' });
  fireEvent.click(randomButton);
  expect(screen.getByRole('link', { name: /^[АБГД]\S+ · \d{4}$/ })).toBeTruthy();

  setControl('Жанр', 'Драма');
  setControl('Год', '2020');
  setControl('Рейтинг Кинопоиска', '8');
  expect(resultTitles()).toEqual(['/films/beta']);
  fireEvent.click(randomButton);
  fireEvent.click(screen.getByRole('link', { name: 'Бета · 2020' }));
  expect(await screen.findByRole('heading', { name: 'Бета' })).toBeTruthy();
});

test('добавляет результат поиска Кинопоиска и показывает его карточку', async () => {
  const film = { ...seed[0], id: 'kp-901', source: 'kinopoisk', title: 'Результат Кинопоиска', rating: 8 };
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ...catalogResponse(), headers: { get: () => 'ready' } })
    .mockResolvedValueOnce(catalogResponse([film]));
  renderPage('/catalog');

  await screen.findByRole('searchbox');
  setControl('Поиск фильмов', 'Remote & Film');
  fireEvent.click(screen.getByRole('button', { name: 'Искать по названию на Кинопоиске' }));
  const link = await screen.findByRole('link', { name: /Результат Кинопоиска/ });
  expect(global.fetch.mock.calls[1][0]).toBe('/api/films/search?q=Remote+%26+Film');
  fireEvent.click(link);
  expect(await screen.findByRole('heading', { name: 'Результат Кинопоиска' })).toBeTruthy();
});

test('прямая ссылка открывает внешний фильм без состояния перехода из поиска', async () => {
  const film = { id: 'kp-901', kinopoiskId: 901, source: 'kinopoisk', title: 'Новый фильм', genres: [] };
  global.fetch = jest.fn()
    .mockResolvedValueOnce(catalogResponse())
    .mockResolvedValueOnce(catalogResponse(film));
  renderPage('/films/kp-901');
  expect(await screen.findByRole('heading', { name: 'Новый фильм' })).toBeTruthy();
  expect(global.fetch.mock.calls[1][0]).toBe('/api/films/kp-901');
});

test('после ошибки Кинопоиска остаются доступны локальные результаты', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ...catalogResponse(), headers: { get: () => 'ready' } })
    .mockResolvedValueOnce({ ok: false, json: async () => ({ message: 'Кинопоиск временно ограничил запросы.' }) });
  renderPage('/catalog');
  await screen.findByRole('searchbox');
  setControl('Поиск фильмов', 'Arrival');
  fireEvent.click(screen.getByRole('button', { name: 'Искать по названию на Кинопоиске' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Кинопоиск временно ограничил запросы.');
  expect(resultTitles()).toEqual(['/films/arrival']);
});
