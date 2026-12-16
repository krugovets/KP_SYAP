import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { requestAccount } from './accountStore';
import { Author, Feedback, ImageInput, ResourceStatus, uploadValue, useAccountResource, useFormAction } from './accountUi';
import { withAuth } from './AuthPages';
import MessageFeed from './MessageFeed';
import usePageMetadata from './usePageMetadata';
import styles from './Social.module.css';
import formStyles from './Account.module.css';

function CommunityImage({ community }) {
  const [unavailable, setUnavailable] = useState(null);
  return community.imageUrl && unavailable !== community.imageUrl
    ? <img className={styles.communityImage} src={community.imageUrl} alt=""
      onError={() => setUnavailable(community.imageUrl)} />
    : null;
}

export function CommunityList({ communities }) {
  return (
    <ul className={styles.communityList}>
      {communities.map((community) => (
        <li key={community.id}>
          <CommunityImage community={community} />
          <div>
            <p className={styles.muted}>{community.topic} · Участников: {community.memberCount}</p>
            <Link to={'/communities/' + community.id}><strong>{community.title}</strong></Link>
            {community.description && <p className={styles.description}>{community.description}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ChatPage() {
  const user = useSelector((state) => state.account.user);
  usePageMetadata('Общий чат', 'Обсуждения посетителей PostCinenma.', 'чат, кино');
  return (
    <section className={styles.page}>
      <h1>Общий чат</h1>
      <MessageFeed path="/chat/messages" user={user} returnTo="/chat" />
    </section>
  );
}

function searchText(value) {
  return value.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
}

export function CommunitiesPage() {
  const resource = useAccountResource('/communities');
  const [query, setQuery] = useState('');
  const { state } = useLocation();
  const matches = resource.data?.filter((item) => searchText(item.title).includes(searchText(query)));
  usePageMetadata('Сообщества', 'Тематические сообщества о фильмах и кинематографе.', 'сообщества, обсуждения');

  return (
    <section className={styles.page}>
      <div className={styles.heading}>
        <h1>Сообщества</h1>
        <Link className={styles.cta} to="/communities/new">Создать сообщество</Link>
      </div>
      {state?.message && <p className={formStyles.feedback} role="status">{state.message}</p>}
      <label className={styles.search}>Поиск по названию
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} maxLength={100}
          placeholder="Название сообщества" />
      </label>
      {resource.error && matches && <ResourceStatus resource={resource} />}
      {!matches ? <ResourceStatus resource={resource} /> : (
        matches.length ? <CommunityList communities={matches} />
          : <p role="status">{query.trim() ? 'Сообщества не найдены.' : 'Сообществ пока нет. Создайте первое.'}</p>
      )}
    </section>
  );
}

function CommunityForm({ initial, onSave, buttonLabel }) {
  const action = useFormAction();
  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const { title, description, topic, image, removeImage } = Object.fromEntries(new FormData(form));
    void action.run(async () => {
      await onSave({ title, description, topic, image: await uploadValue(image), removeImage: removeImage === 'on' });
      form.elements.image.value = '';
      if (form.elements.removeImage) form.elements.removeImage.checked = false;
    }, initial ? 'Изменения сохранены.' : undefined);
  }

  return (
    <form className={formStyles.form} onSubmit={submit}>
      <label>Название<input name="title" defaultValue={initial?.title} maxLength={100} required /></label>
      <label>Описание<textarea name="description" rows={5} defaultValue={initial?.description} maxLength={2000} required /></label>
      <label>Тематика<input name="topic" list="community-topics" defaultValue={initial?.topic}
        maxLength={80} placeholder="Выберите или введите свою тему" required /></label>
      <datalist id="community-topics">
        {['Режиссёры', 'Актёры', 'Жанры кино', 'Отдельные фильмы', 'Кино разных стран'].map((topic) =>
          <option value={topic} key={topic} />)}
      </datalist>
      <ImageInput name="image" label="Изображение сообщества" />
      {initial?.imageUrl && <label className={styles.checkbox}>
        <input type="checkbox" name="removeImage" /> Удалить текущее изображение
      </label>}
      <Feedback state={action} />
      <button type="submit" className={formStyles.primary} disabled={action.pending}>{buttonLabel}</button>
    </form>
  );
}

function NewCommunity() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  usePageMetadata('Создать сообщество', 'Создание тематического сообщества.', 'новое сообщество, кино');
  return (
    <section className={styles.page}>
      <Link to="/communities">Все сообщества</Link>
      <h1>Создать сообщество</h1>
      <CommunityForm buttonLabel="Создать" onSave={async (body) => {
        const community = await dispatch(requestAccount('/communities', { method: 'POST', body }));
        navigate('/communities/' + community.id, { state: { message: 'Сообщество создано.' } });
      }} />
    </section>
  );
}

export const NewCommunityPage = withAuth(NewCommunity);

function CommunityControls({ community, viewer, reload }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const membership = useFormAction();
  const deletion = useFormAction();
  const [confirming, setConfirming] = useState(false);
  const path = '/communities/' + community.id;

  if (!viewer) {
    return <p><Link to="/login" state={{ returnTo: path }}>Войдите</Link>, чтобы вступить в сообщество.</p>;
  }

  return (
    <div className={styles.controls}>
      <button type="button" className={community.isMember ? formStyles.button : formStyles.primary}
        disabled={membership.pending} onClick={() => {
          void membership.run(async () => {
            await dispatch(requestAccount(path + '/membership', { method: community.isMember ? 'DELETE' : 'PUT' }));
            reload();
          }, community.isMember ? 'Вы покинули сообщество.' : 'Вы вступили в сообщество.');
        }}>{community.isMember ? 'Покинуть сообщество' : 'Вступить в сообщество'}</button>
      <Feedback state={membership} />
      {viewer.id === community.userId && (
        <details className={formStyles.panel}>
          <summary>Управление сообществом</summary>
          <CommunityForm initial={community} buttonLabel="Сохранить изменения" onSave={async (body) => {
            await dispatch(requestAccount(path, { method: 'PATCH', body }));
            reload();
          }} />
          {confirming ? (
            <div className={styles.actions}>
              <p>Сообщество и его обсуждения будут удалены.</p>
              <button type="button" className={formStyles.danger} disabled={deletion.pending} onClick={() => deletion.run(async () => {
                await dispatch(requestAccount(path, { method: 'DELETE' }));
                navigate('/communities', { replace: true, state: { message: 'Сообщество удалено.' } });
              })}>Подтвердить удаление сообщества</button>
              <button type="button" className={formStyles.button} disabled={deletion.pending}
                onClick={() => setConfirming(false)}>Отмена</button>
            </div>
          ) : <button type="button" className={formStyles.danger}
            onClick={() => setConfirming(true)}>Удалить сообщество</button>}
          <Feedback state={deletion} />
        </details>
      )}
    </div>
  );
}

function CommunityDetails({ communityId, viewer, message }) {
  const path = '/communities/' + communityId;
  const resource = useAccountResource(path);
  const community = resource.data;
  const title = community?.title || 'Сообщество';
  usePageMetadata(title, title + '. ' + (community?.description || 'Участники и обсуждения сообщества.'), title + ', сообщество, ' + (community?.topic || 'кино'));

  if (!community) return <ResourceStatus resource={resource} />;
  return (
    <article className={styles.page}>
      <Link to="/communities">Все сообщества</Link>
      {message && <p className={formStyles.feedback} role="status">{message}</p>}
      {resource.error && <ResourceStatus resource={resource} />}
      <div className={styles.communityHeader}>
        <CommunityImage community={community} />
        <div>
          <p className={styles.muted}>{community.topic}</p>
          <h1>{community.title}</h1>
          <p className={styles.description}>{community.description}</p>
          <div className={styles.actions}><span>Создатель</span><Author user={community.creator} /></div>
          <p>Участников: {community.memberCount}</p>
        </div>
      </div>
      <CommunityControls community={community} viewer={viewer} reload={resource.reload} />
      <div className={styles.communityLayout}>
        <section aria-labelledby="discussion-title">
          <h2 id="discussion-title">Обсуждение</h2>
          <MessageFeed path={path + '/messages'} user={viewer} canPost={community.isMember} returnTo={path} />
        </section>
        <aside aria-labelledby="members-title">
          <h2 id="members-title">Участники</h2>
          {community.members.length ? (
            <ul className={styles.members}>
              {community.members.map((member) => <li key={member.id}><Author user={member} /></li>)}
            </ul>
          ) : <p>Пока нет участников.</p>}
        </aside>
      </div>
    </article>
  );
}

export function CommunityPage() {
  const { communityId } = useParams();
  const { state } = useLocation();
  const viewer = useSelector((store) => store.account.user);
  return <CommunityDetails key={communityId + ':' + (viewer?.id || '')}
    communityId={communityId} viewer={viewer} message={state?.message} />;
}
