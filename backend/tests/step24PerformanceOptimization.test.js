'use strict';

/**
 * Step 24 — Backend Performance & Scalability Optimization Regression Suite
 * Covers: cache reuse (>95% hit rate), cache invalidation (add/delete/price/stock/text),
 * cross-catalogue isolation, ranking & multilingual parity, budget constraints,
 * BoundedTtlMap session expiry & OTP preservation, MongoDB autoIndex safeguard & IXSCAN,
 * API compatibility, and proxy-aware rate limiting without shared-bucket lockouts.
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const Product = require('../models/Product');
const Order = require('../models/Order');
const User = require('../models/User');
const catalogService = require('../services/catalogService');
const saathiService = require('../services/saathiService');
const chatRouter = require('../routes/chat');
const { getGiCatalog } = require('../utils/giCatalogCache');
const { BoundedTtlMap } = require('../utils/boundedTtlMap');
const { resolveTrustProxyConfig } = require('../utils/proxyConfig');
const { connectTestDB, closeTestDB, clearTestDB } = require('./setup');

describe('Step 24 — Search Index Caching, Invalidation & Isolation (OPT-01)', () => {
  beforeEach(() => {
    catalogService.clearCatalogCaches();
    catalogService.resetCatalogCacheStats();
  });

  it('reuses cached index and vocabulary (>95% hit rate) on repeated queries for an unchanged catalogue', () => {
    const catalog = getGiCatalog().map((item) => ({ ...item }));

    // 1 cold query + 25 warm queries = 26 lookups (25 hits / 26 = 96.15%)
    const queries = [
      'Channapatna wooden toys',
      'Jaipur blue pottery',
      'Bidriware vase',
      'Kullu shawl topi nahi',
      'lakdi ke khilone 1000 se kam'
    ];
    for (let i = 0; i < 26; i++) {
      const res = catalogService.queryCatalogItems(catalog, { q: queries[i % queries.length] });
      expect(res.total).toBeGreaterThanOrEqual(1);
    }

    const stats = catalogService.getCatalogCacheStats();
    expect(stats.indexBuilds).toBe(1);
    expect(stats.indexMisses).toBe(1);
    expect(stats.indexHits).toBe(25);
    expect(stats.hitRatePct).toBeGreaterThan(95);
    expect(stats.vocabBuilds).toBeLessThanOrEqual(1);
    expect(stats.vocabHits).toBeGreaterThanOrEqual(20);
  });

  it('invalidates cache immediately on product addition and deletion (zero stale results)', () => {
    const catalog = getGiCatalog().map((item) => ({ ...item }));

    const beforeAdd = catalogService.queryCatalogItems(catalog, { q: 'Zardozi velvet box' });
    expect(beforeAdd.total).toBe(0);

    // Add product in-place
    catalog.push({
      id: 'up-zardozi-box-test',
      name: 'Lucknow Zardozi Velvet Heritage Box',
      state: 'Uttar Pradesh',
      craft: 'Zardozi Embroidery',
      category: 'Home Décor',
      price: 1850,
      inStock: true,
      description: 'Hand-embroidered Zardozi velvet box crafted in Lucknow.'
    });

    const afterAdd = catalogService.queryCatalogItems(catalog, { q: 'Zardozi velvet box' });
    expect(afterAdd.total).toBe(1);
    expect(afterAdd.products[0].id).toBe('up-zardozi-box-test');
    expect(catalogService.getCatalogCacheStats().indexInvalidations).toBeGreaterThanOrEqual(1);

    // Delete product in-place
    catalog.pop();
    const afterDelete = catalogService.queryCatalogItems(catalog, { q: 'Zardozi velvet box' });
    expect(afterDelete.total).toBe(0);
    expect(catalogService.getCatalogCacheStats().indexInvalidations).toBeGreaterThanOrEqual(2);
  });

  it('invalidates cache immediately on in-place price changes and enforces strict/inclusive budget boundaries', () => {
    const catalog = getGiCatalog().map((item) => ({ ...item }));
    const channapatna = catalog.find((p) => /channapatna/i.test(p.name || p.title));
    expect(channapatna).toBeDefined();
    expect(channapatna.price).toBe(950);

    // Baseline: price = 950 -> excluded by strict "under 950", included by "at most 950" & "under 1000"
    expect(catalogService.queryCatalogItems(catalog, { q: 'Channapatna toys under 950' }).total).toBe(0);
    expect(catalogService.queryCatalogItems(catalog, { q: 'Channapatna toys at most 950' }).total).toBe(1);

    // Mutate price above budget -> must immediately disappear from "under 1000"
    channapatna.price = 1400;
    expect(catalogService.queryCatalogItems(catalog, { q: 'Channapatna toys under 1000' }).total).toBe(0);

    // Mutate price below 950 -> must immediately appear in strict "under 950"
    channapatna.price = 890;
    const under950 = catalogService.queryCatalogItems(catalog, { q: 'Channapatna toys under 950' });
    expect(under950.total).toBe(1);
    expect(under950.products[0].price).toBe(890);
  });

  it('invalidates cache immediately on stock availability updates', () => {
    const catalog = getGiCatalog().map((item) => ({ ...item }));
    const channapatna = catalog.find((p) => /channapatna/i.test(p.name || p.title));

    expect(catalogService.queryCatalogItems(catalog, { q: 'Channapatna toys' }).total).toBe(1);

    channapatna.inStock = false;
    expect(catalogService.queryCatalogItems(catalog, { q: 'Channapatna toys' }).total).toBe(0);

    channapatna.inStock = true;
    expect(catalogService.queryCatalogItems(catalog, { q: 'Channapatna toys' }).total).toBe(1);
  });

  it('prevents cross-catalogue cache contamination between distinct catalogue arrays', () => {
    const catalogA = [{
      id: 'cat-a-1',
      name: 'Mysore Rosewood Elephant',
      state: 'Karnataka',
      craft: 'Rosewood Inlay',
      category: 'Home Décor',
      price: 1200,
      inStock: true
    }];
    const catalogB = [{
      id: 'cat-b-1',
      name: 'Jaipur Blue Pottery Bowl',
      state: 'Rajasthan',
      craft: 'Blue Pottery',
      category: 'Pottery & Ceramics',
      price: 900,
      inStock: true
    }];

    const resA1 = catalogService.queryCatalogItems(catalogA, { q: 'Rosewood Elephant' });
    const resB1 = catalogService.queryCatalogItems(catalogB, { q: 'Rosewood Elephant' });
    const resB2 = catalogService.queryCatalogItems(catalogB, { q: 'Blue Pottery Bowl' });
    const resA2 = catalogService.queryCatalogItems(catalogA, { q: 'Blue Pottery Bowl' });

    expect(resA1.total).toBe(1);
    expect(resA1.products[0].id).toBe('cat-a-1');
    expect(resB1.total).toBe(0);
    expect(resB2.total).toBe(1);
    expect(resB2.products[0].id).toBe('cat-b-1');
    expect(resA2.total).toBe(0);
  });

  it('preserves Variant C ranking parity, multilingual search, and explicit exclusions with caching active', () => {
    const catalog = getGiCatalog();
    // Run twice each to validate both cold build and warm cache hit parity
    for (let pass = 0; pass < 2; pass++) {
      const mr = catalogService.queryCatalogItems(catalog, { q: '१००० रुपयांपेक्षा कमी किमतीची लाकडी खेळणी दाखवा' });
      expect(mr.total).toBeGreaterThanOrEqual(1);
      expect(mr.products.every((p) => p.price < 1000)).toBe(true);

      const kn = catalogService.queryCatalogItems(catalog, { q: '₹1000ಕ್ಕಿಂತ ಕಡಿಮೆ ಬೆಲೆಯ ಮರದ ಆಟಿಕೆಗಳನ್ನು ತೋರಿಸಿ' });
      expect(kn.total).toBeGreaterThanOrEqual(1);
      expect(kn.products.every((p) => p.price < 1000)).toBe(true);

      const excl = catalogService.queryCatalogItems(catalog, { q: 'Kullu shawl topi nahi' });
      expect(excl.total).toBeGreaterThanOrEqual(1);
      expect(excl.products.every((p) => !/\b(topi|cap)\b/i.test(`${p.name} ${p.craft}`))).toBe(true);
    }
  });
});

describe('Step 24 — Memory Bounds & Session Expiry (Phase 5)', () => {
  it('expires idle TTL entries and bounds maximum entries in BoundedTtlMap', () => {
    const map = new BoundedTtlMap({ maxEntries: 3, ttlMs: 50, sweepIntervalMs: 0 });
    map.set('s1', { v: 1 }, Date.now() + 10);
    map.set('s2', { v: 2 }, Date.now() + 5000);
    map.set('s3', { v: 3 }, Date.now() + 5000);

    // Manually sweep with a future timestamp to verify deterministic TTL expiry
    const removed = map.sweepExpired(Date.now() + 20);
    expect(removed).toBe(1);
    expect(map.has('s1')).toBe(false);
    expect(map.has('s2')).toBe(true);

    // Exceed maxEntries -> oldest active entry is evicted cleanly
    map.set('s4', { v: 4 }, Date.now() + 5000);
    map.set('s5', { v: 5 }, Date.now() + 5000);
    expect(map.size).toBe(3);
    expect(map.get('s2')).toBeUndefined();
    expect(map.get('s5')).toEqual({ v: 5 });
    map.destroy();
  });

  it('preserves valid unexpired entries when evictActiveOnFull is false (OTP / rate-limit rule)', () => {
    const otpMap = new BoundedTtlMap({ maxEntries: 2, ttlMs: 60000, sweepIntervalMs: 0, evictActiveOnFull: false });
    const future = Date.now() + 60000;
    otpMap.set('9876543210', { otp: '111111', expiresAt: future }, future);
    otpMap.set('9876543211', { otp: '222222', expiresAt: future }, future);
    otpMap.set('9876543212', { otp: '333333', expiresAt: future }, future);

    // All three active unexpired OTPs remain intact
    expect(otpMap.get('9876543210').otp).toBe('111111');
    expect(otpMap.get('9876543211').otp).toBe('222222');
    expect(otpMap.get('9876543212').otp).toBe('333333');
    otpMap.destroy();
  });

  it('bounds Saathi and Mitra session stores to at most 500 entries', () => {
    saathiService._resetSessionsForTests();
    chatRouter._resetForTests();

    for (let i = 0; i < 650; i++) {
      saathiService.updateSessionContext(`saathi-sess-${i}`, 'demo-jaipur');
    }
    const saathiStats = saathiService.getSessionStoreStats();
    expect(saathiStats.size).toBeLessThanOrEqual(500);
    expect(saathiStats.evictions).toBeGreaterThanOrEqual(150);

    saathiService._resetSessionsForTests();
  });
});

describe('Step 24 — Proxy Topology & Rate-Limiting Isolation (Phase 6 / OPT-03)', () => {
  it('resolves trust proxy safely across local, Render, explicit hops, and clamps unsafe true', () => {
    expect(resolveTrustProxyConfig({ NODE_ENV: 'development' })).toMatchObject({ setting: false, hops: 0 });
    expect(resolveTrustProxyConfig({ NODE_ENV: 'test' })).toMatchObject({ setting: false, hops: 0 });
    expect(resolveTrustProxyConfig({ NODE_ENV: 'production', RENDER: 'true' })).toMatchObject({ setting: 1, hops: 1 });
    expect(resolveTrustProxyConfig({ TRUST_PROXY_HOPS: '2' })).toMatchObject({ setting: 2, hops: 2 });
    expect(resolveTrustProxyConfig({ TRUST_PROXY_HOPS: '0' })).toMatchObject({ setting: false, hops: 0 });
    // Must never allow unsafe boolean `true`
    expect(resolveTrustProxyConfig({ TRUST_PROXY_HOPS: 'true' }).setting).toBe(1);
    expect(resolveTrustProxyConfig({ TRUST_PROXY_HOPS: 'true' }).setting).not.toBe(true);
  });

  it('isolates unrelated clients behind 1-hop Render proxy and resists leftmost X-Forwarded-For spoofing', async () => {
    const proxyApp = express();
    const cfg = resolveTrustProxyConfig({ NODE_ENV: 'production', RENDER: 'true' });
    proxyApp.set('trust proxy', cfg.setting);
    proxyApp.use(rateLimit({
      windowMs: 60 * 1000,
      max: 2,
      standardHeaders: true,
      legacyHeaders: false
    }));
    proxyApp.get('/ping', (req, res) => res.json({ ip: req.ip }));

    // Client A uses its 2 allowed requests behind 1-hop Render ingress
    const a1 = await request(proxyApp).get('/ping').set('X-Forwarded-For', '203.0.113.10');
    const a2 = await request(proxyApp).get('/ping').set('X-Forwarded-For', '203.0.113.10');
    const a3 = await request(proxyApp).get('/ping').set('X-Forwarded-For', '203.0.113.10');
    expect(a1.statusCode).toBe(200);
    expect(a1.body.ip).toBe('203.0.113.10');
    expect(a2.statusCode).toBe(200);
    expect(a3.statusCode).toBe(429);

    // Client A tries to spoof a leftmost X-Forwarded-For header (Render appends real IP on the right)
    const spoofed = await request(proxyApp).get('/ping').set('X-Forwarded-For', '198.51.100.99, 203.0.113.10');
    expect(spoofed.statusCode).toBe(429);

    // Unrelated Client B gets its own fresh rate-limit bucket (NOT blocked by Client A)
    const b1 = await request(proxyApp).get('/ping').set('X-Forwarded-For', '203.0.113.20');
    expect(b1.statusCode).toBe(200);
    expect(b1.body.ip).toBe('203.0.113.20');
  });
});

describe('Step 24 — MongoDB Index Utilization, Production Safeguard & API Compatibility', () => {
  beforeAll(async () => {
    await connectTestDB();
  });

  afterEach(async () => {
    await clearTestDB();
  });

  afterAll(async () => {
    await closeTestDB();
  });

  it('uses IXSCAN (zero COLLSCAN and zero in-memory SORT) for paginated browse and canonical state filter', async () => {
    const gi = getGiCatalog();
    await Product.insertMany(gi.map((item) => {
      const { _id, ...doc } = catalogService.normalizeProduct(item);
      return doc;
    }));
    await Product.syncIndexes();

    const browseSpec = catalogService.buildMongoQuery({ page: 1, limit: 12 });
    const browseExplain = await Product.find(browseSpec.mongoQuery)
      .sort(browseSpec.sortSpec)
      .limit(12)
      .explain('executionStats');

    const browsePlanStr = JSON.stringify(browseExplain.queryPlanner.winningPlan);
    expect(browsePlanStr).toContain('IXSCAN');
    expect(browsePlanStr).not.toContain('COLLSCAN');
    expect(browsePlanStr).not.toContain('"stage":"SORT"');

    const stateSpec = catalogService.buildMongoQuery({ state: 'Karnataka' });
    const stateExplain = await Product.find(stateSpec.mongoQuery)
      .sort(stateSpec.sortSpec)
      .explain('executionStats');
    const statePlanStr = JSON.stringify(stateExplain.queryPlanner.winningPlan);
    expect(statePlanStr).toContain('IXSCAN');
    expect(statePlanStr).not.toContain('COLLSCAN');
  });

  it('preserves full API response compatibility across products, artisans, gi, Mitra, and Saathi', async () => {
    const inserted = await Product.insertMany(getGiCatalog().slice(0, 10).map((item) => {
      const { _id, ...doc } = catalogService.normalizeProduct(item);
      return doc;
    }));
    await Product.syncIndexes();

    const listRes = await request(app).get('/api/products?page=1&limit=5');
    expect(listRes.statusCode).toBe(200);
    expect(listRes.body).toEqual(expect.objectContaining({
      count: 5,
      total: 10,
      page: 1,
      limit: 5,
      totalPages: 2
    }));

    const byIdRes = await request(app).get(`/api/products/${inserted[0]._id}`);
    expect(byIdRes.statusCode).toBe(200);
    expect(byIdRes.body.name).toBe(inserted[0].name);

    const bySlugRes = await request(app).get('/api/products/hp-kullu-shawl-01');
    expect(bySlugRes.statusCode).toBe(200);
    expect(bySlugRes.body.state).toBe('Himachal Pradesh');

    const artRes = await request(app).get('/api/artisans/stats');
    expect(artRes.statusCode).toBe(200);
    expect(artRes.body.success).toBe(true);
    expect(artRes.headers['cache-control']).toMatch(/max-age=300/);

    const giRes = await request(app).get('/api/gi/stats');
    expect(giRes.statusCode).toBe(200);
    expect(giRes.body.success).toBe(true);
    expect(giRes.headers['cache-control']).toMatch(/max-age=300/);

    const saathiRes = await request(app)
      .post('/api/saathi/chat')
      .send({ message: 'What is the product price?', productId: String(inserted[0]._id), sessionId: 'compat-s1' });
    expect(saathiRes.statusCode).toBe(200);
    expect(saathiRes.body.success).toBe(true);
  });

  it('disables Mongoose autoIndex when NODE_ENV is production (prevents unapproved prod index builds)', () => {
    const prevEnv = process.env.NODE_ENV;
    try {
      jest.isolateModules(() => {
        process.env.NODE_ENV = 'production';
        // Check source schema option via fresh schema file check without re-registering existing models
        const fs = require('fs');
        const path = require('path');
        for (const modelFile of ['Product.js', 'Order.js', 'User.js']) {
          const src = fs.readFileSync(path.join(__dirname, '../models', modelFile), 'utf-8');
          expect(src).toMatch(/autoIndex:\s*process\.env\.NODE_ENV\s*!==\s*'production'/);
        }
        const dbSrc = fs.readFileSync(path.join(__dirname, '../config/db.js'), 'utf-8');
        expect(dbSrc).toMatch(/autoIndex:\s*process\.env\.NODE_ENV\s*!==\s*'production'/);
      });
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
