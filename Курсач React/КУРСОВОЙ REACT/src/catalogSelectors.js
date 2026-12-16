import { createSelector } from 'reselect';
import { selectFilms } from './store';

const alphabetical = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });

export function releaseOrder(film) {
  return film.releaseDate || (film.year ? String(film.year) : '');
}

function normalize(text) {
  return String(text || '').toLocaleLowerCase('ru').replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function compareFilms(first, second, sort) {
  const titleOrder = alphabetical.compare(first.title, second.title);
  if (sort === 'title') return titleOrder;
  if (sort === 'rating') return (second.rating ?? -1) - (first.rating ?? -1) || titleOrder;

  const firstDate = releaseOrder(first);
  const secondDate = releaseOrder(second);
  if (!firstDate || !secondDate) return Number(!firstDate) - Number(!secondDate) || titleOrder;
  const direction = sort === 'oldest' ? 1 : -1;
  return direction * alphabetical.compare(firstDate, secondDate) || titleOrder;
}

export const selectCriteria = createSelector(
  [(state) => state.catalog.criteria],
  (criteria) => criteria.toObject()
);

const selectSearchIndex = createSelector([selectFilms], (films) => films.map((film) => ({
  film,
  text: normalize([
    film.title, film.originalTitle, film.englishTitle, ...(film.titleAliases || []),
    film.director, ...(film.cast || []), ...(film.peopleAliases || []),
  ].join(' ')),
})));

export const selectCatalogMatches = createSelector(
  [selectSearchIndex, selectCriteria, (_, remote) => remote],
  (index, { query, genre, year, minRating, sort }, remote) => {
    const words = normalize(query).split(' ').filter(Boolean);
    const matches = new Map(index.filter(({ text }) => words.every((word) => text.includes(word)))
      .map(({ film }) => [film.id, film]));

    // Внешний поиск учитывает и альтернативные названия, которых может не быть в карточке.
    for (const film of remote?.films || []) matches.set(film.id, film);

    return [...matches.values()]
      .filter((film) => !genre || film.genres.includes(genre))
      .filter((film) => !year || String(film.year) === year)
      .filter((film) => !minRating || (film.rating != null && film.rating >= Number(minRating)))
      .sort((first, second) => compareFilms(first, second, sort));
  }
);

export const selectCatalogOptions = createSelector(
  [selectFilms, (_, remote) => remote],
  (films, remote) => {
    const available = [...films, ...(remote?.films || [])];
    return {
      genres: [...new Set(available.flatMap((film) => film.genres))].sort(alphabetical.compare),
      years: [...new Set(available.map((film) => film.year).filter(Boolean))].sort((a, b) => b - a),
      hasRatings: available.some((film) => film.rating != null),
    };
  }
);
