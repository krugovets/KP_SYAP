import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ArrowDown, ArrowLeft, ArrowRight, Clapperboard, Menu, Search, X } from 'lucide-react';
import { Link, NavLink, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { loadFilms, selectFilms, selectHomeShelves } from './store';
import CatalogBrowser from './CatalogBrowser';
import { FilmGrid, FilmPoster, FilmRating, RandomFilm } from './Films';
import { loadSession } from './accountStore';
import { AuthPage } from './AuthPages';
import { OwnProfile, PublicProfile } from './ProfilePages';
import { AddFilmPage, UserCollection } from './LibraryPages';
import FilmActivity from './FilmActivity';
import { ChatPage, CommunitiesPage, CommunityPage, NewCommunityPage } from './SocialPages';
import usePageMetadata from './usePageMetadata';
import styles from './App.module.css';

const collections = {
  'space-and-time': {
    title: 'Сквозь пространство и время',
    description: 'Фантастика о встречах, путешествиях и природе времени.',
    ids: ['interstellar', 'arrival', 'inception', 'the-martian', 'back-to-the-future'],
  },
  'animation': {
    title: 'Миры анимации',
    description: 'Пять историй с собственными правилами и визуальным языком.',
    ids: ['the-wild-robot', 'flow', 'spirited-away', 'ratatouille', 'coco'],
  },
};

function Header() {
  const [menuOpen, setMenuOpen] = useState(false);
  const user = useSelector((state) => state.account.user);

  function closeMenu() {
    setMenuOpen(false);
  }

  return (
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <Link className={styles.logo} to="/" onClick={closeMenu}>
          <Clapperboard size={22} aria-hidden="true" />
          PostCinenma
        </Link>
        <button className={styles.menuButton} type="button"
          aria-controls="main-menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          Меню
        </button>
        <nav id="main-menu" aria-label="Основная навигация"
          className={menuOpen ? styles.navOpen : styles.nav}>
          <NavLink to="/" end onClick={closeMenu}>Главная</NavLink>
          <NavLink to="/catalog" onClick={closeMenu}>Каталог</NavLink>
          <NavLink to="/communities" onClick={closeMenu}>Сообщества</NavLink>
          <NavLink to="/chat" onClick={closeMenu}>Чат</NavLink>
          <Link className={styles.searchLink} to="/catalog#catalog-search" onClick={closeMenu}>
            <Search size={16} aria-hidden="true" /> Поиск
          </Link>
          {user ? (
            <>
              <NavLink to="/films/new" onClick={closeMenu}>Добавить фильм</NavLink>
              <NavLink to="/profile" onClick={closeMenu}>Профиль</NavLink>
            </>
          ) : <NavLink to="/login" onClick={closeMenu}>Вход</NavLink>}
        </nav>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.footerInner}>
        <div>
          <strong>PostCinenma</strong>
          <p>Учебная киноафиша · 2026</p>
        </div>
        <section className={styles.credits} aria-label="Источники">
          <a href="https://www.kinopoisk.ru/">Кинопоиск</a>
          <p>Данные и изображения из Кинопоиска.</p>
          <p>Используется Kinopoisk Unofficial API.</p>
        </section>
        <div>
          <strong>Круговец Руслан Николаевич</strong>
          <p>Факультет информационных технологий, группа 2</p>
          <p>«Информационные системы и технологии» (1-40 05 01)</p>
        </div>
      </div>
    </footer>
  );
}

function CatalogStatus({ children }) {
  const status = useSelector((state) => state.catalog.status);
  const films = useSelector(selectFilms);
  const dispatch = useDispatch();

  if (status === 'failed') {
    return (
      <div className={styles.notice}>
        <p role="alert">Не удалось загрузить фильмы. Проверьте, запущен ли сервер.</p>
        <button className={styles.secondaryButton} type="button" onClick={() => dispatch(loadFilms())}>
          Повторить
        </button>
      </div>
    );
  }
  if (status !== 'ready') {
    return <p className={styles.notice} role="status">Загружаем фильмы…</p>;
  }
  if (films.length === 0) {
    return <p className={styles.notice}>В каталоге пока нет фильмов.</p>;
  }
  return children;
}

function Home() {
  usePageMetadata('Главная', 'Популярные фильмы и редакционные подборки PostCinenma.', 'киноафиша, популярные фильмы, подборки');
  const { featured, popular, recent, upcoming } = useSelector(selectHomeShelves);
  const films = useSelector(selectFilms);

  return (
    <>
      <section className={styles.hero} aria-labelledby="home-title">
        <div className={styles.heroCopy}>
          <p className={styles.kicker}><Clapperboard size={16} aria-hidden="true" /> Киноафиша PostCinenma</p>
          <h1 id="home-title">Что посмотреть<br />сегодня?</h1>
          <p className={styles.intro}>От знакомой классики до недавних премьер. Выберите фильм по настроению или начните с редакционной подборки.</p>
          <div className={styles.actions}>
            <Link className={styles.primaryButton} to="/catalog">Открыть каталог <ArrowRight size={17} aria-hidden="true" /></Link>
            <a className={styles.secondaryButton} href="#collections">Подборки <ArrowDown size={16} aria-hidden="true" /></a>
          </div>
          {films.length > 0 && <div className={styles.homeRandom}><RandomFilm films={films} /></div>}
        </div>
        {featured && (
          <Link to={'/films/' + featured.id} className={styles.feature}>
            <FilmPoster film={featured} eager />
            <div>
              <span className={styles.kicker}>Выбор редакции</span>
              <strong>{featured.title}</strong>
              <span className={styles.meta}>{featured.year} · {featured.genres[0]}</span>
              <ArrowRight size={22} aria-hidden="true" />
            </div>
          </Link>
        )}
      </section>
      <CatalogStatus>
        {popular.length > 0 && (
          <section className={styles.section} aria-labelledby="popular-title">
            <div className={styles.sectionHeading}>
              <div>
                <h2 id="popular-title">Популярное</h2>
                <p>{popular.some((film) => film.shelves?.includes('popular')) ? 'По данным Кинопоиска' : 'Из редакционного каталога'}</p>
              </div>
              <Link className={styles.textLink} to="/catalog">Весь каталог <ArrowRight size={17} aria-hidden="true" /></Link>
            </div>
            <FilmGrid films={popular} />
          </section>
        )}
        {recent.length > 0 && (
          <section className={styles.section} aria-labelledby="recent-title">
            <div className={styles.sectionHeading}>
              <div><h2 id="recent-title">Новинки каталога</h2><p>Недавние релизы</p></div>
            </div>
            <FilmGrid films={recent} />
          </section>
        )}
        {upcoming.length > 0 && (
          <section className={styles.section} aria-labelledby="upcoming-title">
            <div className={styles.sectionHeading}><h2 id="upcoming-title">Скоро на экранах</h2></div>
            <FilmGrid films={upcoming} />
          </section>
        )}
      </CatalogStatus>
      <section id="collections" className={styles.section} aria-labelledby="collections-title">
        <div className={styles.sectionHeading}>
          <div><h2 id="collections-title">Подборки</h2><p>Фильмы, которые интересно смотреть вместе</p></div>
        </div>
        <ul className={styles.collections}>
          {Object.entries(collections).map(([id, collection]) => (
            <li key={id}>
              <Link to={'/collections/' + id}>
                <div><strong>{collection.title}</strong><p>{collection.description}</p></div>
                <ArrowRight size={20} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function Catalog() {
  usePageMetadata('Каталог', 'Поиск фильмов по названию, режиссёру и актёрам.', 'каталог, кино, поиск фильмов');

  return (
    <>
      <div className={styles.pageHeading}><h1>Каталог фильмов</h1></div>
      <CatalogStatus><CatalogBrowser /></CatalogStatus>
    </>
  );
}

function BackToCatalog() {
  return <Link className={styles.textLink} to="/catalog"><ArrowLeft size={17} aria-hidden="true" /> Каталог</Link>;
}

function Film() {
  const { filmId } = useParams();
  const { state } = useLocation();
  const catalogFilm = useSelector(selectFilms).find((item) => item.id === filmId);
  const film = catalogFilm?.source === 'kinopoisk' || state?.film?.id !== filmId ? catalogFilm : state.film;

  return (
    <CatalogStatus>
      {film ? <FilmDetails film={film} /> : <RemoteFilm filmId={filmId} key={filmId} />}
    </CatalogStatus>
  );
}

function RemoteFilm({ filmId }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const isRemote = /^kp-[1-9]\d{0,8}$/.test(filmId);

  useEffect(() => {
    if (!isRemote) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch('/api/films/' + filmId, { signal: controller.signal });
        if (response.status === 404) {
          if (!controller.signal.aborted) setResult({ missing: true });
          return;
        }
        if (!response.ok) throw new Error('Film request failed');
        const film = await response.json();
        if (!controller.signal.aborted) setResult({ film });
      } catch {
        if (!controller.signal.aborted) setResult({ failed: true });
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt, filmId, isRemote]);

  if (!isRemote || result?.missing) return <NotFound />;
  if (result?.film) return <FilmDetails film={result.film} />;
  if (result?.failed) {
    return (
      <div className={styles.notice}>
        <p role="alert">Не удалось загрузить фильм из Кинопоиска.</p>
        <button className={styles.secondaryButton} type="button" onClick={() => {
          setResult(null);
          setAttempt(attempt + 1);
        }}>Повторить</button>
      </div>
    );
  }
  return <p className={styles.notice} role="status">Загружаем фильм…</p>;
}

const releaseDateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'long', timeZone: 'UTC' });

function FilmDetails({ film }) {
  const [brokenBackdrop, setBrokenBackdrop] = useState(null);
  const { state } = useLocation();
  usePageMetadata(
    film.title,
    film.description || 'Сведения о фильме «' + film.title + '».',
    film.title + ', ' + film.genres.join(', ')
  );

  return (
    <>
      <BackToCatalog />
      {state?.message && <p role="status">{state.message}</p>}
      {film.backdropUrl && brokenBackdrop !== film.backdropUrl && (
        <img className={styles.backdrop} src={film.backdropUrl} alt=""
          onError={() => setBrokenBackdrop(film.backdropUrl)} />
      )}
      <article className={styles.filmDetails}>
        <FilmPoster key={film.id} film={film} eager />
        <div>
          <h1>{film.title}</h1>
          {film.originalTitle && film.originalTitle !== film.title && <p className={styles.meta}>{film.originalTitle}</p>}
          <p className={styles.meta}>{[film.year, ...film.genres].filter(Boolean).join(' · ')}</p>
          <FilmRating film={film} />
          {film.description && <p>{film.description}</p>}
          <dl>
            {film.releaseDate && <><dt>Дата выхода</dt><dd>{releaseDateFormat.format(new Date(film.releaseDate))}</dd></>}
            {film.runtime && <><dt>Длительность</dt><dd>{film.runtime} мин</dd></>}
            {film.director && <><dt>Режиссёр</dt><dd>{film.director}</dd></>}
            {film.cast?.length > 0 && <><dt>В ролях</dt><dd>{film.cast.join(', ')}</dd></>}
          </dl>
          {film.posterCreditUrl && <a href={film.posterCreditUrl}>Страница фильма на Кинопоиске</a>}
        </div>
      </article>
      <FilmActivity filmId={film.id} />
    </>
  );
}

function Collection() {
  const { collectionId } = useParams();
  return Object.hasOwn(collections, collectionId)
    ? <CollectionDetails collection={collections[collectionId]} />
    : <NotFound />;
}

function CollectionDetails({ collection }) {
  const films = useSelector(selectFilms);
  usePageMetadata(collection.title, collection.description, collection.title + ', подборка кино');

  const selectedFilms = collection.ids.map((id) => films.find((film) => film.id === id)).filter(Boolean);

  return (
    <>
      <Link className={styles.textLink} to="/#collections"><ArrowLeft size={17} aria-hidden="true" /> Все подборки</Link>
      <div className={styles.pageHeading}><h1>{collection.title}</h1><p>{collection.description}</p></div>
      <CatalogStatus>
        {selectedFilms.length > 0 ? <FilmGrid films={selectedFilms} /> : <p>В подборке пока нет фильмов.</p>}
      </CatalogStatus>
    </>
  );
}

function NotFound() {
  usePageMetadata('Страница не найдена', 'Запрошенная страница недоступна. Вернитесь к каталогу фильмов.', '404, страница не найдена');

  return (
    <section className={styles.pageHeading}>
      <h1>Страница не найдена</h1>
      <p>Проверьте адрес или вернитесь к фильмам.</p>
      <BackToCatalog />
    </section>
  );
}

export default function App() {
  const dispatch = useDispatch();
  const location = useLocation();
  const providerStatus = useSelector((state) => state.catalog.providerStatus);
  const fetching = useSelector((state) => state.catalog.fetching);
  const mainRef = useRef(null);
  const previousPath = useRef(location.pathname);

  useEffect(() => {
    dispatch(loadFilms());
    dispatch(loadSession());
  }, [dispatch]);

  useEffect(() => {
    if (providerStatus !== 'syncing' || fetching) return;
    const timer = setTimeout(() => dispatch(loadFilms()), 3000);
    return () => clearTimeout(timer);
  }, [dispatch, fetching, providerStatus]);

  useEffect(() => {
    // При переходе по ссылке переносим фокус к содержимому новой страницы.
    if (location.hash === '#collections') {
      document.getElementById('collections')?.scrollIntoView?.();
    } else if (location.hash !== '#catalog-search' && previousPath.current !== location.pathname) {
      mainRef.current?.focus();
    }
    previousPath.current = location.pathname;
  }, [location.hash, location.pathname]);

  return (
    <>
      <a className={styles.skipLink} href="#main">К содержанию</a>
      <Header />
      <main id="main" ref={mainRef} tabIndex={-1} className={styles.main}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/catalog" element={<Catalog />} />
          <Route path="/login" element={<AuthPage key="login" />} />
          <Route path="/register" element={<AuthPage key="register" register />} />
          <Route path="/profile" element={<OwnProfile />} />
          <Route path="/profiles/:userId" element={<PublicProfile />} />
          <Route path="/films/new" element={<AddFilmPage />} />
          <Route path="/films/:filmId" element={<Film />} />
          <Route path="/collections/:collectionId" element={<Collection />} />
          <Route path="/library/:collectionId" element={<UserCollection />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/communities" element={<CommunitiesPage />} />
          <Route path="/communities/new" element={<NewCommunityPage />} />
          <Route path="/communities/:communityId" element={<CommunityPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <Footer />
    </>
  );
}
