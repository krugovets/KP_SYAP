const { randomBytes, randomUUID, createHash, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const { ApiError, field, publicUser } = require('./userValidation');

const derive = promisify(scrypt);
const cookieName = 'postcinenma_session';
const sessionAge = 7 * 24 * 60 * 60 * 1000;
const digest = (token) => createHash('sha256').update(token).digest('hex');

function sessionToken(request) {
  const entry = request.headers.cookie?.split(';').map((item) => item.trim())
    .find((item) => item.startsWith(cookieName + '='));
  const token = entry?.slice(cookieName.length + 1);
  return /^[a-f\d]{64}$/.test(token || '') ? token : null;
}

function cookieOptions(request) {
  return { httpOnly: true, sameSite: 'lax', secure: request.secure, path: '/' };
}

function makeSession(state, user, request) {
  const previous = sessionToken(request);
  state.sessions = state.sessions.filter((session) =>
    session.expiresAt > Date.now() && (!previous || session.digest !== digest(previous)));
  const token = randomBytes(32).toString('hex');
  state.sessions.push({ digest: digest(token), userId: user.id, expiresAt: Date.now() + sessionAge });
  return { token, user: publicUser(user) };
}

function authRoutes(router, storage) {
  const failures = new Map();

  router.use(async (request, response, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      if (['cross-site', 'same-site'].includes(request.get('Sec-Fetch-Site'))) {
        throw new ApiError(403, 'Запрос должен быть отправлен с сайта PostCinenma.');
      }
      if (!request.is('application/json')) throw new ApiError(415, 'Ожидается запрос в формате JSON.');
    }
    const token = sessionToken(request);
    if (token) {
      const state = await storage.read();
      const session = state.sessions.find((item) => item.digest === digest(token) && item.expiresAt > Date.now());
      request.sessionDigest = session?.digest;
      request.userId = session?.userId;
    }
    if (request.userId || request.path.startsWith('/auth/')) response.set('Cache-Control', 'no-store');
    next();
  });

  function sendSession(request, response, session, status = 200) {
    response.cookie(cookieName, session.token, { ...cookieOptions(request), maxAge: sessionAge });
    return response.status(status).json(session.user);
  }

  router.get('/auth/me', async (request, response) => {
    const state = await storage.read();
    const user = state.users.find((item) => item.id === request.userId);
    response.json(user ? { ...publicUser(user), email: user.email } : null);
  });

  router.post('/auth/register', async (request, response) => {
    const username = field(request.body?.username, 'Имя пользователя', 32, 3);
    const email = field(request.body?.email, 'Электронная почта', 254).toLowerCase();
    const password = request.body?.password;
    if (!/^[\p{L}\p{N}_.-]+$/u.test(username)) throw new ApiError(400, 'В имени пользователя допустимы буквы, цифры, точка, дефис и подчёркивание.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, 'Укажите корректную электронную почту.');
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      throw new ApiError(400, 'Пароль должен содержать от 8 до 128 символов.');
    }
    const salt = randomBytes(16).toString('hex');
    const hash = (await derive(password, salt, 64)).toString('hex');
    const session = await storage.update((state) => {
      const usernameKey = username.normalize('NFKC').toLowerCase();
      if (state.users.some((user) => user.usernameKey === usernameKey || user.email === email)) {
        throw new ApiError(409, 'Имя пользователя или электронная почта уже заняты.');
      }
      const user = { id: randomUUID(), username, usernameKey, displayName: username, email, salt, hash, bio: '', avatarUrl: null };
      state.users.push(user);
      return makeSession(state, user, request);
    });
    return sendSession(request, response, session, 201);
  });

  router.post('/auth/login', async (request, response) => {
    const email = field(request.body?.email, 'Электронная почта', 254).toLowerCase();
    const password = request.body?.password;
    if (typeof password !== 'string' || password.length > 128) throw new ApiError(400, 'Проверьте электронную почту и пароль.');
    const now = Date.now();
    for (const [ip, entry] of failures) if (entry.until <= now) failures.delete(ip);
    const attempts = failures.get(request.ip) || { count: 0, until: now + 60_000 };
    if (attempts.count >= 10) throw new ApiError(429, 'Слишком много попыток. Попробуйте через минуту.');
    attempts.count += 1;
    failures.set(request.ip, attempts);
    const state = await storage.read();
    const user = state.users.find((item) => item.email === email);
    const hash = await derive(password, user?.salt || 'unused-account-salt', 64);
    if (!user || !timingSafeEqual(hash, Buffer.from(user.hash, 'hex'))) {
      throw new ApiError(401, 'Неверная электронная почта или пароль.');
    }
    failures.delete(request.ip);
    const session = await storage.update((draft) => makeSession(draft, user, request));
    return sendSession(request, response, session);
  });

  router.post('/auth/logout', async (request, response) => {
    if (request.sessionDigest) await storage.update((state) => {
      state.sessions = state.sessions.filter((session) => session.digest !== request.sessionDigest);
    });
    response.clearCookie(cookieName, cookieOptions(request)).json({ ok: true });
  });
}

function requireUser(request, response, next) {
  if (!request.userId) throw new ApiError(401, 'Войдите в аккаунт, чтобы выполнить это действие.');
  next();
}

module.exports = { authRoutes, requireUser };
