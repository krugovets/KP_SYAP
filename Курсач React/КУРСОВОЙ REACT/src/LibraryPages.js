import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { withAuth } from './AuthPages';
import { requestAccount } from './accountStore';
import { Author, Feedback, ImageInput, ResourceStatus, uploadValue, useAccountResource, useFormAction } from './accountUi';
import { CollectionFields } from './ProfilePages';
import { FilmGrid, FilmPoster } from './Films';
import { loadFilms, selectFilms } from './store';
import usePageMetadata from './usePageMetadata';
import styles from './Account.module.css';

function AddFilm() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { state } = useLocation();
  const action = useFormAction();
  usePageMetadata('Добавить фильм', 'Добавление фильма в общий каталог.', 'добавить фильм, каталог');

  function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    void action.run(async () => {
      const film = await dispatch(requestAccount('/films', {
        method: 'POST', body: { ...values, poster: await uploadValue(values.poster) },
      }));
      void dispatch(loadFilms());
      navigate('/films/' + film.id, { state: { film, message: 'Фильм добавлен в каталог.' } });
    });
  }

  return (
    <section>
      <h1>Добавить фильм</h1>
      {state?.message && <p role="status" className={styles.feedback}>{state.message}</p>}
      <form className={styles.form} onSubmit={submit}>
        <label>Название<input name="title" maxLength={150} required /></label>
        <label>Оригинальное название<input name="originalTitle" maxLength={150} /></label>
        <label>Год выпуска<input name="year" type="number" min={1888}
          max={new Date().getFullYear() + 5} required /></label>
        <label>Описание<textarea name="description" rows={5} maxLength={4000} required /></label>
        <label>Жанры<input name="genres" placeholder="Например, драма, фантастика" maxLength={1600} required /></label>
        <label>Режиссёр<input name="director" maxLength={160} required /></label>
        <label>Актёрский состав<input name="cast" placeholder="Имена через запятую" maxLength={1600} required /></label>
        <ImageInput name="poster" label="Постер" required />
        <Feedback state={action} />
        <button type="submit" className={styles.primary} disabled={action.pending}>Добавить фильм</button>
      </form>
    </section>
  );
}

export const AddFilmPage = withAuth(AddFilm);

function CollectionOwner({ collection, reload }) {
  const films = useSelector(selectFilms);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const action = useFormAction();
  const [confirming, setConfirming] = useState(false);
  const options = films.filter((film) => !collection.filmIds.includes(film.id));
  const path = '/collections/' + collection.id;

  async function change(method, extra = '', body) {
    await dispatch(requestAccount(path + extra, { method, body }));
    reload();
  }

  return (
    <>
      <details className={styles.panel}>
        <summary>Редактировать коллекцию</summary>
        <CollectionFields initial={collection} buttonLabel="Сохранить коллекцию" success="Коллекция обновлена."
          onSave={(values) => change('PATCH', '', values)} />
      </details>
      {options.length > 0 && (
        <form className={styles.form} onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const filmId = new FormData(form).get('filmId');
          void action.run(async () => {
            await change('PUT', '/films/' + filmId);
            form.reset();
          }, 'Фильм добавлен в коллекцию.');
        }}>
          <label htmlFor="collection-film">Фильм из каталога</label>
          <select id="collection-film" name="filmId" defaultValue="" required>
            <option value="">Выберите фильм</option>
            {options.map((film) => <option key={film.id} value={film.id}>{film.title} · {film.year}</option>)}
          </select>
          <button type="submit" className={styles.primary} disabled={action.pending}>Добавить в коллекцию</button>
        </form>
      )}
      {collection.films.length > 0 ? (
        <ul className={styles.entries}>
          {collection.films.map((film) => (
            <li className={styles.mediaRow} key={film.id}>
              <Link to={'/films/' + film.id} aria-label={film.title}><FilmPoster film={film} /></Link>
              <div>
                <p>{film.title}</p>
                <button type="button" className={styles.button} disabled={action.pending}
                  onClick={() => action.run(() => change('DELETE', '/films/' + film.id), 'Фильм удалён из коллекции.')}>
                  Удалить из коллекции
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : <p>Коллекция пока пуста.</p>}
      <Feedback state={action} />
      {confirming ? (
        <div className={styles.actions}>
          <button type="button" className={styles.danger} disabled={action.pending} onClick={() => action.run(async () => {
            await dispatch(requestAccount(path, { method: 'DELETE' }));
            navigate('/profile', { state: { message: 'Коллекция удалена.' } });
          })}>Подтвердить удаление коллекции</button>
          <button type="button" className={styles.button} onClick={() => setConfirming(false)} disabled={action.pending}>Отмена</button>
        </div>
      ) : <button type="button" className={styles.danger} onClick={() => setConfirming(true)}>Удалить коллекцию</button>}
    </>
  );
}

export function UserCollection() {
  const { collectionId } = useParams();
  const { state } = useLocation();
  const viewer = useSelector((store) => store.account.user);
  const resource = useAccountResource('/collections/' + collectionId);
  const collection = resource.data;
  const title = collection?.title || 'Коллекция';
  usePageMetadata(title, 'Подборка фильмов «' + title + '». ' + (collection?.description || ''), title + ', коллекция, подборка');

  if (!collection) return <ResourceStatus resource={resource} />;
  return (
    <section>
      <h1>{collection.title}</h1>
      <Author user={collection.author} />
      {collection.description && <p className={styles.prose}>{collection.description}</p>}
      {state?.message && <p role="status" className={styles.feedback}>{state.message}</p>}
      {resource.error && <ResourceStatus resource={resource} />}
      {viewer?.id === collection.userId ? <CollectionOwner key={collection.id} collection={collection} reload={resource.reload} />
        : collection.films.length ? <FilmGrid films={collection.films} /> : <p>Коллекция пока пуста.</p>}
    </section>
  );
}
