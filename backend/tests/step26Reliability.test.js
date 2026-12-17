'use strict';

/**
 * Step 26 — Website Reliability & Functional Corrections Regression Suite
 * Verifies:
 *  - Sanitized public catalogue asset (data/public-catalog.json) & online/offline parity
 *  - "Channapatna toys under 1000" -> Channapatna Wooden Stacking Dolls & Figures at ₹950
 *  - Zero backend/data/ references in public HTML/JS files
 *  - Verified local assets (including sambalpuri_saree.webp) & zero CSP-blocked image hosts
 *  - Zero obsolete kit.fontawesome.com script tags & strict non-wildcard CSP with accounts.google.com style-src
 *  - support.html #privacy hash routing & login.html policy links
 */

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../app');
const catalogService = require('../services/catalogService');
const saathiService = require('../services/saathiService');
const giCatalog = require('../data/gi-database.json');

const ROOT = path.resolve(__dirname, '../..');
const PUBLIC_HTML_FILES = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && f !== 'PARAMPARA_Tracker.html');
const PUBLIC_JS_FILES = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => path.join('js', f));

describe('Step 26 — Offline Search & Sanitized Public Catalogue', () => {
  const pubCatalogPath = path.join(ROOT, 'data', 'public-catalog.json');

  test('data/public-catalog.json exists, is sanitized to approved public fields, and matches all 95 items', () => {
    expect(fs.existsSync(pubCatalogPath)).toBe(true);
    const pubCatalog = JSON.parse(fs.readFileSync(pubCatalogPath, 'utf8'));
    expect(Array.isArray(pubCatalog)).toBe(true);
    expect(pubCatalog.length).toBe(95);

    const allowedKeys = new Set([
      'id', 'name', 'state', 'region', 'craft', 'giTag', 'giNumber', 'giTagged',
      'category', 'subCategory', 'price', 'imageUrl', 'badge', 'description',
      'artisan', 'inStock', 'rating', 'district', 'originHub'
    ]);

    for (const item of pubCatalog) {
      for (const k of Object.keys(item)) {
        expect(allowedKeys.has(k)).toBe(true);
      }
      expect(item.imageUrl).toBeTruthy();
      expect(/^https?:\/\//i.test(item.imageUrl)).toBe(false);
      expect(fs.existsSync(path.join(ROOT, item.imageUrl))).toBe(true);
    }
  });

  test('"Channapatna toys under 1000" returns Channapatna Wooden Stacking Dolls at ₹950 in both online catalog and offline public fallback', () => {
    const pubCatalog = JSON.parse(fs.readFileSync(pubCatalogPath, 'utf8'));

    const onlineRes = catalogService.queryCatalogItems(giCatalog, { q: 'Channapatna toys under 1000', limit: 12 });
    const offlineRes = catalogService.queryCatalogItems(pubCatalog, { q: 'Channapatna toys under 1000', limit: 12 });

    expect(onlineRes.total).toBe(1);
    expect(offlineRes.total).toBe(1);
    expect(onlineRes.products[0].name).toMatch(/Channapatna Wooden Stacking Dolls/i);
    expect(offlineRes.products[0].name).toMatch(/Channapatna Wooden Stacking Dolls/i);
    expect(onlineRes.products[0].price).toBe(950);
    expect(offlineRes.products[0].price).toBe(950);
    expect(offlineRes.products[0].id).toBe(onlineRes.products[0].id);
  });

  test('Public HTML files never fetch backend/data/gi-database.json and use data/public-catalog.json instead', () => {
    for (const f of PUBLIC_HTML_FILES) {
      const content = fs.readFileSync(path.join(ROOT, f), 'utf8');
      expect(content).not.toMatch(/backend\/data\/gi-database\.json/i);
    }
    const searchHtml = fs.readFileSync(path.join(ROOT, 'search.html'), 'utf8');
    const stateCatHtml = fs.readFileSync(path.join(ROOT, 'state_categories.html'), 'utf8');
    expect(searchHtml).toContain("data/public-catalog.json");
    expect(stateCatHtml).toContain("data/public-catalog.json");
  });
});

describe('Step 26 — Image Integrity & Zero CSP-Blocked External Assets', () => {
  test('assets/products/sambalpuri_saree.webp exists as a valid WebP file and all Saathi simulator images exist', () => {
    const webpPath = path.join(ROOT, 'assets', 'products', 'sambalpuri_saree.webp');
    expect(fs.existsSync(webpPath)).toBe(true);
    const header = fs.readFileSync(webpPath).subarray(0, 12).toString('ascii');
    expect(header.startsWith('RIFF')).toBe(true);
    expect(header.includes('WEBP')).toBe(true);

    for (const item of Object.values(saathiService.SIMULATOR_ITEMS)) {
      expect(item.imageUrl).toBeTruthy();
      expect(fs.existsSync(path.join(ROOT, item.imageUrl))).toBe(true);
    }
  });

  test('Zero CSP-blocked external image domains or expired aida-public links remain in public HTML and JS files', () => {
    const forbiddenRx = /(s7ap1\.scene7\.com|cdn\.shopify\.com|www\.ibef\.org|placehold\.co|transparenttextures\.com|lh3\.googleusercontent\.com\/aida-public)/i;
    const offenders = [];

    for (const rel of [...PUBLIC_HTML_FILES, ...PUBLIC_JS_FILES]) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      if (forbiddenRx.test(content)) {
        offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('Step 26 — CSP Hardening & Console Error Elimination', () => {
  test('Zero obsolete kit.fontawesome.com script tags remain in public HTML files', () => {
    const offenders = [];
    for (const f of PUBLIC_HTML_FILES) {
      const content = fs.readFileSync(path.join(ROOT, f), 'utf8');
      if (/kit\.fontawesome\.com/i.test(content)) {
        offenders.push(f);
      }
    }
    expect(offenders).toEqual([]);
  });

  test('Helmet CSP style-src includes exact https://accounts.google.com origin without wildcards', async () => {
    const res = await request(app).get('/api/shipping/policy');
    expect(res.statusCode).toBe(200);
    const csp = res.headers['content-security-policy'] || '';
    expect(csp).toContain('style-src');
    const styleDirective = csp.split(';').find(d => d.trim().startsWith('style-src')) || '';
    expect(styleDirective).toContain('https://accounts.google.com');
    expect(styleDirective).not.toContain('*');
  });
});

describe('Step 26 — Privacy & Terms Navigation Consistency', () => {
  test('support.html maps #privacy hash to Terms & Privacy section and handles hashchange', () => {
    const html = fs.readFileSync(path.join(ROOT, 'support.html'), 'utf8');
    expect(html).toContain("rawHash === 'privacy'");
    expect(html).toContain("switchSection('terms', 'privacy')");
    expect(html).toContain("addEventListener('hashchange'");
    expect(html).toContain('id="privacy-policy-heading"');
  });

  test('login.html Google consent links point to support.html#privacy and support.html#terms (not about.html)', () => {
    const html = fs.readFileSync(path.join(ROOT, 'login.html'), 'utf8');
    expect(html).toContain('href="support.html#privacy"');
    expect(html).toContain('href="support.html#terms"');
    expect(html).not.toMatch(/review their <a href="about\.html"/i);
  });
});
