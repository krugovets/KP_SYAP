const { createProxyMiddleware } = require('http-proxy-middleware');

module.exports = function setupProxy(app) {
  // Отдельный прокси CRA работает и без активного сетевого интерфейса.
  app.use(createProxyMiddleware(
    (pathname) => pathname === '/api' || pathname.startsWith('/api/'),
    { target: 'http://127.0.0.1:3001' }
  ));
};
