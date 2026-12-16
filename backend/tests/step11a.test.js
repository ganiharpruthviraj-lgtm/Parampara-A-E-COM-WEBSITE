const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../app');
const catalogService = require('../services/catalogService');

const ROOT_DIR = path.resolve(__dirname, '../..');

describe('Step 11A — Release Blocker Remediation Regression Suite', () => {
  describe('DEF-P1-01: Deployment privacy & static file allowlist', () => {
    test('Express static serving blocks private planning docs, env files, and internal dirs with 404', async () => {
      const blockedPaths = [
        '/PARAMPARA_PLAN.md',
        '/PARAMPARA_Tracker.html',
        '/TECH_STACK_EXPLAINER.md',
        '/.planning/STATE.md',
        '/backend/.env',
        '/backend/routes/chat.js',
        '/backend/tests/step11a.test.js',
        '/package.json',
      ];
      for (const p of blockedPaths) {
        const res = await request(app).get(p);
        expect(res.status).toBe(404);
      }
    });

    test('Express static serving preserves required public shared JS modules with 200', async () => {
      const allowedPaths = [
        '/backend/services/catalogService.js',
        '/backend/services/shippingPolicy.js',
        '/js/regionsData.js',
        '/css/tailwind.css',
      ];
      for (const p of allowedPaths) {
        const res = await request(app).get(p);
        expect(res.status).toBe(200);
      }
    });

    test('.vercelignore and deploy.yml exclude private development files while keeping public JS', () => {
      const vercelIgnore = fs.readFileSync(path.join(ROOT_DIR, '.vercelignore'), 'utf8');
      expect(vercelIgnore).toContain('PARAMPARA_PLAN.md');
      expect(vercelIgnore).toContain('PARAMPARA_Tracker.html');
      expect(vercelIgnore).toContain('TECH_STACK_EXPLAINER.md');
      expect(vercelIgnore).toContain('.planning/');
      expect(vercelIgnore).toContain('backend/services/emailService.js');
      expect(vercelIgnore).not.toContain('backend/services/catalogService.js');
      expect(vercelIgnore).not.toContain('backend/services/shippingPolicy.js');

      const deployYml = fs.readFileSync(path.join(ROOT_DIR, '.github/workflows/deploy.yml'), 'utf8');
      expect(deployYml).toContain('PARAMPARA_PLAN.md');
      expect(deployYml).toContain('PARAMPARA_Tracker.html');
      expect(deployYml).toContain('_site');
    });
  });

  describe('DEF-P1-03: Local Tailwind CSS build replaces CDN', () => {
    test('compiled css/tailwind.css exists and is non-trivial', () => {
      const cssPath = path.join(ROOT_DIR, 'css/tailwind.css');
      expect(fs.existsSync(cssPath)).toBe(true);
      const stat = fs.statSync(cssPath);
      expect(stat.size).toBeGreaterThan(50 * 1024);
    });

    test('no public HTML file references cdn.tailwindcss.com and key pages link css/tailwind.css', () => {
      const htmlFiles = fs.readdirSync(ROOT_DIR)
        .filter((f) => f.endsWith('.html') && f !== 'PARAMPARA_Tracker.html');
      expect(htmlFiles.length).toBeGreaterThanOrEqual(20);

      for (const file of htmlFiles) {
        const html = fs.readFileSync(path.join(ROOT_DIR, file), 'utf8');
        expect(html).not.toMatch(/cdn\.tailwindcss\.com/i);
      }

      for (const corePage of ['index.html', 'search.html', 'masterpiece.html', 'cart.html', 'checkout.html', 'states.html', 'saathi.html']) {
        const html = fs.readFileSync(path.join(ROOT_DIR, corePage), 'utf8');
        expect(html).toContain('css/tailwind.css');
      }
    });
  });

  describe('DEF-P2-03: Hinglish currency & shopping intent vs RuPay payment network', () => {
    function extractChatCards(reply) {
      const matches = [...String(reply || '').matchAll(/\[action:product-card\|([^\]]+)\]/g)];
      return matches.map((m) => {
        const parts = m[1].split('|');
        return {
          id: parts[0],
          name: parts[1],
          price: Number(parts[2]),
          state: parts[3],
        };
      });
    }

    test('catalogService.parseBudgetQuery handles Hinglish upper-bound expressions', () => {
      const p1 = catalogService.parseBudgetQuery('Karnataka se 1000 rupaye ke andar wooden toys dikhao');
      expect(p1.maxPrice).toBe(1000);
      expect(p1.maxInclusive).toBe(false);
      expect(p1.cleanedQuery.toLowerCase()).toContain('karnataka');
      expect(p1.cleanedQuery.toLowerCase()).toContain('wooden');
      expect(p1.cleanedQuery.toLowerCase()).toContain('toys');

      const p2 = catalogService.parseBudgetQuery('1000 se kam ke gifts dikhao');
      expect(p2.maxPrice).toBe(1000);
      expect(p2.maxInclusive).toBe(false);

      const p3 = catalogService.parseBudgetQuery('950 rupaye tak crafts dikhao');
      expect(p3.maxPrice).toBe(950);
      expect(p3.maxInclusive).toBe(true);
    });

    test('Mitra returns ₹950 Channapatna dolls for T17 Hinglish query instead of RuPay payment info', async () => {
      const res = await request(app)
        .post('/api/chat')
        .send({
          sessionId: 'step11a-hinglish-t17',
          message: 'Karnataka se 1000 rupaye ke andar wooden toys dikhao',
        });
      expect(res.status).toBe(200);
      expect(res.body.reply).not.toMatch(/Payment Methods Accepted/i);
      expect(res.body.reply).toMatch(/Channapatna/i);
      expect(res.body.reply).toMatch(/950/);
      const cards = extractChatCards(res.body.reply);
      expect(cards.length).toBeGreaterThan(0);
      cards.forEach((p) => {
        expect(p.price).toBeLessThan(1000);
        expect(String(p.state).toLowerCase()).toBe('karnataka');
      });
    });

    test('Mitra handles additional Hinglish shopping queries accurately', async () => {
      const queries = [
        { msg: '3000 rupaye ke andar crafts dikhao', maxPrice: 3000 },
        { msg: 'Karnataka ke wooden toys dikhao', state: 'karnataka' },
        { msg: '1000 se kam ke gifts dikhao', maxPrice: 1000 },
        { msg: 'Show me crafts under ₹1000', maxPrice: 1000 },
        { msg: 'Karnataka gifts under ₹1000', maxPrice: 1000, state: 'karnataka' },
      ];
      for (let i = 0; i < queries.length; i++) {
        const q = queries[i];
        const res = await request(app)
          .post('/api/chat')
          .send({ sessionId: `step11a-q-${i}`, message: q.msg });
        expect(res.status).toBe(200);
        expect(res.body.reply).not.toMatch(/Payment Methods Accepted/i);
        const cards = extractChatCards(res.body.reply);
        expect(cards.length).toBeGreaterThan(0);
        if (q.maxPrice) {
          cards.forEach((p) => expect(p.price).toBeLessThan(q.maxPrice));
        }
        if (q.state) {
          cards.forEach((p) => expect(String(p.state).toLowerCase()).toBe(q.state));
        }
      }
    });

    test('Mitra preserves genuine RuPay payment method questions', async () => {
      for (const msg of ['Do you accept RuPay cards?', 'Is RuPay available for payment?']) {
        const res = await request(app)
          .post('/api/chat')
          .send({ sessionId: 'step11a-rupay-payment', message: msg });
        expect(res.status).toBe(200);
        expect(res.body.reply).toMatch(/Payment Methods Accepted/i);
        expect(res.body.reply).toMatch(/RuPay/i);
      }
    });
  });

  describe('DEF-P2-02: Public claims & region count consistency', () => {
    test('customer-facing pages do not show stale 28-state or 100%-authentic marketing claims', () => {
      const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
      expect(indexHtml).not.toMatch(/28 States, 28 Masterpieces/i);
      expect(indexHtml).not.toMatch(/28 States of Pride/i);
      expect(indexHtml).not.toMatch(/View All 28 States/i);
      expect(indexHtml).not.toMatch(/Explore All 28 States/i);
      expect(indexHtml).not.toMatch(/28 REGIONS/i);
      expect(indexHtml).not.toMatch(/100% AUTHENTIC/i);

      const artisansHtml = fs.readFileSync(path.join(ROOT_DIR, 'artisans.html'), 'utf8');
      expect(artisansHtml).not.toMatch(/28 Indian States &amp; UTs/i);
      expect(artisansHtml).not.toMatch(/Explore 28-State Directory/i);
      expect(artisansHtml).not.toMatch(/Verified Artisans Across All 28 Indian States/i);

      const potteryHtml = fs.readFileSync(path.join(ROOT_DIR, 'product-jaipur-pottery.html'), 'utf8');
      expect(potteryHtml).not.toMatch(/100% Authentic GI/i);

      const checkoutHtml = fs.readFileSync(path.join(ROOT_DIR, 'checkout.html'), 'utf8');
      expect(checkoutHtml).not.toMatch(/100% authenticity covenant/i);
    });
  });

  describe('Phase 4: Authoritative order product & price validation', () => {
    const baseAddr = {
      fullName: 'Asha Rao',
      address: '42 MG Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
      phone: '9876543210',
    };

    test('rejects unknown product IDs with 400 instead of trusting client-supplied price', async () => {
      const res = await request(app)
        .post('/api/orders')
        .send({
          orderItems: [{ name: 'Fake Product', qty: 1, price: 1, product: 'unknown-fake-id-999' }],
          shippingAddress: baseAddr,
        });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Unknown or unverified product identifier/i);
    });

    test('overrides tampered client-supplied price on a valid catalog product ID', async () => {
      const res = await request(app)
        .post('/api/orders')
        .send({
          orderItems: [{ name: 'Tampered Vase', qty: 1, price: 1, product: 'rj-blue-pottery-01' }],
          shippingAddress: baseAddr,
        });
      expect(res.status).toBe(201);
      expect(res.body.data.orderItems[0].price).toBe(3400);
      expect(res.body.data.totalPrice).toBe(3400);
    });

    test('rejects invalid quantities (0, fractional, >100) with 400', async () => {
      for (const badQty of [0, 1.5, 101]) {
        const res = await request(app)
          .post('/api/orders')
          .send({
            orderItems: [{ qty: badQty, product: 'rj-blue-pottery-01' }],
            shippingAddress: baseAddr,
          });
        expect(res.status).toBe(400);
      }
    });

    test('rejects unavailable / out-of-stock DB products with 400', async () => {
      const mongoose = require('mongoose');
      const Product = require('../models/Product');
      const origReady = mongoose.connection.readyState;
      Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
      const spy = jest.spyOn(Product, 'findById').mockReturnValue({
        select: () => ({
          lean: async () => ({
            _id: '507f1f77bcf86cd799439011',
            name: 'Out of Stock Test Craft',
            price: 2500,
            inStock: false,
          }),
        }),
      });
      try {
        const res = await request(app)
          .post('/api/orders')
          .send({
            orderItems: [{ qty: 1, product: '507f1f77bcf86cd799439011' }],
            shippingAddress: baseAddr,
          });
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/unavailable|insufficient stock/i);
      } finally {
        spy.mockRestore();
        Object.defineProperty(mongoose.connection, 'readyState', { value: origReady, configurable: true });
      }
    });
  });
});
