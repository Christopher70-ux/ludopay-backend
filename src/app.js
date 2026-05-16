const express   = require('express');
const http      = require('http');
const { Server } = require('socket.io');
const cors      = require('cors');
const helmet    = require('helmet');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

// CORS — avant tout le reste
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  preflightContinue: false,
  optionsSuccessStatus: 204
}));



app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(express.json({ limit: '10kb' }));

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { success: false, message: 'Trop de requêtes.' }
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { success: false, message: 'Trop de tentatives.' }
});

app.use('/api/', globalLimiter);
app.use('/api/auth/login',    authLimiter);
app.use('/api/auth/register', authLimiter);

app.use('/api/auth',        require('./routes/auth'));
app.use('/api/wallet',      require('./routes/wallet'));
app.use('/api/tournaments', require('./routes/tournaments'));
app.use('/api/admin',       require('./routes/admin'));
app.use('/api/shop',        require('./routes/shop'));

const { startScheduler } = require('./services/scheduler');
startScheduler();

const salles = require('./socket/lobbySocket')(io);
require('./socket/gameSocket')(io, salles);

app.get('/health', (req, res) => {
  res.json({
    success: true,
    service: 'Ludopay API',
    version: '1.0.0',
    status:  'online',
    time:    new Date().toISOString()
  });
});

app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route introuvable.' });
});

app.use((err, req, res, next) => {
  console.error('Erreur:', err);
  res.status(500).json({ success: false, message: 'Erreur serveur interne.' });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`
  ╔══════════════════════════════════════╗
  ║   🎲 LUDOPAY — API DÉMARRÉE         ║
  ║   Port   : ${PORT}                      ║
  ║   Status : EN LIGNE ✅               ║
  ╚══════════════════════════════════════╝
  `);
});

module.exports = { app, io };