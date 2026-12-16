import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useLocation } from 'react-router-dom';
import { RotateCcw, Search } from 'lucide-react';
import { changeCriteria, resetCriteria, sortLabels } from './store';
import { selectCatalogMatches, selectCatalogOptions, selectCriteria } from './catalogSelectors';
import { FilmGrid, RandomFilm } from './Films';
import styles from './CatalogBrowser.module.css';
import shared from './App.module.css';

const providerMessages = {
  syncing: 'Обновляем каталог из Кинопоиска. Фильмы уже доступны.',
  stale: 'Кинопоиск временно недоступен. Показаны сохранённые фильмы.',
  unavailable: 'Кинопоиск временно недоступен. Показан доступный каталог.',
};

export default function CatalogBrowser() {
  const dispatch = useDispatch();
  const { hash, key } = useLocation();
  const criteria = useSelector(selectCriteria);
  const providerStatus = useSelector((state) => state.catalog.providerStatus);
  const [search, setSearch] = useState(null);
  const request = useRef(null);
  const searchInput = useRef(null);
  const query = criteria.query.trim();
  const activeSearch = search?.query === query ? search : null;
  const results = useSelector((state) => selectCatalogMatches(state, activeSearch));
  const options = useSelector((state) => selectCatalogOptions(state, activeSearch));

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (hash === '#catalog-search') searchInput.current?.focus();
  }, [hash, key]);

  function updateCriteria(event) {
    const { name, value } = event.target;
    if (name === 'query') {
      request.current?.abort();
      setSearch(null);
    }
    dispatch(changeCriteria({ [name]: value }));
  }

  function reset() {
    request.current?.abort();
    setSearch(null);
    dispatch(resetCriteria());
  }

  async function searchKinopoisk(event) {
    event.preventDefault();
    if (providerStatus === 'disabled' || query.length < 2 || activeSearch?.loading) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setSearch({ query, loading: true });
    try {
      const response = await fetch('/api/films/search?' + new URLSearchParams({ q: query }), {
        signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      if (!controller.signal.aborted) setSearch({ query, films: data });
    } catch (error) {
      if (!controller.signal.aborted) {
        setSearch({ query, error: error.message && error.name === 'Error'
          ? error.message
          : 'Не удалось выполнить поиск на Кинопоиске. Местный каталог доступен.' });
      }
    }
  }

  return (
    <>
      <form className={styles.toolbar} onSubmit={searchKinopoisk} aria-label="Поиск и фильтры">
        <label className={styles.searchLabel}>
          <span>Поиск фильмов</span>
          <span className={styles.searchField}>
            <Search size={20} aria-hidden="true" />
            <input id="catalog-search" ref={searchInput} type="search" name="query" maxLength={100} value={criteria.query}
              onChange={updateCriteria} placeholder="Название, режиссёр или актёр" />
          </span>
        </label>
        {providerStatus !== 'disabled' && (
          <button type="submit" className={shared.secondaryButton}
            disabled={query.length < 2 || activeSearch?.loading}>
            Искать по названию на Кинопоиске
          </button>
        )}
        <div className={styles.filters}>
          <label>Жанр
            <select name="genre" value={criteria.genre} onChange={updateCriteria}>
              <option value="">Все жанры</option>
              {options.genres.map((genre) => <option key={genre}>{genre}</option>)}
            </select>
          </label>
          <label>Год
            <select name="year" value={criteria.year} onChange={updateCriteria}>
              <option value="">Любой год</option>
              {options.years.map((year) => <option key={year}>{year}</option>)}
            </select>
          </label>
          <label>Рейтинг Кинопоиска
            <select name="minRating" value={criteria.minRating} onChange={updateCriteria}
              aria-describedby={options.hasRatings ? undefined : 'rating-help'}>
              <option value="">Любой рейтинг</option>
              {Array.from({ length: 10 }, (_, index) => index + 1)
                .map((rating) => <option key={rating} value={rating}>От {rating}</option>)}
            </select>
          </label>
          <label>Сортировка
            <select name="sort" value={criteria.sort} onChange={updateCriteria}>
              {Object.entries(sortLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        {!options.hasRatings && <p id="rating-help" className={styles.ratingHelp}>В доступном каталоге пока нет оценок Кинопоиска.</p>}
        <button type="button" className={styles.reset} onClick={reset}>
          <RotateCcw size={16} aria-hidden="true" /> Сбросить фильтры
        </button>
      </form>
      {providerMessages[providerStatus] && <p className={styles.message} role="status">{providerMessages[providerStatus]}</p>}
      {activeSearch?.loading && <p className={styles.message} role="status">Ищем фильмы на Кинопоиске…</p>}
      {activeSearch?.error && <p className={styles.message} role="alert">{activeSearch.error}</p>}
      {activeSearch?.films?.length === 0 && <p className={styles.message} role="status">На Кинопоиске ничего не найдено.</p>}
      <div className={styles.resultsHeading}>
        <p aria-live="polite">Найдено фильмов: <strong>{results.length}</strong></p>
        <RandomFilm films={results} />
      </div>
      {results.length ? <FilmGrid films={results} /> : (
        <div className={shared.notice}>
          <h2>Фильмы не найдены</h2>
          <p>Проверьте написание имени или названия либо измените фильтры.</p>
          <button type="button" className={shared.secondaryButton} onClick={reset}>Очистить поиск и фильтры</button>
        </div>
      )}
    </>
  );
}
