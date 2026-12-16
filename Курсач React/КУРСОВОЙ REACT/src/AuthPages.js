import { useDispatch, useSelector } from 'react-redux';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { authenticate, loadSession, logout } from './accountStore';
import { Feedback, useFormAction } from './accountUi';
import usePageMetadata from './usePageMetadata';
import styles from './Account.module.css';

export function AuthPage({ register = false }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { state } = useLocation();
  const user = useSelector((store) => store.account.user);
  const action = useFormAction();
  const title = register ? 'Регистрация' : 'Вход';
  usePageMetadata(title, title + ' в PostCinenma.', title.toLowerCase() + ', аккаунт, киноафиша');

  function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    void action.run(async () => {
      await dispatch(authenticate(register ? 'register' : 'login', data));
      navigate(state?.returnTo || '/profile', {
        replace: true,
        state: { message: register ? 'Аккаунт создан.' : 'Вы вошли в аккаунт.' },
      });
    });
  }

  if (user) return <Navigate to={state?.returnTo || '/profile'} replace />;

  return (
    <section className={styles.authPage}>
      <div>
        <h1>{title}</h1>
        <p>Оценивайте фильмы, ведите списки просмотра и собирайте свои подборки.</p>
      </div>
      <form className={styles.form} onSubmit={submit}>
        {register && <label>Имя пользователя
          <input name="username" minLength={3} maxLength={32} autoComplete="username" required />
        </label>}
        <label>Электронная почта
          <input name="email" type="email" maxLength={254} autoComplete="email" required />
        </label>
        <label>Пароль
          <input name="password" type="password" minLength={register ? 8 : undefined} maxLength={128}
            autoComplete={register ? 'new-password' : 'current-password'} required />
        </label>
        <Feedback state={action} />
        <button className={styles.primary} type="submit" disabled={action.pending}>
          {register ? 'Создать аккаунт' : 'Войти'}
        </button>
        <Link to={register ? '/login' : '/register'} state={state}>
          {register ? 'У меня уже есть аккаунт' : 'Зарегистрироваться'}
        </Link>
      </form>
    </section>
  );
}

export function withAuth(Page) {
  return function ProtectedPage(props) {
    const { user, status } = useSelector((store) => store.account);
    const dispatch = useDispatch();
    const location = useLocation();
    if (status === 'failed') {
      return (
        <div>
          <p role="alert">Не удалось проверить сессию.</p>
          <button type="button" onClick={() => dispatch(loadSession())}>Повторить</button>
        </div>
      );
    }
    if (status !== 'ready') return <p role="status">Проверяем сессию…</p>;
    if (!user) return <Navigate to="/login" state={{ returnTo: location.pathname }} replace />;
    return <Page {...props} user={user} />;
  };
}

export function LogoutButton() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const action = useFormAction();

  return (
    <div>
      <button className={styles.button} type="button" disabled={action.pending} onClick={() => action.run(async () => {
        await dispatch(logout());
        navigate('/', { replace: true });
      })}>Выйти</button>
      <Feedback state={action} />
    </div>
  );
}
