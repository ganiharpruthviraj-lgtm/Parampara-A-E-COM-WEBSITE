const request = require('supertest');
const app = require('../app');
const Product = require('../models/Product');
const { connectTestDB, closeTestDB, clearTestDB } = require('./setup');
const catalogService = require('../services/catalogService');
const giCatalog = require('../data/gi-database.json');

describe('Step 17 — Marathi, Kannada & Mixed-Language Search Integration', () => {
  describe('Unit & Fallback Catalogue Checks', () => {
    test('Normalizes Devanagari and Kannada numerals in budget parsing', () => {
      const mr = catalogService.parseBudgetQuery('१००० रुपयांपेक्षा कमी किमतीची लाकडी खेळणी दाखवा');
      expect(mr.maxPrice).toBe(1000);
      expect(mr.maxInclusive).toBe(false);

      const kn = catalogService.parseBudgetQuery('₹೧೦೦೦ಕ್ಕಿಂತ ಕಡಿಮೆ ಬೆಲೆಯ ಮರದ ಆಟಿಕೆಗಳನ್ನು ತೋರಿಸಿ');
      expect(kn.maxPrice).toBe(1000);
      expect(kn.maxInclusive).toBe(false);
    });

    test('Marathi Devanagari: "१००० रुपयांपेक्षा कमी किमतीची लाकडी खेळणी दाखवा" returns Channapatna toy (no origin restriction)', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: '१००० रुपयांपेक्षा कमी किमतीची लाकडी खेळणी दाखवा'
      });
      expect(res.products.length).toBeGreaterThan(0);
      expect(res.products[0].id).toBe('ka-channapatna-02');
      expect(res.products[0].state).toBe('Karnataka');
      expect(res.products[0].price).toBeLessThan(1000);
    });

    test('Marathi Devanagari: "जयपूरची निळी मातीची फुलदाणी दाखवा" returns Jaipur Blue Pottery vase', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: 'जयपूरची निळी मातीची फुलदाणी दाखवा'
      });
      expect(res.products.length).toBeGreaterThan(0);
      expect(res.products[0].id).toBe('rj-blue-pottery-01');
      expect(res.products[0].state).toBe('Rajasthan');
    });

    test('Romanised Marathi: "1000 rupayanpeksha kami kimtichi lakdi khelani dakhva" returns Channapatna toy', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: '1000 rupayanpeksha kami kimtichi lakdi khelani dakhva'
      });
      expect(res.products.length).toBeGreaterThan(0);
      expect(res.products[0].id).toBe('ka-channapatna-02');
    });

    test('Native Kannada: "₹1000ಕ್ಕಿಂತ ಕಡಿಮೆ ಬೆಲೆಯ ಮರದ ಆಟಿಕೆಗಳನ್ನು ತೋರಿಸಿ" returns Channapatna toy', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: '₹1000ಕ್ಕಿಂತ ಕಡಿಮೆ ಬೆಲೆಯ ಮರದ ಆಟಿಕೆಗಳನ್ನು ತೋರಿಸಿ'
      });
      expect(res.products.length).toBeGreaterThan(0);
      expect(res.products[0].id).toBe('ka-channapatna-02');
    });

    test('Romanised Kannada: "1000 rupayiginta kadime beleyalli marada aatikegalu torisi" returns Channapatna toy', () => {
      const res = catalogService.queryCatalogItems(giCatalog, {
        q: '1000 rupayiginta kadime beleyalli marada aatikegalu torisi'
      });
      expect(res.products.length).toBeGreaterThan(0);
      expect(res.products[0].id).toBe('ka-channapatna-02');
    });

    test('Mixed-language query and explicit Marathi/Kannada exclusions work accurately', () => {
      const mixed = catalogService.queryCatalogItems(giCatalog, {
        q: 'Jaipur ki निळी pottery under 4000'
      });
      expect(mixed.products.length).toBeGreaterThan(0);
      expect(mixed.products[0].id).toBe('rj-blue-pottery-01');

      const mrExcl = catalogService.queryCatalogItems(giCatalog, {
        q: 'कुल्लू शाल पाहिजे, टोपी नको'
      });
      expect(mrExcl.products.length).toBeGreaterThan(0);
      expect(mrExcl.products[0].id).toBe('hp-kullu-shawl-01');
      expect(mrExcl.products.some((p) => p.id === 'hp-himachali-topi-06')).toBe(false);

      const knExcl = catalogService.queryCatalogItems(giCatalog, {
        q: 'Kullu shawl beku, topi beda'
      });
      expect(knExcl.products.length).toBeGreaterThan(0);
      expect(knExcl.products[0].id).toBe('hp-kullu-shawl-01');
      expect(knExcl.products.some((p) => p.id === 'hp-himachali-topi-06')).toBe(false);
    });
  });

  describe('Isolated MongoDB-Backed Shop (/api/products) & Mitra (/api/chat) Checks', () => {
    beforeAll(async () => {
      await connectTestDB();
    });

    beforeEach(async () => {
      await clearTestDB();
      const docs = giCatalog.map((item) => {
        const { _id, ...rest } = catalogService.normalizeProduct(item);
        return rest;
      });
      await Product.insertMany(docs);
      await Product.syncIndexes();
    });

    afterAll(async () => {
      await clearTestDB();
      await closeTestDB();
    });

    test('MongoDB-backed /api/products handles Marathi & Kannada queries with parity', async () => {
      const mrRes = await request(app)
        .get('/api/products')
        .query({ q: '१००० रुपयांपेक्षा कमी किमतीची लाकडी खेळणी दाखवा' });
      expect(mrRes.status).toBe(200);
      expect(mrRes.body.products.length).toBeGreaterThan(0);
      expect(mrRes.body.products[0].name).toMatch(/Channapatna Wooden Stacking Dolls/i);

      const knRes = await request(app)
        .get('/api/products')
        .query({ q: '₹1000ಕ್ಕಿಂತ ಕಡಿಮೆ ಬೆಲೆಯ ಮರದ ಆಟಿಕೆಗಳನ್ನು ತೋರಿಸಿ' });
      expect(knRes.status).toBe(200);
      expect(knRes.body.products.length).toBeGreaterThan(0);
      expect(knRes.body.products[0].name).toMatch(/Channapatna Wooden Stacking Dolls/i);

      const vaseRes = await request(app)
        .get('/api/products')
        .query({ q: 'जयपूरची निळी मातीची फुलदाणी दाखवा' });
      expect(vaseRes.status).toBe(200);
      expect(vaseRes.body.products.length).toBeGreaterThan(0);
      expect(vaseRes.body.products[0].name).toMatch(/Blue Pottery Vase of Jaipur/i);
    });

    test('MongoDB-backed Mitra /api/chat replies in customer language with grounded product cards', async () => {
      const mrChat = await request(app)
        .post('/api/chat')
        .send({ message: '१००० रुपयांपेक्षा कमी किमतीची लाकडी खेळणी दाखवा', sessionId: 'db-mr-1' });
      expect(mrChat.status).toBe(200);
      expect(mrChat.body.source).toBe('database');
      expect(mrChat.body.language).toBe('marathi');
      expect(mrChat.body.reply).toContain('Channapatna Wooden Stacking Dolls');
      expect(mrChat.body.reply).toMatch(/हस्तकला/);

      const knChat = await request(app)
        .post('/api/chat')
        .send({ message: '₹1000ಕ್ಕಿಂತ ಕಡಿಮೆ ಬೆಲೆಯ ಮರದ ಆಟಿಕೆಗಳನ್ನು ತೋರಿಸಿ', sessionId: 'db-kn-1' });
      expect(knChat.status).toBe(200);
      expect(knChat.body.source).toBe('database');
      expect(knChat.body.language).toBe('kannada');
      expect(knChat.body.reply).toContain('Channapatna Wooden Stacking Dolls');
      expect(knChat.body.reply).toMatch(/ಕರಕುಶಲ/);
    });
  });
});
