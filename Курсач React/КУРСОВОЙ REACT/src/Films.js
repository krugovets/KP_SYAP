import { useState } from 'react';
import { ArrowRight, Clapperboard, Shuffle, Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import styles from './App.module.css';

export function FilmPoster({ film, eager = false }) {
  const [brokenUrl, setBrokenUrl] = useState(null);
  const [loadedUrl, setLoadedUrl] = useState(null);
  const available = film.posterUrl && brokenUrl !== film.posterUrl;
  const ready = available && loadedUrl === film.posterUrl;

  return (
    <div className={styles.poster}>
      {!ready && (
        <div className={styles.posterFallback} aria-hidden="true">
          <Clapperboard size={28} />
          <span>{film.title}</span>
        </div>
      )}
      {available && (
        <img className={ready ? styles.loadedPoster : undefined} src={film.posterUrl} alt=""
          loading={eager ? 'eager' : 'lazy'} onLoad={() => setLoadedUrl(film.posterUrl)}
          onError={() => setBrokenUrl(film.posterUrl)} />
      )}
    </div>
  );
}

export function FilmRating({ film }) {
  if (film.rating == null) return null;
  return (
    <span className={styles.rating}>
      <Star size={15} aria-hidden="true" />
      {film.rating.toLocaleString('ru', { maximumFractionDigits: 1 })}
      <span className={styles.ratingSource}>Кинопоиск</span>
    </span>
  );
}

export function FilmGrid({ films }) {
  return (
    <ul className={styles.filmGrid}>
      {films.map((film) => (
        <li key={film.id}>
          <Link className={styles.filmLink} to={'/films/' + film.id} state={{ film }}>
            <FilmPoster film={film} />
            <strong>{film.title}</strong>
            <span className={styles.meta}>{[film.year, film.genres[0]].filter(Boolean).join(' · ')}</span>
            <FilmRating film={film} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function RandomFilm({ films }) {
  const [selectedId, setSelectedId] = useState(null);
  const selected = films.find((film) => film.id === selectedId);

  function chooseFilm() {
    const pool = films.length > 1 ? films.filter((film) => film.id !== selectedId) : films;
    const film = pool[Math.floor(Math.random() * pool.length)];
    if (film) setSelectedId(film.id);
  }

  return (
    <div className={styles.random}>
      <button className={styles.secondaryButton} type="button" onClick={chooseFilm} disabled={!films.length}>
        <Shuffle size={17} aria-hidden="true" /> Случайный фильм
      </button>
      <div aria-live="polite">
        {selected && (
          <Link className={styles.textLink} to={'/films/' + selected.id} state={{ film: selected }}>
            {selected.title}{selected.year ? ' · ' + selected.year : ''} <ArrowRight size={17} aria-hidden="true" />
          </Link>
        )}
      </div>
    </div>
  );
}
