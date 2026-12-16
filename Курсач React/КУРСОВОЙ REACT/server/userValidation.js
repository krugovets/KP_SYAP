const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function field(value, label, max, min = 1) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (result.length < min || result.length > max) {
    throw new ApiError(400, `Поле «${label}» должно содержать от ${min} до ${max} символов.`);
  }
  return result;
}

function identity(value) {
  return value.normalize('NFKC').toLowerCase().replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function imageData(value, required = false) {
  if (value == null && !required) return null;
  if (typeof value !== 'string') throw new ApiError(400, 'Выберите изображение JPEG, PNG или WebP.');
  if (value.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 30) {
    throw new ApiError(413, 'Изображение должно занимать не больше 2 МБ.');
  }
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[2].length % 4 !== 0) throw new ApiError(400, 'Выберите изображение JPEG, PNG или WebP.');

  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > MAX_IMAGE_BYTES) throw new ApiError(413, 'Изображение должно занимать не больше 2 МБ.');

  // MIME из браузера сверяется с сигнатурами и основными признаками формата.
  const formats = {
    jpeg: bytes.length >= 12 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      && bytes.at(-2) === 255 && bytes.at(-1) === 217,
    png: bytes.length >= 45 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      && bytes.toString('ascii', 12, 16) === 'IHDR'
      && bytes.subarray(-12).toString('hex') === '0000000049454e44ae426082',
    webp: bytes.length >= 20 && bytes.toString('ascii', 0, 4) === 'RIFF'
      && bytes.toString('ascii', 8, 12) === 'WEBP' && /^VP8[ LX]$/.test(bytes.toString('ascii', 12, 16))
      && bytes.readUInt32LE(4) === bytes.length - 8,
  };
  if (!formats[match[1]]) throw new ApiError(400, 'Содержимое файла не соответствует формату изображения.');
  return { bytes, extension: match[1] === 'jpeg' ? 'jpg' : match[1] };
}

function publicUser(user) {
  return { id: user.id, username: user.username, displayName: user.displayName, bio: user.bio, avatarUrl: user.avatarUrl };
}

function sameFilm(first, second) {
  if (first.year !== second.year) return false;
  const titles = (film) => [film.title, film.originalTitle, film.englishTitle, ...(film.titleAliases || [])]
    .filter(Boolean).map(identity).filter(Boolean);
  return titles(first).some((title) => titles(second).includes(title));
}

module.exports = { ApiError, field, identity, imageData, publicUser, sameFilm };
