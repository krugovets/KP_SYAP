const { readFile, mkdir, writeFile, rename, rm } = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const path = require('node:path');

function createUserStorage(directory = path.join(__dirname, 'data')) {
  const filename = path.join(directory, 'accounts.json');
  const mediaDirectory = path.join(directory, 'media');
  let state;
  let loading;
  let queue = Promise.resolve();

  async function load() {
    if (state) return state;
    if (!loading) {
      loading = readFile(filename, 'utf8').then(JSON.parse).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
        return { users: [], sessions: [], films: [], referencedFilms: {}, ratings: [], reviews: [], comments: [], lists: [], collections: [] };
      }).then((initial) => {
        // Старые файлы аккаунтов получают поля социальных функций при первом чтении.
        initial.communities ??= [];
        initial.memberships ??= [];
        initial.messages ??= [];
        initial.messageSequence ??= 0;
        state = initial;
        return state;
      }).finally(() => { loading = undefined; });
    }
    return loading;
  }

  // Копия становится видимой только после записи. Ошибка одной операции не блокирует очередь.
  function update(change) {
    const operation = queue.then(async () => {
      const draft = structuredClone(await load());
      const result = await change(draft);
      await mkdir(directory, { recursive: true });
      const temporary = filename + '.tmp';
      try {
        await writeFile(temporary, JSON.stringify(draft), 'utf8');
        await rename(temporary, filename);
      } catch (error) {
        await rm(temporary, { force: true }).catch(() => {});
        throw error;
      }
      state = draft;
      return result;
    });
    queue = operation.catch(() => {});
    return operation;
  }

  async function read() {
    await queue;
    return load();
  }

  // Имя файла генерирует только сервер. Удалять можно только собственные ссылки хранилища.
  async function saveImage(image) {
    const filename = randomUUID() + '.' + image.extension;
    await mkdir(mediaDirectory, { recursive: true });
    await writeFile(path.join(mediaDirectory, filename), image.bytes, { flag: 'wx' });
    return '/api/media/' + filename;
  }

  async function removeImage(url) {
    const filename = url?.split('/').at(-1);
    if (validMediaName(filename)) await rm(path.join(mediaDirectory, filename), { force: true });
  }

  return { read, update, saveImage, removeImage, mediaDirectory };
}

function validMediaName(value) {
  return /^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(value || '');
}

module.exports = { createUserStorage, validMediaName };
