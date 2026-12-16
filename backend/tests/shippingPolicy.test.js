/**
 * ============================================================================
 * FILE: backend/tests/shippingPolicy.test.js
 * MODULE: Unified Shipping Policy & Server Validation Regression Suite (Step 06 / T08)
 * PROJECT: Parampara — Sovereign Indian Heritage & GI Craft Marketplace
 * ============================================================================
 */

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../app');
const { connectTestDB, closeTestDB, clearTestDB } = require('./setup');

describe('Step 06 — Unified Shipping Policy, Boundaries & Storefront Consistency (T08)', () => {
  beforeAll(async () => {
    await connectTestDB();
  });

  afterEach(async () => {
    await clearTestDB();
  });

  afterAll(async () => {
    await closeTestDB();
  });

  it('exposes shared UMD shippingPolicy.js with integer-paise boundary accuracy', () => {
    const policy = require('../services/shippingPolicy');
    expect(policy.FREE_SHIPPING_THRESHOLD_INR).toBe(2000);
    expect(policy.STANDARD_SHIPPING_FEE_INR).toBe(149);
    expect(policy.EXPRESS_SHIPPING_FEE_INR).toBe(299);
    expect(policy.WHITE_GLOVE_FEE_INR).toBe(450);
    expect(policy.RAW_SILK_BOX_FEE_INR).toBe(350);
    expect(policy.COD_SURCHARGE_INR).toBe(99);

    // Exact boundary matrix
    expect(policy.calculateStandardShipping({ subtotal: 0 })).toMatchObject({
      isEmptyCart: true,
      shippingFee: 0,
      isFree: false
    });
    expect(policy.calculateStandardShipping({ subtotal: 500 })).toMatchObject({ shippingFee: 149, isFree: false });
    expect(policy.calculateStandardShipping({ subtotal: 1999 })).toMatchObject({ shippingFee: 149, isFree: false });
    expect(policy.calculateStandardShipping({ subtotal: 1999.80 })).toMatchObject({ shippingFee: 149, isFree: false });
    expect(policy.calculateStandardShipping({ subtotal: 1999.99 })).toMatchObject({ shippingFee: 149, isFree: false });
    expect(policy.calculateStandardShipping({ subtotal: 2000 })).toMatchObject({ shippingFee: 0, isFree: true });
    expect(policy.calculateStandardShipping({ subtotal: 2000.01 })).toMatchObject({ shippingFee: 0, isFree: true });
    expect(policy.calculateStandardShipping({ subtotal: 2001 })).toMatchObject({ shippingFee: 0, isFree: true });
    expect(policy.calculateStandardShipping({ subtotal: 5000 })).toMatchObject({ shippingFee: 0, isFree: true });
  });

  it('handles discounts accurately in integer paise without rounding ₹1999.80 up to ₹2000', () => {
    const policy = require('../services/shippingPolicy');

    // ₹2100 with 10% discount -> ₹1890 -> ₹149 shipping
    const case2100 = policy.calculateOrderQuote({
      items: [{ name: 'Channapatna Set', price: 2100, qty: 1 }],
      promoCode: 'ARTISAN10',
      transitTier: 'standard'
    });
    expect(case2100.grossSubtotal).toBe(2100);
    expect(case2100.discountAmount).toBe(210);
    expect(case2100.eligibleSubtotal).toBe(1890);
    expect(case2100.transitFee).toBe(149);
    expect(case2100.totalPayable).toBe(2039);

    // ₹2222 with 10% discount -> ₹222.20 off -> ₹1999.80 -> MUST remain ₹149 shipping!
    const case2222 = policy.calculateOrderQuote({
      items: [{ name: 'Heritage Vase', price: 2222, qty: 1 }],
      promoCode: 'HERITAGE10',
      transitTier: 'standard'
    });
    expect(case2222.discountAmount).toBe(222.2);
    expect(case2222.eligibleSubtotal).toBe(1999.8);
    expect(case2222.transitFee).toBe(149);
    expect(case2222.isFreeStandard).toBe(false);
    expect(case2222.totalPayable).toBe(2148.8);

    // Multiple quantities crossing ₹2000 threshold
    const multiQty = policy.calculateOrderQuote({
      items: [{ name: 'Item A', price: 1000, qty: 2 }],
      transitTier: 'standard'
    });
    expect(multiQty.eligibleSubtotal).toBe(2000);
    expect(multiQty.transitFee).toBe(0);
    expect(multiQty.isFreeStandard).toBe(true);
  });

  it('keeps packaging (₹350), express (₹299), white-glove (₹450), and COD (₹99) separate from free-shipping eligibility', () => {
    const policy = require('../services/shippingPolicy');

    // ₹1800 + ₹350 packaging = ₹2150 total outlay, but eligible merchandise subtotal is still ₹1800 (< ₹2000) -> ₹149 transit!
    const withPackaging = policy.calculateOrderQuote({
      items: [{ name: 'Bidri Plate', price: 1800, qty: 1 }],
      transitTier: 'standard',
      packaging: 'silk_coffer'
    });
    expect(withPackaging.eligibleSubtotal).toBe(1800);
    expect(withPackaging.isFreeStandard).toBe(false);
    expect(withPackaging.transitFee).toBe(149);
    expect(withPackaging.packagingFee).toBe(350);
    expect(withPackaging.totalPayable).toBe(2299);

    // Removing packaging restores Lokta ₹0
    const withoutPackaging = policy.calculateOrderQuote({
      items: [{ name: 'Bidri Plate', price: 1800, qty: 1 }],
      transitTier: 'standard',
      packaging: 'lokta_paper'
    });
    expect(withoutPackaging.packagingFee).toBe(0);
    expect(withoutPackaging.transitFee).toBe(149);
    expect(withoutPackaging.totalPayable).toBe(1949);

    // Premium delivery NEVER becomes free even when merchandise >= ₹2000
    const expressOver2k = policy.calculateOrderQuote({
      items: [{ name: 'Blue Pottery Vase', price: 3400, qty: 1 }],
      transitTier: 'express'
    });
    expect(expressOver2k.isFreeStandard).toBe(true);
    expect(expressOver2k.transitFee).toBe(299);
    expect(expressOver2k.totalPayable).toBe(3699);

    const whiteGloveOver2k = policy.calculateOrderQuote({
      items: [{ name: 'Blue Pottery Vase', price: 3400, qty: 1 }],
      transitTier: 'white_glove',
      packaging: 'silk_coffer',
      isCod: true
    });
    expect(whiteGloveOver2k.transitFee).toBe(450);
    expect(whiteGloveOver2k.packagingFee).toBe(350);
    expect(whiteGloveOver2k.codFee).toBe(99);
    expect(whiteGloveOver2k.totalPayable).toBe(4299);
  });

  it('rejects negative, NaN, missing, or invalid inputs on /api/shipping/calculate-rates without falling back to ₹4800', async () => {
    // Missing craftValue must not fallback to 4800
    const missingRes = await request(app)
      .post('/api/shipping/calculate-rates')
      .send({ deliveryPincode: '560038' });
    expect(missingRes.statusCode).toBe(400);

    // Negative craftValue must be explicitly rejected (even though negative numbers are truthy in JS)
    const negRes = await request(app)
      .post('/api/shipping/calculate-rates')
      .send({ deliveryPincode: '560038', craftValue: -500 });
    expect(negRes.statusCode).toBe(400);

    // Invalid NaN discount rejected
    const badDiscRes = await request(app)
      .post('/api/shipping/calculate-rates')
      .send({ deliveryPincode: '560038', craftValue: 2500, discountAmount: -10 });
    expect(badDiscRes.statusCode).toBe(400);

    // Empty cart (craftValue = 0) handled cleanly without ₹4800 fallback -> ₹0 payable shipping
    const zeroRes = await request(app)
      .post('/api/shipping/calculate-rates')
      .send({ deliveryPincode: '560038', craftValue: 0 });
    expect(zeroRes.statusCode).toBe(200);
    const stdZero = zeroRes.body.courierOptions.find(c => c.id === 'standard');
    expect(stdZero.rate).toBe(0);
    expect(zeroRes.body.policySummary.isEmptyCart).toBe(true);

    // Boundary check at ₹1999.80 -> ₹149; ₹2000 -> ₹0; zone estimates preserved
    const res1999 = await request(app)
      .post('/api/shipping/calculate-rates')
      .send({ deliveryPincode: '560038', craftValue: 2222, discountAmount: 222.2 });
    expect(res1999.statusCode).toBe(200);
    expect(res1999.body.courierOptions.find(c => c.id === 'standard').rate).toBe(149);
    expect(res1999.body.courierOptions.find(c => c.id === 'standard').days).toBe('4–6 Business Days');
    expect(res1999.body.courierOptions.find(c => c.id === 'express').rate).toBe(299);
    expect(res1999.body.courierOptions.find(c => c.id === 'white_glove').rate).toBe(450);

    const intraCity = await request(app)
      .post('/api/shipping/calculate-rates')
      .send({ deliveryPincode: '302005', pickupPincode: '302001', craftValue: 2000 });
    expect(intraCity.statusCode).toBe(200);
    expect(intraCity.body.courierOptions.find(c => c.id === 'standard').rate).toBe(0);
    expect(intraCity.body.courierOptions.find(c => c.id === 'standard').days).toBe('2–4 Business Days');

    const remoteRes = await request(app)
      .post('/api/shipping/calculate-rates')
      .send({ deliveryPincode: '175131', craftValue: 2000 });
    expect(remoteRes.statusCode).toBe(200);
    expect(remoteRes.body.courierOptions.find(c => c.id === 'standard').days).toBe('6–8 Business Days');
  });

  it('enforces authoritative server-side shipping & total validation on POST /api/orders', async () => {
    // 1. Client tries to spoof free shipping (shippingPrice: 0) on a ₹950 order -> 409 mismatch with authoritativeQuote
    const spoofRes = await request(app)
      .post('/api/orders')
      .send({
        orderItems: [{ name: 'Channapatna Wooden Stacking Dolls & Figures', qty: 1, price: 950, product: 'ka-channapatna-02' }],
        shippingAddress: {
          fullName: 'Asha Rao',
          address: '42 MG Road',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560001',
          phone: '9876543210'
        },
        shippingPrice: 0,
        totalPrice: 950,
        transitTier: 'standard'
      });
    expect(spoofRes.statusCode).toBe(409);
    expect(spoofRes.body.authoritativeQuote).toBeDefined();
    expect(spoofRes.body.authoritativeQuote.transitFee).toBe(149);
    expect(spoofRes.body.authoritativeQuote.totalPayable).toBe(1099);

    // 2. Client omits shippingPrice -> server calculates authoritative ₹149 shipping
    const serverAuthRes = await request(app)
      .post('/api/orders')
      .send({
        orderItems: [{ name: 'Channapatna Wooden Stacking Dolls & Figures', qty: 1, price: 950, product: 'ka-channapatna-02' }],
        shippingAddress: {
          fullName: 'Asha Rao',
          address: '42 MG Road',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560001',
          phone: '9876543210'
        },
        transitTier: 'standard'
      });
    expect(serverAuthRes.statusCode).toBe(201);
    expect(serverAuthRes.body.data.shippingPrice).toBe(149);
    expect(serverAuthRes.body.data.totalPrice).toBe(1099);

    // 3. Invalid negative item qty or negative discount rejected cleanly
    const badQtyRes = await request(app)
      .post('/api/orders')
      .send({
        orderItems: [{ name: 'Brass Diya', qty: -2, price: 500 }],
        shippingAddress: {
          fullName: 'Asha Rao',
          address: '42 MG Road',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560001',
          phone: '9876543210'
        }
      });
    expect(badQtyRes.statusCode).toBe(400);
  });

  it('synchronizes Mitra chatbot and all storefront surfaces on ₹2,000 threshold & ₹149 standard fee', async () => {
    const policyRes = await request(app).get('/api/shipping/policy');
    expect(policyRes.statusCode).toBe(200);
    expect(policyRes.body.freeShippingThreshold).toBe(2000);
    expect(policyRes.body.standardShippingFee).toBe(149);

    const chatFaq = await request(app)
      .post('/api/chat')
      .send({ message: 'What is your shipping policy?', sessionId: 'ship-audit-1' });
    expect(chatFaq.statusCode).toBe(200);
    expect(chatFaq.body.reply).toMatch(/2,000|2000/);
    expect(chatFaq.body.reply).toMatch(/149/);
    expect(chatFaq.body.reply).not.toMatch(/1,999|₹99 flat delivery/);

    const chatBagUnder = await request(app)
      .post('/api/chat')
      .send({
        message: 'What is in my bag?',
        cart: [{ name: 'Channapatna Dolls', price: 950, qty: 1 }],
        sessionId: 'ship-audit-2'
      });
    expect(chatBagUnder.statusCode).toBe(200);
    expect(chatBagUnder.body.reply).toMatch(/149/);
    expect(chatBagUnder.body.reply).toMatch(/2,000|2000/);

    const homeHtml = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf-8');
    const supportHtml = fs.readFileSync(path.join(__dirname, '../../support.html'), 'utf-8');
    const cartHtml = fs.readFileSync(path.join(__dirname, '../../cart.html'), 'utf-8');
    const checkoutHtml = fs.readFileSync(path.join(__dirname, '../../checkout.html'), 'utf-8');
    const checkoutJs = fs.readFileSync(path.join(__dirname, '../../js/checkout.js'), 'utf-8');
    const widgetJs = fs.readFileSync(path.join(__dirname, '../../js/widget.js'), 'utf-8');

    expect(homeHtml).not.toMatch(/Free Shipping Over ₹999/i);
    expect(homeHtml).toMatch(/2,000/);
    expect(supportHtml).not.toMatch(/above ₹1,999.*flat ₹150/i);
    expect(supportHtml).toMatch(/149/);
    expect(supportHtml).toMatch(/2,000/);
    expect(cartHtml).not.toMatch(/Free Express Delivery/i);
    expect(cartHtml).toMatch(/shippingPolicy\.js/);
    expect(checkoutHtml).not.toMatch(/over ₹1,999/i);
    expect(checkoutHtml).toMatch(/shippingPolicy\.js/);
    expect(checkoutJs).not.toMatch(/\|\|\s*21600/);
    expect(widgetJs).not.toMatch(/5–7 business days via BlueDart Insured Handoff \(FREE\)/i);
    expect(widgetJs).toMatch(/149/);
  });
});
