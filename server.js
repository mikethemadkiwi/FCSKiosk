const express = require('express');
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const app = express();
// Set view engine to Pug
app.set('view engine', 'pug');
app.set('views', path.join(__dirname, 'views'));
// Middleware
app.use(express.static(path.join(__dirname, 'public')));
// Routes
app.get('/', (req, res) => {
  res.render('index', { title: 'FruitSalad', protocol: req.protocol });
});
// HTTP Server
const HTTP_PORT = process.env.HTTP_PORT || 3000;
http.createServer(app).listen(HTTP_PORT, () => {
  console.log(`✓ HTTP Server running on http://localhost:${HTTP_PORT}`);
});
// HTTPS Server
const HTTPS_PORT = process.env.HTTPS_PORT || 3443;
const keyPath = path.join(__dirname, 'certs', 'server.key');
const certPath = path.join(__dirname, 'certs', 'server.crt');
try {
  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    const options = {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath)
    };
    https.createServer(options, app).listen(HTTPS_PORT, () => {
      console.log(`✓ HTTPS Server running on https://localhost:${HTTPS_PORT}`);
    });
  } else {
    console.warn('⚠ SSL certificates not found. Generate them with: npm run generate-certs');
    console.warn('⚠ HTTPS server will not start. Only HTTP available.');
  }
} catch (error) {
  console.error('Error starting HTTPS server:', error.message);
  console.warn('⚠ HTTPS server failed to start. Only HTTP available.');
}
// Error handling
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).render('error', { title: 'Error', message: err.message });
});
// 404 handler
app.use((req, res) => {
  res.status(404).render('404', { title: '404 Not Found', url: req.originalUrl });
});
console.log('VibeSSite Server Starting...');