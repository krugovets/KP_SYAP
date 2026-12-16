import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { Link } from 'react-router-dom';
import { requestAccount } from './accountStore';
import { Author, Feedback, ResourceStatus, useFormAction } from './accountUi';
import styles from './Social.module.css';
import formStyles from './Account.module.css';

const pollDelay = 3000;
const maxLength = 1000;
const timeFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' });

function useMessageFeed(path) {
  const dispatch = useDispatch();
  const [feed, setFeed] = useState({ loading: true });
  const refresh = useRef(null);

  useEffect(() => {
    let timer;
    let active;
    let from;
    let disposed = false;

    async function load(older = false) {
      clearTimeout(timer);
      active?.abort();
      const controller = new AbortController();
      active = controller;
      if (older) setFeed((previous) => ({ ...previous, loadingOlder: true }));
      const query = new URLSearchParams();
      if (from) query.set('from', from);
      if (older) query.set('older', '1');
      const parameters = query.toString();
      let shouldPoll = true;
      try {
        const data = await dispatch(requestAccount(path + (parameters ? '?' + parameters : ''), {
          signal: controller.signal,
        }));
        if (controller.signal.aborted) return;
        from = data.from;
        setFeed({ data, loading: false, expanded: older });
      } catch (error) {
        shouldPoll = error.status !== 404;
        if (!controller.signal.aborted) setFeed((previous) => ({
          ...previous, error, loading: false, loadingOlder: false, expanded: false,
        }));
      } finally {
        if (shouldPoll && !disposed && !controller.signal.aborted) timer = setTimeout(load, pollDelay);
      }
    }

    // Следующий опрос начинается после ответа. При смене страницы запрос прекращается.
    refresh.current = load;
    void load();
    return () => {
      disposed = true;
      active?.abort();
      clearTimeout(timer);
      refresh.current = null;
    };
  }, [dispatch, path]);

  return { ...feed, reload: () => refresh.current?.(), loadOlder: () => refresh.current?.(true) };
}

function Message({ item, own, remove }) {
  const action = useFormAction();
  const [confirming, setConfirming] = useState(false);
  return (
    <li className={own ? styles.ownMessage : styles.message}>
      <div className={styles.byline}>
        <Author user={item.author} />
        {own && <span className={styles.muted}>Вы</span>}
        <time dateTime={item.createdAt}>{timeFormat.format(new Date(item.createdAt))}</time>
      </div>
      <p>{item.text}</p>
      {own && (confirming ? (
        <div className={styles.actions}>
          <button type="button" className={formStyles.danger} disabled={action.pending}
            onClick={() => action.run(() => remove(item.id))}>Подтвердить удаление</button>
          <button type="button" className={formStyles.button} disabled={action.pending}
            onClick={() => setConfirming(false)}>Отмена</button>
        </div>
      ) : <button type="button" className={styles.textButton} onClick={() => setConfirming(true)}>Удалить</button>)}
      <Feedback state={action} />
    </li>
  );
}

function MessageForm({ send }) {
  const [text, setText] = useState('');
  const action = useFormAction();

  return (
    <form className={styles.composer} onSubmit={(event) => {
      event.preventDefault();
      if (!text.trim()) return;
      void action.run(async () => {
        await send(text.trim());
        setText('');
      });
    }}>
      <label htmlFor="message-text">Сообщение</label>
      <textarea id="message-text" name="text" rows={3} value={text} maxLength={maxLength}
        onChange={(event) => setText(event.target.value)} disabled={action.pending} required />
      <div className={styles.actions}>
        <button className={formStyles.primary} type="submit" disabled={action.pending || !text.trim()}>
          Отправить
        </button>
        <span className={styles.muted}>{text.length} / {maxLength}</span>
      </div>
      <Feedback state={action} />
    </form>
  );
}

export default function MessageFeed({ path, user, canPost = true, returnTo }) {
  const dispatch = useDispatch();
  const feed = useMessageFeed(path);
  const viewport = useRef(null);
  const followsLatest = useRef(true);
  const lastSequence = useRef(0);
  const beforeOlder = useRef(null);
  const [unread, setUnread] = useState(false);
  const messages = feed.data?.messages;

  function scrollToLatest() {
    const element = viewport.current;
    followsLatest.current = true;
    if (element) element.scrollTop = element.scrollHeight;
    setUnread(false);
  }

  useLayoutEffect(() => {
    if (!messages || !viewport.current) return;
    const element = viewport.current;
    const newest = messages.at(-1)?.sequence || 0;
    if (feed.expanded && beforeOlder.current !== null) {
      element.scrollTop += element.scrollHeight - beforeOlder.current;
      beforeOlder.current = null;
    } else if (followsLatest.current) {
      element.scrollTop = element.scrollHeight;
    } else if (newest > lastSequence.current) {
      setUnread(true);
    }
    lastSequence.current = newest;
  }, [feed.expanded, messages]);

  async function send(text) {
    await dispatch(requestAccount(path, { method: 'POST', body: { text } }));
    scrollToLatest();
    feed.reload();
  }

  async function remove(id) {
    await dispatch(requestAccount(path + '/' + id, { method: 'DELETE' }));
    feed.reload();
  }

  if (!messages) return <ResourceStatus resource={feed} />;

  return (
    <div className={styles.thread}>
      <div className={styles.threadControls}>
        {feed.data.hasOlder && (
          <button type="button" className={formStyles.button} disabled={feed.loadingOlder}
            onClick={() => {
              beforeOlder.current = viewport.current.scrollHeight;
              feed.loadOlder();
            }}>{feed.loadingOlder ? 'Загрузка…' : 'Показать предыдущие сообщения'}</button>
        )}
        {unread && <button type="button" className={formStyles.button} onClick={scrollToLatest}>К новым сообщениям</button>}
      </div>
      {feed.error && <ResourceStatus resource={feed} />}
      <div ref={viewport} className={styles.viewport} role="log" tabIndex={0} aria-label="Лента сообщений"
        onScroll={(event) => {
          const element = event.currentTarget;
          followsLatest.current = element.scrollHeight - element.scrollTop - element.clientHeight < 60;
          if (followsLatest.current) setUnread(false);
        }}>
        {messages.length > 0 ? (
          <ol className={styles.messages}>
            {messages.map((item) => <Message key={item.id} item={item} own={user?.id === item.userId} remove={remove} />)}
          </ol>
        ) : <p className={styles.empty}>Сообщений пока нет.</p>}
      </div>
      {user && canPost ? <MessageForm send={send} /> : (
        <p className={styles.guestMessage}>
          {user ? 'Вступите в сообщество, чтобы написать сообщение.'
            : <><Link to="/login" state={{ returnTo }}>Войдите</Link>, чтобы написать сообщение.</>}
        </p>
      )}
    </div>
  );
}
