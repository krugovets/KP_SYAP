import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { requestAccount, setUser } from './accountStore';
import { Avatar, Feedback, ImageInput, ResourceStatus, uploadValue, useAccountResource, useFormAction } from './accountUi';
import { LogoutButton, withAuth } from './AuthPages';
import { FilmGrid } from './Films';
import { CommunityList } from './SocialPages';
import usePageMetadata from './usePageMetadata';
import styles from './Account.module.css';

const sections = {
  films: 'Добавленные фильмы',
  watchlist: 'Хочу посмотреть',
  watched: 'Просмотрено',
  ratings: 'Оценки',
  reviews: 'Отзывы',
  comments: 'Комментарии',
  collections: 'Коллекции',
  createdCommunities: 'Созданные сообщества',
  joinedCommunities: 'Участие в сообществах',
};

function ProfileEditor({ user, onSaved }) {
  const dispatch = useDispatch();
  const action = useFormAction();

  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const { displayName, bio, avatar } = Object.fromEntries(new FormData(form));
    void action.run(async () => {
      const updated = await dispatch(requestAccount('/profiles/me', {
        method: 'PATCH', body: { displayName, bio, avatar: await uploadValue(avatar) },
      }));
      dispatch(setUser(updated));
      form.elements.avatar.value = '';
      onSaved(updated);
    }, 'Профиль обновлён.');
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <label>Имя отображения<input name="displayName" defaultValue={user.displayName} maxLength={60} required /></label>
      <label>О себе<textarea name="bio" defaultValue={user.bio} maxLength={1000} rows={4} /></label>
      <ImageInput name="avatar" label="Аватар" />
      <Feedback state={action} />
      <button type="submit" className={styles.primary} disabled={action.pending}>Сохранить профиль</button>
    </form>
  );
}

export function CollectionFields({ initial, onSave, buttonLabel, success }) {
  const action = useFormAction();
  function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    void action.run(() => onSave(values), success);
  }
  return (
    <form className={styles.form} onSubmit={submit}>
      <label>Название коллекции<input name="title" defaultValue={initial?.title} maxLength={100} required /></label>
      <label>Описание коллекции<textarea name="description" defaultValue={initial?.description} maxLength={1000} rows={3} /></label>
      <Feedback state={action} />
      <button type="submit" className={styles.primary} disabled={action.pending}>{buttonLabel}</button>
    </form>
  );
}

function NewCollection() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  return <CollectionFields buttonLabel="Создать коллекцию" onSave={async (body) => {
    const collection = await dispatch(requestAccount('/collections', { method: 'POST', body }));
    navigate('/library/' + collection.id, { state: { message: 'Коллекция создана.' } });
  }} />;
}

function ProfileSection({ section, items, owner }) {
  if (['createdCommunities', 'joinedCommunities'].includes(section)) {
    return items.length ? <CommunityList communities={items} /> : <p>В этом разделе пока нет сообществ.</p>;
  }
  if (['films', 'watched', 'watchlist'].includes(section)) {
    return items.length ? <FilmGrid films={items} /> : <p>В этом списке пока нет фильмов.</p>;
  }
  if (section === 'collections') {
    return (
      <>
        {items.length > 0 ? (
          <ul className={styles.entries}>
            {items.map((item) => (
              <li key={item.id}>
                <Link to={'/library/' + item.id}><strong>{item.title}</strong></Link>
                <span> · Фильмов: {item.count}</span>
                {item.description && <p>{item.description}</p>}
              </li>
            ))}
          </ul>
        ) : <p>Коллекций пока нет.</p>}
        {owner && <details className={styles.panel}><summary>Новая коллекция</summary><NewCollection /></details>}
      </>
    );
  }
  if (!items.length) return <p>Здесь пока нет записей.</p>;
  return (
    <ul className={styles.entries}>
      {items.map((item) => (
        <li key={item.id || item.filmId}>
          <Link to={'/films/' + item.filmId}><strong>{item.film?.title || 'Фильм'}</strong></Link>
          {section === 'ratings' ? <span> · {item.value}/10</span> : <p>{item.text}</p>}
        </li>
      ))}
    </ul>
  );
}

function Profile({ userId, personal = false }) {
  const resource = useAccountResource('/profiles/' + userId);
  const { state } = useLocation();
  const viewer = useSelector((store) => store.account.user);
  const [section, setSection] = useState('films');
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(null);
  const profile = resource.data;
  const user = saved || profile?.user;
  const owner = viewer?.id === userId;
  const pageTitle = user ? (personal ? 'Мой профиль — ' : 'Профиль — ') + user.displayName : 'Профиль';
  const description = personal ? 'Ваш профиль, списки просмотра и коллекции.'
    : 'Публичный профиль ' + (user?.displayName || 'пользователя') + '. ' + (user?.bio || 'Фильмы и киноактивность.');
  usePageMetadata(
    pageTitle,
    description,
    pageTitle + ', отзывы, коллекции'
  );

  if (!profile) return <ResourceStatus resource={resource} />;

  return (
    <section>
      {state?.message && <p className={styles.feedback} role="status">{state.message}</p>}
      <div className={styles.profileHeader}>
        <Avatar user={user} large />
        <div>
          <h1>{user.displayName}</h1>
          <p className={styles.muted}>@{user.username}</p>
          {user.bio && <p className={styles.prose}>{user.bio}</p>}
          {owner && profile.email && <p className={styles.muted}>{profile.email}</p>}
        </div>
        {owner && <div className={styles.actions}>
          <button type="button" className={styles.button} aria-expanded={editing}
            onClick={() => setEditing((current) => !current)}>{editing ? 'Закрыть редактирование' : 'Редактировать профиль'}</button>
          <LogoutButton />
        </div>}
      </div>
      {owner && editing && <ProfileEditor user={user} onSaved={setSaved} />}
      <nav className={styles.tabs} aria-label="Разделы профиля">
        {Object.entries(sections).map(([id, label]) => (
          <button type="button" aria-pressed={section === id} key={id}
            onClick={() => setSection(id)}>{label} · {profile[id].length}</button>
        ))}
      </nav>
      <h2>{sections[section]}</h2>
      <ProfileSection section={section} items={profile[section]} owner={owner} />
    </section>
  );
}

export const OwnProfile = withAuth(({ user }) => <Profile key={user.id} userId={user.id} personal />);

export function PublicProfile() {
  const { userId } = useParams();
  return <Profile key={userId} userId={userId} />;
}
