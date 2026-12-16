/**
 * ============================================================================
 * FILE: backend/tests/searchRelevance.test.js
 * MODULE: Search Relevance, Ranking, Related Separation & Typo Suite (Step 04)
 * PROJECT: Parampara — Sovereign Indian Heritage & GI Craft Marketplace
 * ============================================================================
 */

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const Product = require('../models/Product');
const { connectTestDB, closeTestDB, clearTestDB } = require('./setup');
const {
  normalizeProduct,
  queryCatalogItems
} = require('../services/catalogService');

const GI_DATA = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../data/gi-database.json'), 'utf-8')
);

describe('Step 04 — Relevance Ranking, Direct vs Related Separation & Typo Tolerance', () => {
  beforeAll(async () => {
    await connectTestDB();
  });

  afterEach(async () => {
    await clearTestDB();
  });

  afterAll(async () => {
    await closeTestDB();
  });

  beforeEach(async () => {
    await Product.insertMany(GI_DATA.map(item => {
      const { _id, ...doc } = normalizeProduct(item);
      return doc;
    }));
    await Product.syncIndexes();
  });

  it('T06: "Jaipur Blue Pottery" ranks the Jaipur vase first and excludes choker/unrelated terracotta from direct results', async () => {
    const res = await request(app).get('/api/products?q=' + encodeURIComponent('Jaipur Blue Pottery'));
    expect(res.statusCode).toBe(200);
    expect(res.body.count).toBeGreaterThanOrEqual(1);
    expect(res.body.products[0].name).toBe('Azure Floral Blue Pottery Vase of Jaipur');
    expect(res.body.products[0].state).toBe('Rajasthan');

    // Choker and unrelated terracotta must NOT appear in direct products
    const directNames = res.body.products.map(p => p.name);
    expect(directNames.some(n => /choker/i.test(n))).toBe(false);
    expect(directNames.some(n => /Bicholim|Kondagaon/i.test(n))).toBe(false);

    // Related recommendations are separate, non-duplicate, and excluded from primary count
    expect(Array.isArray(res.body.relatedProducts)).toBe(true);
    expect(res.body.relatedProducts.length).toBeGreaterThan(0);
    const directIds = new Set(res.body.products.map(p => String(p._id || p.id)));
    for (const rel of res.body.relatedProducts) {
      expect(directIds.has(String(rel._id || rel.id))).toBe(false);
    }
    expect(res.body.count).toBe(res.body.products.length);
  });

  it('T16: "Bidriware vase" ranks Bidriware Silver Inlay Surahi Vase first without mixing Jaipur pottery into direct results', async () => {
    const res = await request(app).get('/api/products?q=' + encodeURIComponent('Bidriware vase'));
    expect(res.statusCode).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.products[0].name).toBe('Bidriware Silver Inlay Surahi Vase');
    expect(res.body.products[0].price).toBe(4200);

    // Other vases may appear in You May Also Like, not direct results
    if (res.body.relatedProducts.length > 0) {
      expect(res.body.relatedProducts.some(p => /Blue Pottery Vase/i.test(p.name))).toBe(true);
    }
  });

  it('T05 & T15: "Channapatna dolls" and typo "Channapatna dols" surface stacking dolls #1 and offer spelling suggestion', async () => {
    const exactRes = await request(app).get('/api/products?q=' + encodeURIComponent('Channapatna dolls'));
    expect(exactRes.statusCode).toBe(200);
    expect(exactRes.body.count).toBe(1);
    expect(exactRes.body.products[0].name).toBe('Channapatna Wooden Stacking Dolls & Figures');

    const typoRes = await request(app).get('/api/products?q=' + encodeURIComponent('Channapatna dols'));
    expect(typoRes.statusCode).toBe(200);
    expect(typoRes.body.products.length).toBeGreaterThanOrEqual(1);
    expect(typoRes.body.products[0].name).toBe('Channapatna Wooden Stacking Dolls & Figures');
    expect(typoRes.body.originalQuery).toBe('Channapatna dols');
    expect(typoRes.body.didYouMean).toMatch(/channapatna dolls/i);
  });

  it('handles additional typo queries ("Jaipor blue pottery", "Bidriwre vase", "Karnatka handicrafts") without aggressive false corrections', async () => {
    const jRes = await request(app).get('/api/products?q=' + encodeURIComponent('Jaipor blue pottery'));
    expect(jRes.statusCode).toBe(200);
    expect(jRes.body.products.length).toBeGreaterThanOrEqual(1);
    expect(jRes.body.products[0].name).toBe('Azure Floral Blue Pottery Vase of Jaipur');
    expect(jRes.body.didYouMean).toMatch(/jaipur blue pottery/i);

    const bRes = await request(app).get('/api/products?q=' + encodeURIComponent('Bidriwre vase'));
    expect(bRes.statusCode).toBe(200);
    expect(bRes.body.products.length).toBeGreaterThanOrEqual(1);
    expect(bRes.body.products[0].name).toBe('Bidriware Silver Inlay Surahi Vase');
    expect(bRes.body.didYouMean).toMatch(/bidriware vase/i);

    const kRes = await request(app).get('/api/products?q=' + encodeURIComponent('Karnatka handicrafts'));
    expect(kRes.statusCode).toBe(200);
    expect(kRes.body.didYouMean).toMatch(/karnataka/i);
    expect(kRes.body.products.length + kRes.body.relatedProducts.length).toBeGreaterThan(0);
    expect(kRes.body.products.every(p => p.state === 'Karnataka')).toBe(true);
  });

  it('T14 & Step 02 preservation: hard price constraints are never relaxed in direct or related results', async () => {
    const bpUnder2k = await request(app).get('/api/products?q=' + encodeURIComponent('Blue pottery under ₹2000'));
    expect(bpUnder2k.statusCode).toBe(200);
    expect(bpUnder2k.body.count).toBe(0);
    expect(bpUnder2k.body.products).toHaveLength(0);
    expect(bpUnder2k.body.relatedProducts.every(p => p.price < 2000)).toBe(true);
    expect(bpUnder2k.body.relatedProducts.some(p => /Azure Floral Blue Pottery Vase/i.test(p.name))).toBe(false);

    const channapatnaUnder1k = await request(app).get('/api/products?q=' + encodeURIComponent('Channapatna toys under ₹1000'));
    expect(channapatnaUnder1k.statusCode).toBe(200);
    expect(channapatnaUnder1k.body.count).toBe(1);
    expect(channapatnaUnder1k.body.products[0].price).toBe(950);
    expect(channapatnaUnder1k.body.relatedProducts.every(p => p.price < 1000)).toBe(true);
  });

  it('returns honest empty results and no irrelevant spelling suggestions for unknown queries', async () => {
    const res = await request(app).get('/api/products?q=' + encodeURIComponent('xyzzy quantum spaceship'));
    expect(res.statusCode).toBe(200);
    expect(res.body.count).toBe(0);
    expect(res.body.products).toHaveLength(0);
    expect(res.body.relatedProducts).toHaveLength(0);
    expect(res.body.didYouMean).toBeNull();
  });

  it('ranks relevant items before pagination and preserves user-selected price sorting', async () => {
    const p1 = await request(app).get('/api/products?q=silk&page=1&limit=3');
    const p2 = await request(app).get('/api/products?q=silk&page=2&limit=3');
    expect(p1.statusCode).toBe(200);
    expect(p2.statusCode).toBe(200);
    expect(p1.body.total).toBeGreaterThan(3);
    expect(p1.body.products).toHaveLength(3);
    expect(p2.body.products.length).toBeGreaterThan(0);

    const p1Ids = new Set(p1.body.products.map(p => String(p._id)));
    for (const item of p2.body.products) {
      expect(p1Ids.has(String(item._id))).toBe(false);
    }

    const sortedAsc = await request(app).get('/api/products?q=silk&sort=price-asc');
    expect(sortedAsc.statusCode).toBe(200);
    const prices = sortedAsc.body.products.map(p => p.price);
    for (let i = 1; i < prices.length; i++) {
      expect(prices[i]).toBeGreaterThanOrEqual(prices[i - 1]);
    }
  });

  it('maintains identical ranking and direct/related split between MongoDB and offline JSON fallback', async () => {
    const dbRes = await request(app).get('/api/products?q=' + encodeURIComponent('Jaipur Blue Pottery'));
    const offlineRes = queryCatalogItems(GI_DATA, { q: 'Jaipur Blue Pottery' });

    expect(offlineRes.products.map(p => p.name)).toEqual(dbRes.body.products.map(p => p.name));
    expect(offlineRes.relatedProducts.map(p => p.name)).toEqual(dbRes.body.relatedProducts.map(p => p.name));

    const prevDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true, writable: true });
    try {
      const apiOfflineRes = await request(app).get('/api/products?q=' + encodeURIComponent('Channapatna dols'));
      expect(apiOfflineRes.statusCode).toBe(200);
      expect(apiOfflineRes.body.products[0].name).toBe('Channapatna Wooden Stacking Dolls & Figures');
      expect(apiOfflineRes.body.didYouMean).toMatch(/channapatna dolls/i);
    } finally {
      if (prevDescriptor) {
        Object.defineProperty(mongoose.connection, 'readyState', prevDescriptor);
      } else {
        delete mongoose.connection.readyState;
      }
    }
  });

  it('guards search.html against stale out-of-order responses and AbortError offline fallback leakage', () => {
    const html = fs.readFileSync(path.join(__dirname, '../../search.html'), 'utf-8');
    expect(html).toMatch(/latestRequestSeq|requestId/);
    expect(html).toMatch(/activeAbortController\.abort\(\)/);
    expect(html).toMatch(/AbortError/);
    expect(html).toMatch(/You May Also Like/);
    expect(html).toMatch(/Did you mean/i);
  });
});
