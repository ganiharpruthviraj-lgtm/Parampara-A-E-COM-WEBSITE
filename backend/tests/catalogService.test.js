/**
 * ============================================================================
 * FILE: backend/tests/catalogService.test.js
 * MODULE: Catalogue Search & Budget Filtering Regression Suite (Step 02)
 * PROJECT: Parampara — Sovereign Indian Heritage & GI Craft Marketplace
 * ============================================================================
 */

const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const Product = require('../models/Product');
const { connectTestDB, closeTestDB, clearTestDB } = require('./setup');
const {
  parseBudgetQuery,
  normalizeProduct,
  resolveBudgetConstraints,
  queryCatalogItems
} = require('../services/catalogService');

const FIXED_FIXTURE = [
  {
    id: 'ka-channapatna-02',
    title: 'Channapatna Wooden Stacking Dolls & Figures',
    state: 'Karnataka',
    category: 'Wooden Craft & Toys',
    giTag: 'Channapatna Toys & Dolls',
    price: 950,
    inStock: true,
    image: 'https://example.com/channapatna.webp',
    description: 'Lathe-turned softwood dolls handcrafted in Channapatna since 1944.'
  },
  {
    id: 'ap-kondapalli-toys-01',
    title: 'Kondapalli Hand-Carved Softwood Village Musician Set',
    state: 'Andhra Pradesh',
    category: 'Wooden Craft & Toys',
    craft: 'Kondapalli Toys',
    price: 1850,
    inStock: true,
    imageUrl: 'https://example.com/kondapalli.webp',
    description: 'Traditional softwood toys from Kondapalli.'
  },
  {
    id: 'mh-sawantwadi-craft-04',
    title: 'Sawantwadi Lacquered Wooden Toy & Fruit Set',
    state: 'Maharashtra',
    category: 'Wooden Craft & Toys',
    giTag: 'Sawantwadi Toys',
    price: 2100,
    inStock: true,
    imageUrl: 'https://example.com/sawantwadi.webp',
    description: 'Lacquered wooden toy set.'
  },
  {
    id: 'ka-kinhal-03',
    title: 'Hand-Sculpted Kinhal Painted Chowki Deities',
    state: 'Karnataka',
    category: 'Folk Art & Collectibles',
    giTag: 'Kinhal Craft',
    price: 2800,
    inStock: true,
    imageUrl: 'https://example.com/kinhal.webp',
    description: 'Traditional painted wooden craft and toy figures from Karnataka.'
  },
  {
    id: 'hp-himachali-topi-06',
    title: 'Himachali Traditional Velvet Embroidered Kullu Topi (Cap)',
    state: 'Himachal Pradesh',
    category: 'Traditional Headwear & Collectibles',
    craft: 'Kullu Cap',
    price: 850,
    inStock: true,
    imageUrl: 'https://example.com/kullu-cap.webp',
    description: 'Est. 1944 Himalayan wool cap.'
  },
  {
    id: 'hp-chuli-oil-10',
    title: 'Himachal Wild Apricot Kernel Oil (Chuli Oil - 250ml)',
    state: 'Himachal Pradesh',
    category: 'Natural Products & Wellness',
    craft: 'Chuli Oil',
    price: 950,
    inStock: true,
    imageUrl: 'https://example.com/chuli.webp',
    description: 'Cold-pressed 250ml oil bottle from 2013 GI harvest.'
  },
  {
    id: 'rj-blue-pottery-01',
    title: 'Azure Floral Blue Pottery Vase of Jaipur',
    state: 'Rajasthan',
    category: 'Pottery & Ceramics',
    craft: 'Quartz Pottery',
    price: 3400,
    inStock: true,
    imageUrl: 'https://example.com/jaipur-vase.webp',
    description: 'Non-clay blue pottery vase crafted in Jaipur.'
  },
  {
    id: 'ka-kasuti-04',
    title: 'Dharwad Hand-Embroidered Kasuti Cotton Stole',
    state: 'Karnataka',
    category: 'Textiles & Weaves',
    craft: 'Kasuti Embroidery',
    price: 2600,
    inStock: true,
    imageUrl: 'https://example.com/kasuti.webp',
    description: 'Hand-embroidered cotton stole.'
  },
  {
    id: 'ka-oos-09',
    title: 'Out of Stock Channapatna Toy Train',
    state: 'Karnataka',
    category: 'Wooden Craft & Toys',
    craft: 'Channapatna Toys',
    price: 700,
    inStock: false,
    imageUrl: 'https://example.com/oos.webp',
    description: 'Currently unavailable Channapatna toy.'
  }
];

describe('Step 02 — Budget Query Parser (parseBudgetQuery)', () => {
  it('parses strict upper-bound queries ("Under ₹3,000", "Below Rs. 1000", "Less than 2000")', () => {
    const q1 = parseBudgetQuery('Under ₹3,000');
    expect(q1.maxPrice).toBe(3000);
    expect(q1.maxInclusive).toBe(false);
    expect(q1.cleanedQuery).toBe('');

    const q2 = parseBudgetQuery('Below Rs. 1000');
    expect(q2.maxPrice).toBe(1000);
    expect(q2.maxInclusive).toBe(false);
    expect(q2.cleanedQuery).toBe('');

    const q3 = parseBudgetQuery('Less than 2000');
    expect(q3.maxPrice).toBe(2000);
    expect(q3.maxInclusive).toBe(false);
    expect(q3.cleanedQuery).toBe('');
  });

  it('parses inclusive upper-bound queries ("At most ₹950", "Up to ₹1500", "up to 950")', () => {
    const q1 = parseBudgetQuery('At most ₹950');
    expect(q1.maxPrice).toBe(950);
    expect(q1.maxInclusive).toBe(true);
    expect(q1.cleanedQuery).toBe('');

    const q2 = parseBudgetQuery('Up to ₹1500');
    expect(q2.maxPrice).toBe(1500);
    expect(q2.maxInclusive).toBe(true);

    const q3 = parseBudgetQuery('Channapatna dolls up to 950');
    expect(q3.maxPrice).toBe(950);
    expect(q3.maxInclusive).toBe(true);
    expect(q3.cleanedQuery).toBe('Channapatna dolls');
  });

  it('parses range and lower-bound queries ("Between ₹500 and ₹2000", "Above ₹1000")', () => {
    const q1 = parseBudgetQuery('Between ₹500 and ₹2000');
    expect(q1.minPrice).toBe(500);
    expect(q1.minInclusive).toBe(true);
    expect(q1.maxPrice).toBe(2000);
    expect(q1.maxInclusive).toBe(true);

    const q2 = parseBudgetQuery('Above ₹1000');
    expect(q2.minPrice).toBe(1000);
    expect(q2.minInclusive).toBe(false);
  });

  it('does not treat dimensions, years, quantities or IDs as prices', () => {
    const cases = [
      'Chuli Oil 250ml',
      'Kullu Shawl Est. 1944',
      'Pottery Vase 12x8',
      '10cm brass lamp',
      'pack of 3 toys',
      'GI-34 blue pottery',
      'ka-channapatna-02'
    ];
    for (const c of cases) {
      const parsed = parseBudgetQuery(c);
      expect(parsed.minPrice).toBeNull();
      expect(parsed.maxPrice).toBeNull();
    }
  });
});

describe('Step 02 — Catalogue Normalisation, Boundaries, Conflicts & Pagination', () => {
  it('normalizes inconsistent fields (title -> name, image -> imageUrl, giTag -> craft)', () => {
    const normalized = normalizeProduct(FIXED_FIXTURE[0]);
    expect(normalized.name).toBe('Channapatna Wooden Stacking Dolls & Figures');
    expect(normalized.imageUrl).toBe('https://example.com/channapatna.webp');
    expect(normalized.craft).toBe('Channapatna Toys & Dolls');
  });

  it('returns only the ₹950 available product for "Channapatna toys under 1000"', () => {
    const res = queryCatalogItems(FIXED_FIXTURE, { q: 'Channapatna toys under 1000' });
    expect(res.total).toBe(1);
    expect(res.products).toHaveLength(1);
    expect(res.products[0].id).toBe('ka-channapatna-02');
    expect(res.products[0].price).toBe(950);
  });

  it('enforces strict vs inclusive boundary at ₹950', () => {
    const strictRes = queryCatalogItems(FIXED_FIXTURE, { q: 'Channapatna dolls under ₹950' });
    expect(strictRes.products.map(p => p.id)).not.toContain('ka-channapatna-02');
    expect(strictRes.total).toBe(0);

    const inclusiveRes = queryCatalogItems(FIXED_FIXTURE, { q: 'Channapatna dolls at most ₹950' });
    expect(inclusiveRes.products.map(p => p.id)).toContain('ka-channapatna-02');
    expect(inclusiveRes.total).toBe(1);
  });

  it('excludes ₹3,400 Jaipur vase for "Blue pottery vase under ₹2000"', () => {
    const res = queryCatalogItems(FIXED_FIXTURE, { q: 'Blue pottery vase under ₹2000' });
    expect(res.total).toBe(0);
    expect(res.products).toHaveLength(0);
  });

  it('applies stricter compatible constraint when text and manual maxPrice conflict', () => {
    const resolved = resolveBudgetConstraints({
      q: 'Channapatna under ₹3,000',
      maxPrice: '1000'
    });
    expect(resolved.maxPrice).toBe(1000);
    expect(resolved.maxInclusive).toBe(true);
    expect(resolved.conflictNotice).toMatch(/1,000/);

    const strictVsInclusive = resolveBudgetConstraints({
      q: 'Channapatna under ₹950',
      maxPrice: '950'
    });
    expect(strictVsInclusive.maxPrice).toBe(950);
    expect(strictVsInclusive.maxInclusive).toBe(false);
    expect(strictVsInclusive.conflictNotice).toBeTruthy();

    const impossible = resolveBudgetConstraints({
      q: 'above ₹2000',
      maxPrice: '1000'
    });
    expect(impossible.hasConflict).toBe(true);
    const res = queryCatalogItems(FIXED_FIXTURE, { q: 'above ₹2000', maxPrice: '1000' });
    expect(res.total).toBe(0);
  });

  it('filters price before counting, sorting and pagination (valid result beyond page 1)', () => {
    const page1 = queryCatalogItems(FIXED_FIXTURE, { q: 'under ₹3,000', sort: 'price-asc', page: 1, limit: 2 });
    const page2 = queryCatalogItems(FIXED_FIXTURE, { q: 'under ₹3,000', sort: 'price-asc', page: 2, limit: 2 });
    const page3 = queryCatalogItems(FIXED_FIXTURE, { q: 'under ₹3,000', sort: 'price-asc', page: 3, limit: 2 });

    // Available items < 3000: 850 (topi), 950 (channapatna), 950 (chuli), 1850 (kondapalli), 2100 (sawantwadi), 2600 (kasuti), 2800 (kinhal) = 7
    expect(page1.total).toBe(7);
    expect(page1.totalPages).toBe(4);
    expect(page1.products).toHaveLength(2);
    expect(page2.products).toHaveLength(2);
    expect(page3.products).toHaveLength(2);
    expect(page1.products[0].price).toBeLessThanOrEqual(page2.products[0].price);
    expect(page2.products[0].id).not.toBe(page1.products[0].id);
  });

  it('handles empty and invalid numeric inputs gracefully', () => {
    const emptyRes = queryCatalogItems(FIXED_FIXTURE, { q: '' });
    expect(emptyRes.total).toBe(8); // 9 items minus 1 out-of-stock

    const invalidMax = queryCatalogItems(FIXED_FIXTURE, { maxPrice: 'not-a-number', minPrice: '-200' });
    expect(invalidMax.total).toBe(8);

    const negativeMax = queryCatalogItems(FIXED_FIXTURE, { maxPrice: '-50' });
    expect(negativeMax.total).toBe(8);
  });
});

describe('Step 02 — GET /api/products HTTP Integration (MongoDB + Offline Fallback)', () => {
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
    await Product.insertMany(FIXED_FIXTURE.map(item => {
      const { _id, ...doc } = normalizeProduct(item);
      return doc;
    }));
    await Product.syncIndexes();
  });

  it('enforces "Channapatna toys under 1000" via MongoDB without returning over-budget items', async () => {
    const res = await request(app).get('/api/products?q=' + encodeURIComponent('Channapatna toys under 1000'));
    expect(res.statusCode).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.products[0].price).toBe(950);
    expect(res.body.products[0].name).toMatch(/Channapatna/i);
  });

  it('enforces strict under ₹950 vs inclusive at most ₹950 and explicit maxPrice=950 in MongoDB', async () => {
    const strictRes = await request(app).get('/api/products?q=' + encodeURIComponent('Channapatna dolls under ₹950'));
    expect(strictRes.statusCode).toBe(200);
    expect(strictRes.body.count).toBe(0);

    const atMostRes = await request(app).get('/api/products?q=' + encodeURIComponent('Channapatna dolls at most ₹950'));
    expect(atMostRes.statusCode).toBe(200);
    expect(atMostRes.body.count).toBe(1);
    expect(atMostRes.body.products[0].price).toBe(950);

    const explicitRes = await request(app).get('/api/products?q=Channapatna&maxPrice=950');
    expect(explicitRes.statusCode).toBe(200);
    expect(explicitRes.body.count).toBe(1);
    expect(explicitRes.body.products[0].price).toBe(950);
  });

  it('excludes ₹3,400 Jaipur vase for "Blue pottery vase under ₹2000"', async () => {
    const res = await request(app).get('/api/products?q=' + encodeURIComponent('Blue pottery vase under ₹2000'));
    expect(res.statusCode).toBe(200);
    expect(res.body.count).toBe(0);
    expect(res.body.products).toHaveLength(0);
  });

  it('supports budget-only queries, state/category/region filters, and pagination in MongoDB', async () => {
    const budgetOnly = await request(app).get('/api/products?q=' + encodeURIComponent('Under ₹3,000'));
    expect(budgetOnly.statusCode).toBe(200);
    expect(budgetOnly.body.count).toBe(7);
    expect(budgetOnly.body.products.every(p => p.price < 3000)).toBe(true);

    const stateOnly = await request(app).get('/api/products?state=Karnataka&maxPrice=1000');
    expect(stateOnly.statusCode).toBe(200);
    expect(stateOnly.body.count).toBe(1);
    expect(stateOnly.body.products[0].price).toBe(950);

    const regionRes = await request(app).get('/api/products?region=' + encodeURIComponent('South India') + '&maxPrice=3000');
    expect(regionRes.statusCode).toBe(200);
    expect(regionRes.body.products.length).toBeGreaterThan(0);
    expect(regionRes.body.products.every(p => p.price <= 3000)).toBe(true);

    const paged = await request(app).get('/api/products?maxPrice=3000&sort=price-asc&page=2&limit=2');
    expect(paged.statusCode).toBe(200);
    expect(paged.body.total).toBe(7);
    expect(paged.body.count).toBe(2);
    expect(paged.body.page).toBe(2);
    expect(paged.body.products[0].price).toBe(950);
  });

  it('uses database-side filtering in MongoDB rather than fetching the whole collection', async () => {
    const spy = jest.spyOn(Product, 'find');
    await request(app).get('/api/products?q=' + encodeURIComponent('Channapatna toys under 1000'));
    expect(spy).toHaveBeenCalled();
    const filterArg = spy.mock.calls[0][0];
    expect(filterArg).toHaveProperty('price');
    expect(filterArg.price).toEqual({ $lt: 1000 });
    spy.mockRestore();
  });

  it('enforces the exact same budget limits in offline JSON fallback when MongoDB is disconnected', async () => {
    const prevDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true, writable: true });
    try {
      const res = await request(app).get('/api/products?q=' + encodeURIComponent('Channapatna toys under 1000'));
      expect(res.statusCode).toBe(200);
      expect(res.body.count).toBe(1);
      expect(res.body.products[0].price).toBe(950);

      const strictRes = await request(app).get('/api/products?q=' + encodeURIComponent('Channapatna dolls under ₹950'));
      expect(strictRes.statusCode).toBe(200);
      expect(strictRes.body.count).toBe(0);

      const inclusiveRes = await request(app).get('/api/products?q=' + encodeURIComponent('Channapatna dolls at most ₹950'));
      expect(inclusiveRes.statusCode).toBe(200);
      expect(inclusiveRes.body.count).toBe(1);
    } finally {
      if (prevDescriptor) {
        Object.defineProperty(mongoose.connection, 'readyState', prevDescriptor);
      } else {
        delete mongoose.connection.readyState;
      }
    }
  });
});
