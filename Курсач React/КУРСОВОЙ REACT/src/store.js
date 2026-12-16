import { configureStore, createAsyncThunk, createSlice, isImmutableDefault, isPlain } from '@reduxjs/toolkit';
import * as Immutable from 'immutable';
import { createSelector } from 'reselect';
import { accountReducer } from './accountStore';

const defaultCriteria = Immutable.Map({ query: '', genre: '', year: '', minRating: '', sort: 'newest' });
const sortKey = 'postcinenma.catalog-sort';
export const sortLabels = {
  newest: 'Сначала новые',
  oldest: 'Сначала старые',
  rating: 'По рейтингу',
  title: 'По названию',
};

export const loadFilms = createAsyncThunk(
  'catalog/loadFilms',
  async () => {
    const response = await fetch('/api/films');
    if (!response.ok) throw new Error('Сервер вернул ошибку.');
    return { films: await response.json(), providerStatus: response.headers?.get('X-Catalog-Status') || 'disabled' };
  },
  // Сохраняем видимый каталог при обновлении Кинопоиска и не отправляем два запроса из StrictMode.
  { condition: (_, { getState }) => !getState().catalog.fetching }
);

const catalog = createSlice({
  name: 'catalog',
  initialState: { films: [], status: 'idle', providerStatus: 'disabled', fetching: false, criteria: defaultCriteria },
  reducers: {
    changeCriteria(state, action) {
      state.criteria = state.criteria.merge(action.payload);
    },
    resetCriteria(state) {
      state.criteria = defaultCriteria;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(loadFilms.pending, (state) => {
        state.fetching = true;
        if (state.status !== 'ready') state.status = 'loading';
      })
      .addCase(loadFilms.fulfilled, (state, action) => {
        state.fetching = false;
        state.films = action.payload.films;
        state.providerStatus = action.payload.providerStatus;
        state.status = 'ready';
      })
      .addCase(loadFilms.rejected, (state) => {
        state.fetching = false;
        if (state.status === 'ready') state.providerStatus = 'unavailable';
        else state.status = 'failed';
      });
  },
});

export const { changeCriteria, resetCriteria } = catalog.actions;

function storedSort() {
  try {
    const sort = window.localStorage.getItem(sortKey);
    return Object.hasOwn(sortLabels, sort) ? sort : defaultCriteria.get('sort');
  } catch {
    return defaultCriteria.get('sort');
  }
}

// Храним только предпочтение сортировки. Поиск и фильтры остаются в текущей сессии.
const persistSort = ({ getState }) => (next) => (action) => {
  const before = getState().catalog.criteria.get('sort');
  const result = next(action);
  const sort = getState().catalog.criteria.get('sort');
  if (sort !== before) {
    try {
      window.localStorage.setItem(sortKey, sort);
    } catch {
      // Настройка продолжает работать, если браузер заблокировал хранилище.
    }
  }
  return result;
};

export function createStore() {
  return configureStore({
    reducer: { catalog: catalog.reducer, account: accountReducer },
    preloadedState: {
      catalog: { ...catalog.getInitialState(), criteria: defaultCriteria.set('sort', storedSort()) },
    },
    devTools: process.env.NODE_ENV !== 'production' && {
      name: 'PostCinenma',
      serialize: { immutable: Immutable },
    },
    // Проверки продолжают обходить содержимое Immutable Map и обычных объектов.
    middleware: (getDefaultMiddleware) => getDefaultMiddleware({
      immutableCheck: { isImmutable: (value) => Immutable.isMap(value) || isImmutableDefault(value) },
      serializableCheck: {
        isSerializable: (value) => Immutable.isMap(value) || isPlain(value),
        getEntries: (value) => Immutable.isMap(value) ? Array.from(value.entries()) : Object.entries(value),
      },
    }).concat(persistSort),
  });
}

export const selectFilms = (state) => state.catalog.films;

function selectShelf(films, shelf) {
  const imported = films.filter((film) => film.shelves?.includes(shelf));
  if (imported.length) return imported;
  const local = films.filter((film) => film.shelf === shelf);
  if (shelf === 'recent') return local.sort((a, b) => b.year - a.year).slice(0, 5);
  return local;
}

export const selectHomeShelves = createSelector([selectFilms], (films) => ({
  featured: films.find((film) => film.id === 'interstellar'),
  popular: selectShelf(films, 'popular'),
  recent: selectShelf(films, 'recent'),
  upcoming: selectShelf(films, 'upcoming'),
}));
