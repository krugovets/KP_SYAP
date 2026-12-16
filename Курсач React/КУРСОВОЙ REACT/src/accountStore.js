import { createSlice } from '@reduxjs/toolkit';

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Данные форм остаются внутри thunk и не попадают в журнал действий Redux.
export const requestAccount = (path, { method = 'GET', body, signal } = {}) => async () => {
  const options = { method, signal };
  if (method !== 'GET') {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body || {});
  }
  let response;
  try {
    response = await fetch('/api' + path, options);
  } catch {
    throw new RequestError(0, 'Не удалось связаться с сервером.');
  }
  const data = await response.json().catch(() => undefined);
  if (!response.ok) throw new RequestError(response.status, data?.message || 'Не удалось выполнить запрос.');
  if (data === undefined) throw new RequestError(502, 'Сервер вернул некорректный ответ.');
  return data;
};

const account = createSlice({
  name: 'account',
  initialState: { user: null, status: 'idle' },
  reducers: {
    checking(state) { state.status = 'loading'; },
    setUser(state, action) {
      state.user = action.payload;
      state.status = 'ready';
    },
    sessionError(state) { state.status = 'failed'; },
  },
});

export const { setUser } = account.actions;
export const accountReducer = account.reducer;

export const loadSession = () => async (dispatch, getState) => {
  if (getState().account.status === 'loading') return;
  dispatch(account.actions.checking());
  try {
    const user = await dispatch(requestAccount('/auth/me'));
    if (getState().account.status === 'loading') dispatch(setUser(user));
  } catch {
    if (getState().account.status === 'loading') dispatch(account.actions.sessionError());
  }
};

export const authenticate = (mode, body) => async (dispatch) => {
  const user = await dispatch(requestAccount('/auth/' + mode, { method: 'POST', body }));
  dispatch(setUser(user));
  return user;
};

export const logout = () => async (dispatch) => {
  await dispatch(requestAccount('/auth/logout', { method: 'POST' }));
  dispatch(setUser(null));
};
