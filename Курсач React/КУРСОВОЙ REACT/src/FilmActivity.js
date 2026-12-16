import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { requestAccount } from './accountStore';
import { Author, Feedback, ResourceStatus, useAccountResource, useFormAction } from './accountUi';
import styles from './Account.module.css';

const dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'medium' });

function PublicationForm({ initial, limit, buttonLabel, onSave, onCancel }) {
  const action = useFormAction();
  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const text = new FormData(form).get('text');
    void action.run(async () => {
      await onSave(text);
      if (!initial) form.reset();
    }, initial ? 'Изменения сохранены.' : 'Запись опубликована.');
  }
  return (
    <form className={styles.form} onSubmit={submit}>
      <label>{initial ? 'Изменить текст' : buttonLabel}
        <textarea name="text" defaultValue={initial} maxLength={limit} rows={3} required />
      </label>
      <Feedback state={action} />
      <div className={styles.actions}>
        <button type="submit" className={styles.primary} disabled={action.pending}>
          {initial ? 'Сохранить изменения' : 'Опубликовать'}
        </button>
        {onCancel && <button type="button" className={styles.button} onClick={onCancel} disabled={action.pending}>Отмена</button>}
      </div>
    </form>
  );
}

function Publication({ item, owner, limit, update, remove }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const action = useFormAction();
  return (
    <li>
      <div className={styles.actions}>
        <Author user={item.author} />
        <time className={styles.muted} dateTime={item.createdAt}>{dateFormat.format(new Date(item.createdAt))}</time>
        {item.updatedAt && <small className={styles.muted}>изменено</small>}
      </div>
      {editing ? <PublicationForm initial={item.text} limit={limit} onCancel={() => setEditing(false)}
        onSave={async (text) => {
          await update(text);
          setEditing(false);
        }} /> : <p>{item.text}</p>}
      {owner && !editing && (
        <div className={styles.actions}>
          <button type="button" className={styles.button} onClick={() => setEditing(true)} disabled={action.pending}>Редактировать</button>
          {confirming ? (
            <>
              <button type="button" className={styles.danger} disabled={action.pending}
                onClick={() => action.run(remove)}>Подтвердить удаление</button>
              <button type="button" className={styles.button} disabled={action.pending}
                onClick={() => setConfirming(false)}>Отмена</button>
            </>
          ) : <button type="button" className={styles.button} onClick={() => setConfirming(true)}>Удалить</button>}
        </div>
      )}
      <Feedback state={action} />
    </li>
  );
}

function Publications({ kind, title, label, entries, user, mutate }) {
  const limit = kind === 'reviews' ? 4000 : 1000;
  return (
    <section aria-label={title}>
      <h2>{title}</h2>
      {user && <PublicationForm limit={limit} buttonLabel={label} onSave={(text) => mutate('POST', kind, { text })} />}
      {!entries.length ? <p>Пока нет записей.</p> : (
        <ul className={styles.entries}>
          {entries.map((item) => <Publication key={item.id} item={item} owner={item.userId === user?.id}
            limit={limit} update={(text) => mutate('PATCH', kind + '/' + item.id, { text })}
            remove={() => mutate('DELETE', kind + '/' + item.id)} />)}
        </ul>
      )}
    </section>
  );
}

function FilmRatingForm({ data, mutate }) {
  const action = useFormAction();
  function submit(event) {
    event.preventDefault();
    const value = Number(new FormData(event.currentTarget).get('rating'));
    void action.run(() => mutate('PUT', 'rating', { value }), 'Оценка сохранена.');
  }
  return (
    <form onSubmit={submit} className={styles.inlineForm}>
      <label htmlFor="film-rating">Ваша оценка</label>
      <select id="film-rating" name="rating" defaultValue={data.ownRating || ''} required>
        <option value="">Выберите</option>
        {Array.from({ length: 10 }, (_, index) => <option key={index + 1}>{index + 1}</option>)}
      </select>
      <button type="submit" className={styles.primary} disabled={action.pending}>Сохранить оценку</button>
      <Feedback state={action} />
    </form>
  );
}

function FilmListControls({ kind, mutate }) {
  const action = useFormAction();
  const options = { watchlist: 'Хочу посмотреть', watched: 'Просмотрено' };
  return (
    <>
      <div className={styles.actions}>
        {Object.entries(options).map(([id, title]) => (
          <button type="button" key={id} className={kind === id ? styles.primary : styles.button}
            aria-pressed={kind === id} disabled={action.pending} onClick={() => {
              const next = kind === id ? '' : id;
              void action.run(() => mutate('PUT', 'list', { kind: next }), next ? 'Список обновлён.' : 'Фильм удалён из списка.');
            }}>{title}</button>
        ))}
      </div>
      <Feedback state={action} />
    </>
  );
}

function FilmCollections({ collections, filmId, reload }) {
  const dispatch = useDispatch();
  const action = useFormAction();
  return (
    <details>
      <summary>Добавить в коллекцию</summary>
      {collections.length ? (
        <ul className={styles.entries}>
          {collections.map((item) => (
            <li className={styles.actions} key={item.id}>
              <Link to={'/library/' + item.id}>{item.title}</Link>
              <button type="button" className={styles.button} disabled={action.pending} onClick={() => {
                const url = '/collections/' + item.id + '/films/' + filmId;
                void action.run(async () => {
                  await dispatch(requestAccount(url, { method: item.contains ? 'DELETE' : 'PUT' }));
                  reload();
                }, 'Коллекция обновлена.');
              }}>{item.contains ? 'Удалить из коллекции' : 'Добавить'}</button>
            </li>
          ))}
        </ul>
      ) : <p>Создайте коллекцию в <Link to="/profile">своём профиле</Link>.</p>}
      <Feedback state={action} />
    </details>
  );
}

function Activity({ filmId, user }) {
  const dispatch = useDispatch();
  const base = '/films/' + filmId;
  const resource = useAccountResource(base + '/activity');
  if (!resource.data) return <ResourceStatus resource={resource} />;
  const data = resource.data;
  async function mutate(method, path, body) {
    await dispatch(requestAccount(base + '/' + path, { method, body }));
    resource.reload();
  }
  return (
    <div className={styles.activity}>
      {data.addedBy && <p>Добавил фильм <Author user={data.addedBy} /></p>}
      <section className={styles.filmActions} aria-label="Оценка пользователей и списки">
        <h2>Оценка пользователей</h2>
        <p aria-live="polite">{data.average == null ? 'Пока нет оценок.' :
          `${data.average.toLocaleString('ru', { maximumFractionDigits: 1 })}/10 · Оценок: ${data.ratingCount}`}</p>
        {user ? (
          <div className={styles.collectionsList}>
            <FilmRatingForm data={data} mutate={mutate} />
            <FilmListControls kind={data.list} mutate={mutate} />
            <FilmCollections collections={data.collections} filmId={filmId} reload={resource.reload} />
          </div>
        ) : <p><Link to="/login" state={{ returnTo: '/films/' + filmId }}>Войдите</Link>, чтобы поставить оценку, написать отзыв или добавить фильм в список.</p>}
        {resource.error && <ResourceStatus resource={resource} />}
      </section>
      <Publications kind="reviews" title="Отзывы" label="Ваш отзыв" entries={data.reviews} user={user} mutate={mutate} />
      <Publications kind="comments" title="Комментарии" label="Ваш комментарий" entries={data.comments} user={user} mutate={mutate} />
    </div>
  );
}

export default function FilmActivity({ filmId }) {
  const user = useSelector((store) => store.account.user);
  return <Activity key={filmId + ':' + (user?.id || '')} filmId={filmId} user={user} />;
}
