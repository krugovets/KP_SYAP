import { isMap } from 'immutable';
import { selectCriteria } from './catalogSelectors';
import { changeCriteria, createStore, resetCriteria } from './store';

test('фильтры в Redux обновляются через Immutable Map, а селектор сохраняет ссылку при том же состоянии', () => {
  const store = createStore();
  const previous = store.getState().catalog.criteria;
  expect(isMap(previous)).toBe(true);

  store.dispatch(changeCriteria({ query: 'Arrival', sort: 'rating' }));
  const changed = store.getState().catalog.criteria;
  expect(isMap(changed)).toBe(true);
  expect(changed).not.toBe(previous);
  expect(previous.get('query')).toBe('');
  expect(selectCriteria(store.getState())).toMatchObject({ query: 'Arrival', sort: 'rating' });
  expect(selectCriteria(store.getState())).toBe(selectCriteria(store.getState()));

  store.dispatch(resetCriteria());
  expect(selectCriteria(store.getState())).toMatchObject({ query: '', sort: 'newest' });
  expect(window.localStorage.getItem('postcinenma.catalog-sort')).toBe('newest');
});
