/**
 * ============================================================================
 * FILE: backend/server.js
 * MODULE: Server Runtime Bootstrap
 * PROJECT: Parampara — Sovereign Indian Heritage & GI Craft Marketplace
 * ============================================================================
 * 
 * PURPOSE:
 * Entry point and HTTP server cluster bootstrap for the Parampara backend API.
 * 
 * KEY RESPONSIBILITIES & CAPABILITIES:
 * - Loads environment variables from root and local .env files
 * - Initializes 3-tier resilient MongoDB database connection via connectDB()
 * - Binds Express application cluster to process.env.PORT or port 5000
 * - Provides clean startup logging and port listening confirmation
 * 
 * HOW TO EXPLAIN THIS FILE IN AN INTERVIEW / VIVA:
 * "This is the server entry point. It loads environment variables with dotenv, initializes our 3-tier resilient database connection, and starts the Express HTTP server listening on port 5000."
 * ============================================================================
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
require('dotenv').config();

const app = require('./app');
const connectDB = require('./config/db');

// Connect to Database
connectDB();

const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => {
  console.log(`🚀 Parampara Web Server running on http://localhost:${PORT}`);
});

// Graceful shutdown for Render redeploys / container signals
const mongoose = require('mongoose');
let isShuttingDown = false;
function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`\nReceived ${signal}. Draining HTTP connections and closing MongoDB...`);
  server.close(async () => {
    try {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
    } catch (_) {}
    process.exit(0);
  });
  const forceTimer = setTimeout(() => process.exit(1), 10000);
  if (typeof forceTimer.unref === 'function') forceTimer.unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
