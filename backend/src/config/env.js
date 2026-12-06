require('dotenv').config({ quiet: true });

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}. Copy .env.example to .env and fill it in.`);
  }
  return value;
}

const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwt: {
    accessSecret: required('JWT_ACCESS_SECRET'),
    refreshSecret: required('JWT_REFRESH_SECRET'),
    accessExpires: process.env.JWT_ACCESS_EXPIRES || '15m',
    refreshDays: Number(process.env.JWT_REFRESH_DAYS || 7),
  },
  webAppUrl: process.env.WEB_APP_URL || 'http://localhost:5173',
};

// Key that turns a tracking-link id into the token printed in the QR code (HMAC-SHA256).
// Optional in .env: TRACKING_LINK_SECRET. Without it, a key is derived from JWT_ACCESS_SECRET.
// Changing it makes existing QR codes impossible to show again (they keep working, only reprinting needs a new one).
env.trackingSecret = process.env.TRACKING_LINK_SECRET || `tracking:${env.jwt.accessSecret}`;

module.exports = env;
