/**
 * ============================================================================
 * FILE: backend/tests/searchNavigation.test.js
 * MODULE: Search State, URL Sync, History & Filter Restoration Tests (Step 05 / T07)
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
const catalogService = require('../services/catalogService');

const GI_DATA = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../data/gi-database.json'), 'utf-8')
);

describe('Step 05 — Search State Management, URL Sync, Navigation & Certification Filters (T07)', () => {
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
      const { _id, ...doc } = catalogService.normalizeProduct(item);
      return doc;
    }));
  });

  it('parses valid URL parameters into canonical search state with safe defaults', () => {
    expect(typeof catalogService.parseSearchStateFromUrl).toBe('function');
    const state = catalogService.parseSearchStateFromUrl(
      '?q=Jaipur+Blue+Pottery&state=Karnataka&region=South+India&category=Pottery+%26+Ceramics&cert=GI+Tagged&minPrice=500&maxPrice=4000&sort=price-asc&page=2'
    );
    expect(state).toEqual({
      q: 'Jaipur Blue Pottery',
      state: 'Karnataka',
      region: 'South India',
      category: 'Pottery & Ceramics',
      cert: 'GI Tagged',
      minPrice: '500',
      maxPrice: '4000',
      sort: 'price-asc',
      page: 2
    });
  });

  it('sanitizes invalid, negative, nonsensical, and sensitive URL parameters', () => {
    expect(typeof catalogService.parseSearchStateFromUrl).toBe('function');
    expect(typeof catalogService.buildUrlSearchParams).toBe('function');

    const dirtyState = catalogService.parseSearchStateFromUrl(
      '?q=Channapatna&minPrice=abc&maxPrice=-250&sort=invalidSort&region=Mars&cert=FakeCert&page=-7&token=secret-jwt&email=user@test.com&chat=private'
    );
    expect(dirtyState.q).toBe('Channapatna');
    expect(dirtyState.minPrice).toBe('');
    expect(dirtyState.maxPrice).toBe('');
    expect(dirtyState.sort).toBe('relevance');
    expect(dirtyState.region).toBe('');
    expect(dirtyState.cert).toBe('');
    expect(dirtyState.page).toBe(1);

    const qs = catalogService.buildUrlSearchParams(dirtyState).toString();
    expect(qs).toBe('q=Channapatna');
    expect(qs).not.toMatch(/token|email|chat|page=|sort=relevance/i);
  });

  it('serializes clean shareable URLs and omits default or empty fields', () => {
    expect(typeof catalogService.buildUrlSearchParams).toBe('function');

    const qs1 = catalogService.buildUrlSearchParams({
      q: 'Channapatna',
      sort: 'price-asc',
      page: 1,
      minPrice: '',
      maxPrice: ''
    }).toString();
    expect(qs1).toBe('q=Channapatna&sort=price-asc');

    const qs2 = catalogService.buildUrlSearchParams({
      state: 'Karnataka',
      maxPrice: '3000',
      sort: 'relevance',
      page: 3
    }).toString();
    expect(qs2).toBe('state=Karnataka&maxPrice=3000&page=3');
  });

  it('serves clean URL /search as well as /search.html over HTTP', async () => {
    const htmlRes = await request(app).get('/search.html?q=Jaipur+Blue+Pottery&maxPrice=4000');
    expect(htmlRes.statusCode).toBe(200);
    expect(htmlRes.text).toMatch(/search-input/i);

    const cleanRes = await request(app).get('/search?q=Jaipur+Blue+Pottery&maxPrice=4000');
    expect(cleanRes.statusCode).toBe(200);
    expect(cleanRes.text).toMatch(/search-input/i);
  });

  it('supports functional certification filtering (GI Tagged / Master Artisan / Heritage Certified) consistently across DB and offline fallback', async () => {
    await Product.create({
      name: 'Modern Uncertified Glass Bowl',
      state: 'Maharashtra',
      craft: 'Studio Glass',
      category: 'Home Décor',
      price: 1500,
      badge: 'Studio Line',
      artisan: 'Mumbai Studio Guild',
      giTagged: false,
      inStock: true
    });

    const dbGiRes = await request(app).get('/api/products?cert=' + encodeURIComponent('GI Tagged'));
    expect(dbGiRes.statusCode).toBe(200);
    expect(dbGiRes.body.total).toBe(GI_DATA.length);
    expect(dbGiRes.body.products.some(p => p.name === 'Modern Uncertified Glass Bowl')).toBe(false);

    const offGiRes = catalogService.queryCatalogItems(GI_DATA, { cert: 'GI Tagged' });
    expect(offGiRes.products.map(p => p.name)).toEqual(dbGiRes.body.products.map(p => p.name));

    const dbMasterRes = await request(app).get('/api/products?cert=' + encodeURIComponent('Master Artisan'));
    expect(dbMasterRes.statusCode).toBe(200);
    expect(dbMasterRes.body.total).toBeGreaterThan(0);
    expect(dbMasterRes.body.total).toBeLessThan(GI_DATA.length);
    const offMasterRes = catalogService.queryCatalogItems(GI_DATA, { cert: 'Master Artisan' });
    expect(offMasterRes.products.map(p => p.name)).toEqual(dbMasterRes.body.products.map(p => p.name));

    const combinedRes = await request(app).get('/api/products?state=Karnataka&maxPrice=3000&cert=' + encodeURIComponent('GI Tagged') + '&sort=price-asc');
    expect(combinedRes.statusCode).toBe(200);
    for (const p of combinedRes.body.products) {
      expect(p.state).toBe('Karnataka');
      expect(p.price).toBeLessThanOrEqual(3000);
    }
    const offCombined = catalogService.queryCatalogItems(GI_DATA, {
      state: 'Karnataka',
      maxPrice: '3000',
      cert: 'GI Tagged',
      sort: 'price-asc'
    });
    expect(offCombined.products.map(p => p.name)).toEqual(combinedRes.body.products.map(p => p.name));
  });

  it('preserves sorting across paginated pages and reproduces identical results in MongoDB and offline fallback', async () => {
    const page1Db = await request(app).get('/api/products?sort=price-asc&page=1&limit=12');
    const page2Db = await request(app).get('/api/products?sort=price-asc&page=2&limit=12');
    expect(page1Db.statusCode).toBe(200);
    expect(page2Db.statusCode).toBe(200);
    expect(page1Db.body.total).toBe(GI_DATA.length);
    expect(page2Db.body.total).toBe(GI_DATA.length);
    expect(page1Db.body.page).toBe(1);
    expect(page2Db.body.page).toBe(2);
    expect(page1Db.body.products.length).toBe(12);
    expect(page2Db.body.products.length).toBe(12);

    const lastPage1Price = page1Db.body.products[page1Db.body.products.length - 1].price;
    const firstPage2Price = page2Db.body.products[0].price;
    expect(firstPage2Price).toBeGreaterThanOrEqual(lastPage1Price);

    const page1Ids = new Set(page1Db.body.products.map(p => p.name));
    for (const p of page2Db.body.products) {
      expect(page1Ids.has(p.name)).toBe(false);
    }

    const page2Off = catalogService.queryCatalogItems(GI_DATA, { sort: 'price-asc', page: 2, limit: 12 });
    expect(page2Off.products.map(p => p.name)).toEqual(page2Db.body.products.map(p => p.name));
  });

  it('implements URL sync, popstate, pageshow bfcache recovery, certification independence, pagination, and scroll restoration in search.html', () => {
    const html = fs.readFileSync(path.join(__dirname, '../../search.html'), 'utf-8');
    expect(html).toMatch(/parseSearchStateFromUrl/);
    expect(html).toMatch(/buildUrlSearchParams/);
    expect(html).toMatch(/window\.addEventListener\(['"]popstate['"]/);
    expect(html).toMatch(/window\.addEventListener\(['"]pageshow['"]/);
    expect(html).toMatch(/event\.persisted/);
    expect(html).toMatch(/history\.replaceState/);
    expect(html).toMatch(/history\.pushState/);
    expect(html).toMatch(/pagination-controls/);
    expect(html).toMatch(/scrollY|scrollTo/);
    expect(html).toMatch(/cert/);
  });
});
