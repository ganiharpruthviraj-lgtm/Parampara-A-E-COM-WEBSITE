/**
 * ============================================================================
 * FILE: backend/tests/chat.test.js
 * MODULE: Parampara Mitra Shopping Concierge Regression Suite (Step 03)
 * PROJECT: Parampara — Sovereign Indian Heritage & GI Craft Marketplace
 * ============================================================================
 */

const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const Product = require('../models/Product');
const chatRouter = require('../routes/chat');
const { connectTestDB, closeTestDB, clearTestDB } = require('./setup');
const { normalizeProduct } = require('../services/catalogService');

const FIXTURE_ITEMS = [
  {
    id: 'ka-channapatna-02',
    title: 'Channapatna Wooden Stacking Dolls & Figures',
    state: 'Karnataka',
    category: 'Wooden Craft & Toys',
    giTag: 'Channapatna Toys & Dolls',
    artisan: 'C. Bharat & Channapatna Traditional Craftsmen Association',
    price: 950,
    inStock: true,
    image: 'https://example.com/channapatna.webp',
    description: 'Lathe-turned softwood dolls handcrafted in Channapatna.'
  },
  {
    id: 'ka-kasuti-04',
    title: 'Dharwad Hand-Embroidered Kasuti Cotton Stole',
    state: 'Karnataka',
    category: 'Textiles & Weaves',
    craft: 'Kasuti Embroidery',
    artisan: 'Dharwad Women Weavers Guild',
    price: 2600,
    inStock: true,
    imageUrl: 'https://example.com/kasuti.webp',
    description: 'Hand-embroidered cotton stole from Karnataka.'
  },
  {
    id: 'ka-kinhal-03',
    title: 'Hand-Sculpted Kinhal Painted Chowki Deities',
    state: 'Karnataka',
    category: 'Folk Art & Collectibles',
    giTag: 'Kinhal Craft',
    artisan: 'Kinhal Chitrakara Guild',
    price: 2800,
    inStock: true,
    imageUrl: 'https://example.com/kinhal.webp',
    description: 'Hand-sculpted painted figures from Karnataka.'
  },
  {
    id: 'ka-bidriware-01',
    title: 'Bidriware Silver Inlay Surahi Vase',
    state: 'Karnataka',
    category: 'Metal Art & Decor',
    craft: 'Bidriware',
    artisan: 'Shah Rasheed Ahmed Quadri',
    price: 4200,
    inStock: true,
    imageUrl: 'https://example.com/bidri.webp',
    description: 'Blackened alloy vase with pure silver inlay.'
  },
  {
    id: 'hp-himachali-topi-06',
    title: 'Himachali Traditional Velvet Embroidered Kullu Topi (Cap)',
    state: 'Himachal Pradesh',
    category: 'Traditional Headwear & Collectibles',
    craft: 'Kullu Cap',
    artisan: 'Kullu Weavers Cooperative',
    price: 850,
    inStock: true,
    imageUrl: 'https://example.com/kullu-cap.webp',
    description: 'Handwoven wool cap from Himachal Pradesh.'
  },
  {
    id: 'ap-kondapalli-toys-01',
    title: 'Kondapalli Hand-Carved Softwood Village Musician Set',
    state: 'Andhra Pradesh',
    category: 'Wooden Craft & Toys',
    craft: 'Kondapalli Toys',
    artisan: 'Kondapalli Artisans Guild',
    price: 1850,
    inStock: true,
    imageUrl: 'https://example.com/kondapalli.webp',
    description: 'Traditional softwood toys from Kondapalli.'
  },
  {
    id: 'rj-blue-pottery-01',
    title: 'Azure Floral Blue Pottery Vase of Jaipur',
    state: 'Rajasthan',
    category: 'Pottery & Ceramics',
    craft: 'Quartz Pottery',
    artisan: 'Kripal Kumbh / Gopal Saini',
    price: 3400,
    inStock: true,
    imageUrl: 'https://example.com/jaipur-vase.webp',
    description: 'Non-clay blue pottery vase crafted in Jaipur.'
  },
  {
    id: 'ka-oos-99',
    title: 'Unavailable Channapatna Wooden Puzzle',
    state: 'Karnataka',
    category: 'Wooden Craft & Toys',
    craft: 'Channapatna Toys',
    artisan: 'Channapatna Guild',
    price: 600,
    inStock: false,
    imageUrl: 'https://example.com/oos.webp',
    description: 'Out of stock toy.'
  }
];

function extractProductCards(reply) {
  const cards = [];
  const regex = /\[action:product-card\|([^|]+)\|([^|]+)\|([^|]+)\|([^|]+)\|([^|]+)\|([^|]+)\|([^|]+)\|([^|]+)\|([^\]]+)\]/g;
  let match;
  while ((match = regex.exec(reply || '')) !== null) {
    cards.push({
      id: match[1],
      name: match[2],
      price: Number(match[3]),
      state: match[4],
      craft: match[5],
      artisan: match[6],
      gi: match[7],
      img: match[8],
      url: match[9]
    });
  }
  return cards;
}

describe('Step 03 — Parampara Mitra (/api/chat) Catalogue Integration', () => {
  beforeAll(async () => {
    await connectTestDB();
  });

  afterEach(async () => {
    await clearTestDB();
    if (typeof chatRouter._resetForTests === 'function') {
      chatRouter._resetForTests();
    }
  });

  afterAll(async () => {
    await closeTestDB();
  });

  beforeEach(async () => {
    await Product.insertMany(FIXTURE_ITEMS.map(item => {
      const { _id, ...doc } = normalizeProduct(item);
      return doc;
    }));
    await Product.syncIndexes();
  });

  it('T01: "Show me crafts under ₹3,000." returns matching available items below ₹3,000', async () => {
    const res = await request(app).post('/api/chat').send({
      message: 'Show me crafts under ₹3,000.'
    });
    expect(res.statusCode).toBe(200);
    const cards = extractProductCards(res.body.reply);
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.every(c => c.price < 3000)).toBe(true);
    expect(cards.some(c => c.name.includes('Kullu Topi') && c.price === 850)).toBe(true);
    expect(cards.some(c => c.name.includes('Channapatna') && c.price === 950)).toBe(true);
  });

  it('T03: "Karnataka crafts under ₹3,000." returns Karnataka items under ₹3,000', async () => {
    const res = await request(app).post('/api/chat').send({
      message: 'Karnataka crafts under ₹3,000.',
      history: [{ role: 'user', content: 'Show me crafts under ₹3,000.' }]
    });
    expect(res.statusCode).toBe(200);
    const cards = extractProductCards(res.body.reply);
    expect(cards).toHaveLength(3);
    expect(cards.every(c => c.state === 'Karnataka' && c.price < 3000)).toBe(true);
    expect(cards.map(c => c.price).sort((a, b) => a - b)).toEqual([950, 2600, 2800]);
  });

  it('T11: "Karnataka gifts under ₹1,000." includes the ₹950 Channapatna dolls', async () => {
    const res = await request(app).post('/api/chat').send({
      message: 'Karnataka gifts under ₹1,000.'
    });
    expect(res.statusCode).toBe(200);
    const cards = extractProductCards(res.body.reply);
    expect(cards).toHaveLength(1);
    expect(cards[0].name).toMatch(/Channapatna/i);
    expect(cards[0].price).toBe(950);
    expect(cards[0].state).toBe('Karnataka');
  });

  it('T12: "Channapatna dolls under ₹950." excludes the ₹950 item', async () => {
    const res = await request(app).post('/api/chat').send({
      message: 'Channapatna dolls under ₹950.'
    });
    expect(res.statusCode).toBe(200);
    const cards = extractProductCards(res.body.reply);
    expect(cards).toHaveLength(0);
    expect(res.body.reply).toMatch(/couldn't find|no available|no matching/i);
  });

  it('T13: "Channapatna dolls at most ₹950." includes the ₹950 item', async () => {
    const res = await request(app).post('/api/chat').send({
      message: 'Channapatna dolls at most ₹950.'
    });
    expect(res.statusCode).toBe(200);
    const cards = extractProductCards(res.body.reply);
    expect(cards).toHaveLength(1);
    expect(cards[0].price).toBe(950);
  });

  it('T14: "Blue pottery under ₹2,000." excludes the ₹3,400 Jaipur vase', async () => {
    const res = await request(app).post('/api/chat').send({
      message: 'Blue pottery under ₹2,000.'
    });
    expect(res.statusCode).toBe(200);
    const cards = extractProductCards(res.body.reply);
    expect(cards).toHaveLength(0);
  });

  it('supports "Show me products between ₹500 and ₹2000." and "Show me crafts below Rs. 1000."', async () => {
    const betweenRes = await request(app).post('/api/chat').send({
      message: 'Show me products between ₹500 and ₹2000.'
    });
    expect(betweenRes.statusCode).toBe(200);
    const betweenCards = extractProductCards(betweenRes.body.reply);
    expect(betweenCards.length).toBeGreaterThan(0);
    expect(betweenCards.every(c => c.price >= 500 && c.price <= 2000)).toBe(true);

    const belowRes = await request(app).post('/api/chat').send({
      message: 'Show me crafts below Rs. 1000.'
    });
    expect(belowRes.statusCode).toBe(200);
    const belowCards = extractProductCards(belowRes.body.reply);
    expect(belowCards).toHaveLength(2); // Kullu Topi 850 & Channapatna 950 (excludes 600 out-of-stock)
    expect(belowCards.every(c => c.price < 1000)).toBe(true);
  });

  it('supports multi-turn conversational context ("Only from Karnataka", "Make it below ₹1000", "Show all states again", "Clear my previous search")', async () => {
    const sid = 'test-session-multi-turn';

    const t1 = await request(app).post('/api/chat').send({
      sessionId: sid,
      message: 'Show me crafts under ₹3,000.'
    });
    const c1 = extractProductCards(t1.body.reply);
    expect(c1.some(c => c.state !== 'Karnataka')).toBe(true);

    const t2 = await request(app).post('/api/chat').send({
      sessionId: sid,
      message: 'Only from Karnataka.'
    });
    const c2 = extractProductCards(t2.body.reply);
    expect(c2).toHaveLength(3);
    expect(c2.every(c => c.state === 'Karnataka' && c.price < 3000)).toBe(true);

    const t3 = await request(app).post('/api/chat').send({
      sessionId: sid,
      message: 'Make it below ₹1000.'
    });
    const c3 = extractProductCards(t3.body.reply);
    expect(c3).toHaveLength(1);
    expect(c3[0].state).toBe('Karnataka');
    expect(c3[0].price).toBe(950);

    const t4 = await request(app).post('/api/chat').send({
      sessionId: sid,
      message: 'Show all states again.'
    });
    const c4 = extractProductCards(t4.body.reply);
    expect(c4).toHaveLength(2); // 850 Himachal + 950 Karnataka
    expect(c4.every(c => c.price < 1000)).toBe(true);
    expect(c4.some(c => c.state === 'Himachal Pradesh')).toBe(true);

    const t5 = await request(app).post('/api/chat').send({
      sessionId: sid,
      message: 'Clear my previous search.'
    });
    expect(t5.statusCode).toBe(200);
    expect(t5.body.reply).toMatch(/cleared|fresh|start/i);

    // Next turn after clear must not carry over Karnataka or <1000
    const t6 = await request(app).post('/api/chat').send({
      sessionId: sid,
      message: 'Show me crafts under ₹3,000.'
    });
    const c6 = extractProductCards(t6.body.reply);
    expect(c6.some(c => c.state !== 'Karnataka')).toBe(true);
  });

  it('isolates conversation context across different sessions', async () => {
    await request(app).post('/api/chat').send({
      sessionId: 'user-A',
      message: 'Karnataka crafts under ₹3,000.'
    });

    // User B asks a broad budget query with no state — must NOT inherit User A's Karnataka filter
    const userB = await request(app).post('/api/chat').send({
      sessionId: 'user-B',
      message: 'Show me crafts below Rs. 1000.'
    });
    const cardsB = extractProductCards(userB.body.reply);
    expect(cardsB.some(c => c.state === 'Himachal Pradesh')).toBe(true);
  });

  it('handles "Show me something under ₹1." without inventing products', async () => {
    const res = await request(app).post('/api/chat').send({
      message: 'Show me something under ₹1.'
    });
    expect(res.statusCode).toBe(200);
    const cards = extractProductCards(res.body.reply);
    expect(cards).toHaveLength(0);
    expect(res.body.reply).not.toMatch(/\[action:product-card/);
  });

  it('rejects missing/invalid message inputs and detects contradictory/negative price bounds', async () => {
    const missing = await request(app).post('/api/chat').send({});
    expect(missing.statusCode).toBe(400);

    const empty = await request(app).post('/api/chat').send({ message: '   ' });
    expect(empty.statusCode).toBe(400);

    const negative = await request(app).post('/api/chat').send({ message: 'Show me crafts under -500' });
    expect(negative.statusCode).toBe(200);
    expect(extractProductCards(negative.body.reply)).toHaveLength(0);
    expect(negative.body.reply).toMatch(/valid|positive|invalid/i);

    const contradictory = await request(app).post('/api/chat').send({
      message: 'Show me crafts above ₹2000 and under ₹1000'
    });
    expect(contradictory.statusCode).toBe(200);
    expect(extractProductCards(contradictory.body.reply)).toHaveLength(0);
    expect(contradictory.body.reply).toMatch(/conflict|minimum/i);
  });

  it('guarantees Shop (/api/products) and Mitra (/api/chat) consistency for IDs, prices, and states', async () => {
    const query = 'Karnataka crafts under ₹3,000';
    const shopRes = await request(app).get('/api/products?q=' + encodeURIComponent(query));
    const mitraRes = await request(app).post('/api/chat').send({ message: query });

    expect(shopRes.statusCode).toBe(200);
    expect(mitraRes.statusCode).toBe(200);

    const shopMap = new Map(shopRes.body.products.map(p => [String(p._id), p]));
    const mitraCards = extractProductCards(mitraRes.body.reply);

    expect(mitraCards).toHaveLength(shopRes.body.products.length);
    for (const card of mitraCards) {
      const shopItem = shopMap.get(card.id);
      expect(shopItem).toBeDefined();
      expect(card.name).toBe(shopItem.name);
      expect(card.price).toBe(shopItem.price);
      expect(card.state).toBe(shopItem.state);
      expect(card.url).toBe(`masterpiece.html?id=${shopItem._id}`);
    }
  });

  it('preserves existing non-search functionality (cart, return policy, 70% share, GI authenticity)', async () => {
    const cartRes = await request(app).post('/api/chat').send({
      message: 'What is in my bag?',
      cart: [{ name: 'Channapatna Wooden Stacking Dolls & Figures', price: 950, quantity: 1 }]
    });
    expect(cartRes.statusCode).toBe(200);
    expect(cartRes.body.reply).toMatch(/950/);
    expect(cartRes.body.reply).toMatch(/\[action:cart-summary\|950\]/);

    const retRes = await request(app).post('/api/chat').send({ message: 'What is the return policy?' });
    expect(retRes.statusCode).toBe(200);
    expect(retRes.body.reply).toMatch(/Return & Refund Policy/i);

    const giRes = await request(app).post('/api/chat').send({ message: 'How is GI authenticity verified?' });
    expect(giRes.statusCode).toBe(200);
    expect(giRes.body.reply).toMatch(/Geographical Indications/i);
  });

  it('uses local GI archive fallback with explicit notice when MongoDB is disconnected, and shows honest retry message on complete catalogue failure', async () => {
    const prevDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true, writable: true });
    try {
      // 1. Disconnected DB -> valid local GI fallback clearly identified
      const fbRes = await request(app).post('/api/chat').send({
        message: 'Karnataka gifts under ₹1,000.'
      });
      expect(fbRes.statusCode).toBe(200);
      const fbCards = extractProductCards(fbRes.body.reply);
      expect(fbCards).toHaveLength(1);
      expect(fbCards[0].price).toBe(950);
      expect(fbRes.body.source).toBe('fallback');
      expect(fbRes.body.reply).toMatch(/offline|local.*archive|availability cannot be verified/i);

      // 2. Complete catalogue failure (DB down + local fallback unavailable)
      chatRouter._setCatalogOverride(() => { throw new Error('Catalog read failed'); });
      const failRes = await request(app).post('/api/chat').send({
        message: 'Show me crafts under ₹3,000.'
      });
      expect(failRes.statusCode).toBe(200);
      expect(failRes.body.catalogueUnavailable).toBe(true);
      expect(extractProductCards(failRes.body.reply)).toHaveLength(0);
      expect(failRes.body.reply).toMatch(/unavailable|try again|retry/i);
    } finally {
      chatRouter._setCatalogOverride(null);
      if (prevDescriptor) {
        Object.defineProperty(mongoose.connection, 'readyState', prevDescriptor);
      } else {
        delete mongoose.connection.readyState;
      }
    }
  });
});
