const request = require('supertest');
const fs = require('fs');
const path = require('path');
const app = require('../app');

const ROOT = path.resolve(__dirname, '../..');

describe('Step 09: Saathi Product Grounding, Context Isolation & Source Reliability (T18)', () => {
  test('1. Valid catalogue product ID resolves exact name, ₹3,400 price, and catalog source (not ₹24,800 simulator)', async () => {
    const res = await request(app)
      .post('/api/saathi/chat')
      .send({
        productId: 'rj-blue-pottery-01',
        message: 'What is the product price and who created it?',
        sessionId: 'test-session-1'
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.product.id).toBe('rj-blue-pottery-01');
    expect(res.body.product.price).toBe(3400);
    expect(res.body.isDemo).toBe(false);
    expect(res.body.response).toContain('3,400');
    expect(res.body.response).not.toContain('24,800');
    expect(Array.isArray(res.body.sources)).toBe(true);
    expect(res.body.sources.length).toBeGreaterThan(0);
    expect(res.body.ragTelemetry).toBeUndefined();
  });

  test('2. Unknown product ID returns clear unavailable state without fabricating Odisha/Sambalpuri data', async () => {
    const res = await request(app)
      .post('/api/saathi/chat')
      .send({
        productId: 'nonexistent-craft-999',
        message: 'Who created this product?',
        sessionId: 'test-session-unknown'
      });

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.errorCode).toBe('PRODUCT_NOT_FOUND');
    expect(res.body.message).not.toContain('Meenakshi Meher');
  });

  test('3 & 4. Missing artisan or GI registration is disclosed honestly without fabrication', async () => {
    const { generateSaathiAnswer, retrieveKnowledgeRecord } = require('../services/saathiService');
    const minimalProduct = {
      id: 'test-minimal-01',
      name: 'Unattributed Bamboo Basket',
      state: 'Assam',
      craft: 'Bamboo Weaving',
      price: 1200,
      description: 'Handwoven bamboo basket.',
      sourceType: 'catalog_fallback'
    };
    const knowledge = retrieveKnowledgeRecord(minimalProduct);
    const ansArtisan = generateSaathiAnswer({
      message: 'Who created this product?',
      productContext: { found: true, product: minimalProduct, isDemo: false, isOfflineFallback: true },
      knowledge
    });
    expect(ansArtisan.response.toLowerCase()).toMatch(/not recorded|unavailable/);

    const ansGi = generateSaathiAnswer({
      message: 'Does it have a GI registration?',
      productContext: { found: true, product: minimalProduct, isDemo: false, isOfflineFallback: true },
      knowledge
    });
    expect(ansGi.response.toLowerCase()).toMatch(/not recorded|unavailable|unverified/);
  });

  test('5, 6, 7 & 9. Context switching Odisha -> Jaipur -> Odisha clears previous context and isolates sessions', async () => {
    const sessionA = 'session-switch-a';
    const sessionB = 'session-isolated-b';

    // Step 1: Odisha craft in sessionA
    const r1 = await request(app)
      .post('/api/saathi/chat')
      .send({ productId: 'demo-sambalpuri', message: 'Who created this product?', sessionId: sessionA });
    expect(r1.status).toBe(200);
    expect(r1.body.product.state).toBe('Odisha');
    expect(r1.body.isDemo).toBe(true);

    // Step 2: Session B asks about Jaipur catalog vase concurrently
    const rB = await request(app)
      .post('/api/saathi/chat')
      .send({ productId: 'rj-blue-pottery-01', message: 'What is the product price?', sessionId: sessionB });
    expect(rB.status).toBe(200);
    expect(rB.body.product.id).toBe('rj-blue-pottery-01');
    expect(rB.body.product.price).toBe(3400);

    // Step 3: Session A switches to Jaipur catalog vase
    const r2 = await request(app)
      .post('/api/saathi/chat')
      .send({ productId: 'rj-blue-pottery-01', message: 'What is the product price?', sessionId: sessionA });
    expect(r2.status).toBe(200);
    expect(r2.body.previousContextCleared).toBe(true);
    expect(r2.body.product.id).toBe('rj-blue-pottery-01');
    expect(r2.body.response).toContain('3,400');
    expect(r2.body.response).not.toContain('Sambalpuri');

    // Step 4: Session A switches back to Odisha
    const r3 = await request(app)
      .post('/api/saathi/chat')
      .send({ productId: 'demo-sambalpuri', message: 'What is its cultural significance?', sessionId: sessionA });
    expect(r3.status).toBe(200);
    expect(r3.body.previousContextCleared).toBe(true);
    expect(r3.body.product.state).toBe('Odisha');
    expect(r3.body.response).toContain('Sambalpuri');
    expect(r3.body.response).not.toContain('3,400');
  });

  test('10, 11, 12 & 13. Offline fallback disclosure and complete retrieval failure handling', async () => {
    const { resolveProductContext } = require('../services/saathiService');

    const offlineCtx = await resolveProductContext({ productId: 'rj-blue-pottery-01' }, { forceOffline: true });
    expect(offlineCtx.found).toBe(true);
    expect(offlineCtx.isOfflineFallback).toBe(true);
    expect(offlineCtx.product.price).toBe(3400);

    const failedCtx = await resolveProductContext(
      { productId: 'rj-blue-pottery-01' },
      {
        forceOffline: true,
        productsLoader: () => { throw new Error('Disk read failed'); }
      }
    );
    expect(failedCtx.found).toBe(false);
    expect(failedCtx.errorCode).toBe('RETRIEVAL_UNAVAILABLE');
  });

  test('14, 15, 16, 17 & 18. Simulator demo disclosure, illustrative 70% estimate, no payment claim, no fake scores', async () => {
    const res = await request(app)
      .post('/api/saathi/chat')
      .send({
        productId: 'demo-jaipur',
        message: 'How much could the artisan receive?',
        sessionId: 'test-session-demo'
      });

    expect(res.status).toBe(200);
    expect(res.body.isDemo).toBe(true);
    expect(res.body.product.price).toBe(24800);
    expect(res.body.artisanEstimate.isEstimate).toBe(true);
    expect(res.body.artisanEstimate.amount).toBe(17360);
    expect(res.body.artisanEstimate.paymentStatus).toBe('UNVERIFIED_ESTIMATE');
    expect(res.body.response.toLowerCase()).toContain('estimate');
    expect(res.body.response.toLowerCase()).not.toContain('has been transferred');
    expect(res.body.response.toLowerCase()).not.toContain('credited directly');
    expect(JSON.stringify(res.body)).not.toContain('vectorRetrievalScores');
    expect(JSON.stringify(res.body)).not.toContain('0.984');
  });

  test('saathi.html removes misleading simulated metrics and includes AbortController protection', () => {
    const saathiHtml = fs.readFileSync(path.join(ROOT, 'saathi.html'), 'utf8');
    expect(saathiHtml).not.toContain('0.984 sim');
    expect(saathiHtml).not.toContain('0 Hallucination');
    expect(saathiHtml).not.toContain('Hybrid Vector Retrieval');
    expect(saathiHtml).toContain('AbortController');
  });
});
