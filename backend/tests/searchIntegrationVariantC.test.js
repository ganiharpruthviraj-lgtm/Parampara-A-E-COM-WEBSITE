const request = require('supertest');
const mongoose = require('mongoose');
const path = require('path');

process.env.NODE_ENV = 'test';
process.env.ALLOW_MEMORY_STORE = 'true';

const app = require('../app');
const catalogService = require('../services/catalogService');
const giCatalog = require('../data/gi-database.json');

describe('Step 16 — Variant C Integration & Search Defect Regressions', () => {
  beforeAll(() => {
    // Ensure isolated local JSON fallback mode (no live Atlas dependency)
    Object.defineProperty(mongoose.connection, 'readyState', {
      value: 0,
      writable: true,
      configurable: true
    });
  });

  describe('Conversational context & optional preference handling (Q03, Q08, Q09, Q10, Q11, Q19)', () => {
    test('Q03: "Show me vases, preferably with silver details" returns Bidriware vase', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: 'Show me vases, preferably with silver details'
      });
      expect(res.products.length).toBeGreaterThan(0);
      expect(res.products[0].id).toBe('ka-bidriware-01');
    });

    test('Q08: "Jaipur ka kuch dikhao, pottery ho toh behtar" returns Jaipur Blue Pottery', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: 'Jaipur ka kuch dikhao, pottery ho toh behtar'
      });
      expect(res.products.length).toBeGreaterThan(0);
      expect(res.products[0].id).toBe('rj-blue-pottery-01');
    });

    test('Q09: "Karnataka crafts under Rs 3,000, preferably something to wear" returns Karnataka crafts < 3000', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: 'Karnataka crafts under Rs 3,000, preferably something to wear'
      });
      expect(res.products.length).toBeGreaterThan(0);
      for (const p of res.products) {
        expect(p.state).toBe('Karnataka');
        expect(p.price).toBeLessThan(3000);
      }
    });

    test('Q10: "Karnataka se 3000 rupaye ke andar kuch chahiye, khilona ho toh achha" ranks Channapatna toy #1', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: 'Karnataka se 3000 rupaye ke andar kuch chahiye, khilona ho toh achha'
      });
      expect(res.products.length).toBeGreaterThan(0);
      expect(res.products[0].id).toBe('ka-channapatna-02');
      for (const p of res.products) {
        expect(p.state).toBe('Karnataka');
        expect(p.price).toBeLessThanOrEqual(3000);
      }
    });

    test('Q11: "Show me wooden crafts, ideally something to hang on a wall" ranks wall-hanging wood craft #1', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: 'Show me wooden crafts, ideally something to hang on a wall'
      });
      expect(res.products.length).toBeGreaterThan(0);
      expect(['jk-walnut-wood-02', 'cg-bastar-wood-03', 'ka-rosewood-04']).toContain(res.products[0].id);
    });

    test('Q19: "Where can I find a lacquered wooden fruit set from Sawantwadi" returns Sawantwadi fruit set', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: 'Where can I find a lacquered wooden fruit set from Sawantwadi'
      });
      expect(res.products.length).toBeGreaterThan(0);
      expect(res.products[0].id).toBe('mh-sawantwadi-craft-04');
    });
  });

  describe('Origin enforcement, exclusions, and Hinglish synonyms (Q07, Q12, Q18)', () => {
    test('Q07: "Crafts from Jaipur, preferably jewellery" enforces Jaipur/Rajasthan origin and ranks Meenakari #1', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: 'Crafts from Jaipur, preferably jewellery'
      });
      expect(res.products.length).toBeGreaterThan(0);
      expect(res.products[0].id).toBe('rj-meenakari-02');
      for (const p of res.products) {
        expect(p.state).toBe('Rajasthan');
      }
    });

    test('Q12: "Mitti ki cheezein dikhao, haathi wala design pasand hai" ranks Kondagaon terracotta elephant #1', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: 'Mitti ki cheezein dikhao, haathi wala design pasand hai'
      });
      expect(res.products.length).toBeGreaterThan(0);
      expect(res.products[0].id).toBe('cg-terracotta-05');
    });

    test('Q18: "Kullu ki shawl chahiye, topi nahi" excludes Kullu Topi and returns Kullu Shawl', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: 'Kullu ki shawl chahiye, topi nahi'
      });
      expect(res.products.length).toBeGreaterThan(0);
      expect(res.products[0].id).toBe('hp-kullu-shawl-01');
      expect(res.products.some((p) => p.id === 'hp-himachali-topi-06')).toBe(false);
    });
  });

  describe('Strict boundaries, impossible ranges, and cross-surface parity (Shop API & Mitra)', () => {
    test('Q28: "Kondagaon ka terracotta elephant 2900 rupaye se zyada ka" returns 0 (strict > 2900)', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: 'Kondagaon ka terracotta elephant 2900 rupaye se zyada ka'
      });
      expect(res.products).toHaveLength(0);
    });

    test('Q30: "Rajasthan mein bani Channapatna stacking dolls chahiye" returns 0 (state mismatch)', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: 'Rajasthan mein bani Channapatna stacking dolls chahiye'
      });
      expect(res.products).toHaveLength(0);
    });

    test('Q31: "A Kullu shawl under Rs 100 and over Rs 500" returns 0 (impossible range)', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: 'A Kullu shawl under Rs 100 and over Rs 500'
      });
      expect(res.products).toHaveLength(0);
    });

    test('Shop /api/products and Mitra /api/chat return consistent top product for "Kullu ki shawl chahiye, topi nahi"', async () => {
      const shopRes = await request(app)
        .get('/api/products')
        .query({ q: 'Kullu ki shawl chahiye, topi nahi' });
      expect(shopRes.status).toBe(200);
      expect(shopRes.body.products.length).toBeGreaterThan(0);
      expect(shopRes.body.products[0].id).toBe('hp-kullu-shawl-01');
      expect(shopRes.body.products.some((p) => p.id === 'hp-himachali-topi-06')).toBe(false);

      const chatRes = await request(app)
        .post('/api/chat')
        .send({ message: 'Kullu ki shawl chahiye, topi nahi', sessionId: 'step16-parity-1' });
      expect(chatRes.status).toBe(200);
      expect(typeof chatRes.body.reply).toBe('string');
      expect(chatRes.body.reply).toContain('hp-kullu-shawl-01');
      expect(chatRes.body.reply).not.toContain('hp-himachali-topi-06');
    });
  });
});
