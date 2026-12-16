import { useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import { Link } from 'react-router-dom';
import { requestAccount } from './accountStore';
import styles from './Account.module.css';

export function useAccountResource(path) {
  const dispatch = useDispatch();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({});
  useEffect(() => {
    const controller = new AbortController();
    dispatch(requestAccount(path, { signal: controller.signal }))
      .then((data) => {
        if (!controller.signal.aborted) setResult({ path, attempt, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult((previous) => ({
          path, attempt, error, data: previous.path === path ? previous.data : undefined,
        }));
      });
    return () => controller.abort();
  }, [attempt, dispatch, path]);
  return {
    ...(result.path === path && result.attempt === attempt
      ? result : { loading: true, data: result.path === path ? result.data : undefined }),
    reload: () => setAttempt((previous) => previous + 1),
  };
}

export function useFormAction() {
  const [state, setState] = useState({});
  async function run(action, success) {
    if (state.pending) return;
    setState({ pending: true });
    try {
      await action();
      setState(success ? { success } : {});
    } catch (error) {
      setState({ error: error.message || 'Не удалось выполнить действие.' });
    }
  }
  return { ...state, run };
}

export function Feedback({ state }) {
  if (state.error) return <p className={styles.error} role="alert">{state.error}</p>;
  if (state.pending) return <p className={styles.feedback} role="status">Сохраняем…</p>;
  if (state.success) return <p className={styles.feedback} role="status">{state.success}</p>;
  return null;
}

export function ResourceStatus({ resource }) {
  if (resource.loading) return <p role="status">Загрузка…</p>;
  return (
    <div>
      <p className={styles.error} role="alert">{resource.error?.message}</p>
      <button className={styles.button} type="button" onClick={resource.reload}>Повторить</button>
    </div>
  );
}

export function Avatar({ user, large = false }) {
  const className = large ? styles.largeAvatar : styles.avatar;
  return user.avatarUrl
    ? <img className={className} src={user.avatarUrl} alt="" />
    : <span className={className} aria-hidden="true">{Array.from(user.displayName)[0]?.toLocaleUpperCase('ru')}</span>;
}

export function Author({ user }) {
  if (!user) return null;
  return (
    <Link className={styles.author} to={'/profiles/' + user.id}>
      <Avatar user={user} /> {user.displayName}
    </Link>
  );
}

export async function uploadValue(file) {
  if (!file?.size) return undefined;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Выберите изображение JPEG, PNG или WebP.');
  }
  if (file.size > 2 * 1024 * 1024) throw new Error('Изображение должно занимать не больше 2 МБ.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Не удалось прочитать изображение.'));
    reader.readAsDataURL(file);
  });
}

export function ImageInput({ name, label, required }) {
  return (
    <label>{label}
      <input type="file" name={name} accept="image/jpeg,image/png,image/webp" required={required} />
      <small>JPEG, PNG или WebP, до 2 МБ</small>
    </label>
  );
}
