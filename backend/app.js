/**
 * ============================================================================
 * FILE: backend/app.js
 * MODULE: Express Application & Middleware Aggregator
 * PROJECT: Parampara — Sovereign Indian Heritage & GI Craft Marketplace
 * ============================================================================
 * 
 * PURPOSE:
 * Configures Express application, security middleware pipeline, CORS policies, rate limiting, and mounts modular REST API route controllers.
 * 
 * KEY RESPONSIBILITIES & CAPABILITIES:
 * - Applies Helmet HTTP security headers for content-security and frameguard protection
 * - Configures CORS origin whitelisting for local development and production Vercel/Render deployments
 * - Enforces express-rate-limit to protect against brute-force and denial-of-service attempts
 * - Mounts 8 domain-specific REST route handlers under /api (auth, products, artisans, orders, shipping, gi, chat, health)
 * - Provides global 404 handler and central error response middleware
 * 
 * HOW TO EXPLAIN THIS FILE IN AN INTERVIEW / VIVA:
 * "This file is the main Express application setup. It configures the security middleware pipeline—such as Helmet, CORS whitelisting, rate limiting, and gzip compression—and aggregates all modular REST API routes under the /api namespace."
 * ============================================================================
 */

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const path = require('path');
const { resolveTrustProxyConfig } = require('./utils/proxyConfig');
require('dotenv').config({ path: path.join(__dirname, '.env') });
require('dotenv').config();

const app = express();

// Verified proxy topology configuration (Phase 6):
// Render direct traffic traverses 1 managed ingress hop; local dev/tests use 0 (false).
// Never uses boolean `true` to prevent client X-Forwarded-For spoofing.
const trustProxyConfig = resolveTrustProxyConfig(process.env);
app.set('trust proxy', trustProxyConfig.setting);
app._trustProxyConfig = trustProxyConfig;

// Middleware
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

const defaultDevOrigins = [
  'http://localhost:3000',
  'http://localhost:5000',
  'http://127.0.0.1:5000',
  'http://127.0.0.1:5500',
  'http://localhost:5500',
  'http://localhost:8080',
  'https://parampara-a-e-com-website.vercel.app',
  'https://parampara-a-e-com-website-1.onrender.com'
];

// --- Security Headers (helmet) ---
// Configured to permit required CDN assets, Razorpay SDK, Google GIS SDK, Apple ID SDK, fonts, images, and inline event listeners
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          "'unsafe-inline'",
          "'unsafe-eval'",
          "https://cdn.tailwindcss.com",
          "https://accounts.google.com",
          "https://appleid.cdn-apple.com",
          "https://cdnjs.cloudflare.com",
          "https://unpkg.com",
          "https://checkout.razorpay.com"
        ],
        scriptSrcAttr: [
          "'self'",
          "'unsafe-inline'"
        ],
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          "https://fonts.googleapis.com",
          "https://cdnjs.cloudflare.com",
          "https://accounts.google.com"
        ],
        fontSrc: [
          "'self'",
          "https://fonts.gstatic.com",
          "https://cdnjs.cloudflare.com"
        ],
        imgSrc: [
          "'self'",
          "data:",
          "blob:",
          "https://assets.ls-assets.com",
          "https://cdn-icons-png.flaticon.com",
          "https://picsum.photos",
          "https://images.unsplash.com",
          "https://*.googleusercontent.com"
        ],
        connectSrc: [
          "'self'",
          "http://localhost:5000",
          "http://127.0.0.1:5000",
          "https://accounts.google.com",
          "https://appleid.cdn-apple.com",
          "https://parampara-a-e-com-website-1.onrender.com",
          "https://parampara-a-e-com-website.vercel.app",
          "https://*.vercel.app",
          "https://api.razorpay.com",
          "https://lumberjack.razorpay.com"
        ],
        frameSrc: [
          "'self'",
          "https://accounts.google.com",
          "https://appleid.cdn-apple.com",
          "https://api.razorpay.com",
          "https://checkout.razorpay.com"
        ]
      }
    }
  })
);

// --- CORS ---
app.use(cors({
  origin: function (origin, callback) {
    if (!origin) return callback(null, true);

    const originsList = allowedOrigins.length > 0 ? allowedOrigins : defaultDevOrigins;
    if (originsList.includes(origin) || process.env.NODE_ENV !== 'production') {
      return callback(null, true);
    }

    try {
      const url = new URL(origin);
      if (url.hostname.endsWith('.vercel.app') || url.hostname === 'vercel.app') {
        return callback(null, true);
      }
      if (url.hostname.endsWith('.onrender.com') || url.hostname === 'onrender.com') {
        return callback(null, true);
      }
      if (url.hostname.endsWith('github.io')) {
        return callback(null, true);
      }
    } catch (e) {}

    return callback(null, false);
  },
  credentials: true
}));

const isTestEnv = () => process.env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_IN_TEST !== 'true';

// --- Public Catalogue / Directory Read Rate Limiter ---
const publicReadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  skip: (req) => isTestEnv() || req.method !== 'GET',
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many browsing requests from this IP, please try again after 15 minutes.' }
});

// --- Global / Interactive API Rate Limiter ---
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  skip: isTestEnv,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests from this IP, please try again after 15 minutes.' }
});

// --- Write-Only Rate Limiter for Public Read Routes ---
const writeApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  skip: (req) => isTestEnv() || req.method === 'GET' || req.method === 'HEAD',
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many write requests from this IP, please try again after 15 minutes.' }
});

// --- Auth-Specific Rate Limiter ---
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  skip: isTestEnv,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many authentication attempts, please try again after 15 minutes.' }
});

app.use(compression());
// Capture rawBody ONLY on Razorpay webhook endpoint (avoids per-request Buffer copy across all API routes)
const webhookJsonParser = express.json({
  limit: '2mb',
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
});
app.use('/webhook/razorpay', webhookJsonParser);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// --- Startup Production Readiness Warnings ---
(function checkProductionReadiness() {
  const warnings = [];
  const jwtSecret = process.env.JWT_SECRET || '';
  const googleClientId = process.env.GOOGLE_CLIENT_ID || '';
  const rzpKey = process.env.RAZORPAY_KEY_ID || '';

  if (!jwtSecret || jwtSecret.length < 64 || jwtSecret === 'your_jwt_secret_64_character_random_hex_string_here') {
    warnings.push('⚠️  JWT_SECRET is weak or not set. Generate one: node -e "console.log(require(\'crypto\').randomBytes(64).toString(\'hex\'))"');
  }
  if (['YOUR_GOOGLE_CLIENT_ID_GOES_HERE', 'GOOGLE_CLIENT_ID_PLACEHOLDER', 'dummy-client-id', 'YOUR_GOOGLE_CLIENT_ID', ''].includes(googleClientId)) {
    warnings.push('ℹ️  GOOGLE_CLIENT_ID is not configured — Google Sign-In will use Google GIS client SDK & demo fallbacks.');
  }
  if (!rzpKey || rzpKey.includes('your_') || rzpKey.includes('placeholder')) {
    warnings.push('ℹ️  RAZORPAY_KEY_ID not configured — payments will run in Smart Sandbox Simulation Mode.');
  }
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.ALLOWED_ORIGINS) {
      warnings.push('⚠️  ALLOWED_ORIGINS is not set in production — CORS will use dev defaults.');
    }
  }
  if (warnings.length > 0) {
    console.warn('\n╔══════════════════════════════════════════════╗');
    console.warn('║       PARAMPARA PRODUCTION READINESS         ║');
    console.warn('╚══════════════════════════════════════════════╝');
    warnings.forEach(w => console.warn(w));
    console.warn('');
  }
})();

const ordersRouter = require('./routes/orders');

// Razorpay Dedicated Webhook Endpoint
app.post('/webhook/razorpay', ordersRouter.handleRazorpayWebhook);

// Apply rate limiters and route handlers
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/google', authLimiter);
app.use('/api/auth/send-otp', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/health', require('./routes/health'));
app.use('/api/auth', apiLimiter, require('./routes/auth'));
app.use('/api/products', publicReadLimiter, writeApiLimiter, require('./routes/products'));
app.use('/api/artisans', publicReadLimiter, require('./routes/artisans'));
app.use('/api/saathi', apiLimiter, require('./routes/saathi'));
app.use('/api/gi', publicReadLimiter, require('./routes/gi'));
app.use('/api/orders', apiLimiter, ordersRouter);
app.use('/api/shipping', apiLimiter, require('./routes/shipping'));

// Parampara Mitra Chatbot Endpoint
app.use('/api/chat', apiLimiter, require('./routes/chat'));

// Guard private/internal repository files from static serving while keeping public shared UMD modules accessible
const PUBLIC_BACKEND_SHARED_FILES = new Set([
  '/backend/services/catalogService.js',
  '/backend/services/shippingPolicy.js'
]);
const BLOCKED_STATIC_PREFIXES = [
  '/.planning',
  '/.git',
  '/.github',
  '/backend',
  '/tests',
  '/scripts',
  '/scratch',
  '/node_modules'
];
const BLOCKED_STATIC_EXACT = new Set([
  '/PARAMPARA_PLAN.md',
  '/PARAMPARA_Tracker.html',
  '/PARAMPARA_Tracker',
  '/TECH_STACK_EXPLAINER.md',
  '/.env',
  '/.vercelignore',
  '/package.json',
  '/package-lock.json',
  '/vercel.json'
]);

app.use((req, res, next) => {
  const cleanPath = (req.path || '/').replace(/\/+$/, '') || '/';
  if (PUBLIC_BACKEND_SHARED_FILES.has(cleanPath)) {
    return next();
  }
  if (
    BLOCKED_STATIC_EXACT.has(cleanPath) ||
    BLOCKED_STATIC_PREFIXES.some(prefix => cleanPath === prefix || cleanPath.startsWith(prefix + '/')) ||
    /\.(bak|log|env)$/i.test(cleanPath)
  ) {
    return res.status(404).json({ message: 'Not found' });
  }
  return next();
});

// Serve Static Frontend Files (cleanUrls extension resolution matches Vercel behavior)
app.use(express.static(path.join(__dirname, '..'), { extensions: ['html'] }));

// Fallback to index.html for root
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'index.html'));
});

module.exports = app;
