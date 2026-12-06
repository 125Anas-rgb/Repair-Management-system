const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const env = require('./config/env');
const prisma = require('./db');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const authRoutes = require('./modules/auth/auth.routes');
const shopRoutes = require('./modules/shops/shops.routes');
const staffRoutes = require('./modules/staff/staff.routes');
const customerRoutes = require('./modules/customers/customers.routes');
const ticketRoutes = require('./modules/tickets/tickets.routes');
const trackingRoutes = require('./modules/tracking/tracking.routes');

const app = express();

app.set('trust proxy', 1);
app.use(helmet());
// Web app origin is allowed; the mobile app sends no Origin header, so it passes too.
// During development the web app may also be opened from a phone on the same Wi-Fi (http://192.168.x.x:5173),
// so localhost and private-network addresses are allowed too. In production only WEB_APP_URL is allowed.
const DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/;
const allowOrigin = (origin) => origin === env.webAppUrl || (env.nodeEnv !== 'production' && DEV_ORIGIN.test(origin));
app.use(cors({ origin: (origin, cb) => cb(null, !origin || allowOrigin(origin)), credentials: false }));
app.use(express.json({ limit: '1mb' }));
if (env.nodeEnv !== 'test') app.use(morgan('dev'));

app.get('/api/v1/health', async (req, res) => {
  let database = 'down';
  try {
    await prisma.$queryRaw`SELECT 1`;
    database = 'up';
  } catch (err) {
    database = `down: ${err.message}`;
  }
  res.json({ status: 'ok', database, time: new Date().toISOString() });
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/shops', shopRoutes);
app.use('/api/v1/staff', staffRoutes);
app.use('/api/v1/customers', customerRoutes);
app.use('/api/v1/tickets', ticketRoutes);
// Public: the customer's tracking page behind the QR code (no sign-in).
app.use('/api/v1/track', trackingRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
