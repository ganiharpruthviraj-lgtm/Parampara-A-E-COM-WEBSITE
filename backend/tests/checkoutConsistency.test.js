const request = require('supertest');
const app = require('../app');
const Product = require('../models/Product');
const Order = require('../models/Order');
const { connectTestDB, closeTestDB, clearTestDB } = require('./setup');
const shippingPolicy = require('../services/shippingPolicy');

describe('Step 19 — Demo Checkout Pricing, Discount, Tax & Artisan Share Consistency', () => {
  describe('Shared Authoritative Quote Service (shippingPolicy.calculateOrderQuote)', () => {
    test('₹3,400 product without discount: merchandise = ₹3,400, GST = ₹0, total = ₹3,400, artisanShare = ₹2,380', () => {
      const q = shippingPolicy.calculateOrderQuote({
        items: [{ price: 3400, qty: 1 }],
        transitTier: 'standard',
        packaging: 'none',
        isCod: false
      });
      expect(q.grossSubtotal).toBe(3400);
      expect(q.discountAmount).toBe(0);
      expect(q.eligibleSubtotal).toBe(3400);
      expect(q.taxPrice).toBe(0);
      expect(q.transitFee).toBe(0);
      expect(q.totalPayable).toBe(3400);
      expect(q.artisanShare).toBe(2380);
    });

    test('₹3,400 product with HERITAGE10: discount = ₹340, merchandise = ₹3,060, GST = ₹0, total = ₹3,060, artisanShare = ₹2,142', () => {
      const q = shippingPolicy.calculateOrderQuote({
        items: [{ price: 3400, qty: 1 }],
        promoCode: 'HERITAGE10',
        transitTier: 'standard',
        packaging: 'none',
        isCod: false
      });
      expect(q.discountAmount).toBe(340);
      expect(q.eligibleSubtotal).toBe(3060);
      expect(q.taxPrice).toBe(0);
      expect(q.transitFee).toBe(0);
      expect(q.totalPayable).toBe(3060);
      expect(q.artisanShare).toBe(2142);
    });

    test('₹2,100 product with HERITAGE10: discount = ₹210, merchandise = ₹1,890, shipping = ₹149, total = ₹2,039, artisanShare = ₹1,323', () => {
      const q = shippingPolicy.calculateOrderQuote({
        items: [{ price: 2100, qty: 1 }],
        promoCode: 'HERITAGE10',
        transitTier: 'standard',
        packaging: 'none',
        isCod: false
      });
      expect(q.discountAmount).toBe(210);
      expect(q.eligibleSubtotal).toBe(1890);
      expect(q.isFreeStandard).toBe(false);
      expect(q.transitFee).toBe(149);
      expect(q.taxPrice).toBe(0);
      expect(q.totalPayable).toBe(2039);
      expect(q.artisanShare).toBe(1323);
    });
  });

  describe('Server-Side Authoritative Order & Payout Validation (/api/orders)', () => {
    let prod2100;

    beforeAll(async () => {
      await connectTestDB();
    });

    beforeEach(async () => {
      await clearTestDB();
      prod2100 = await Product.create({
        name: 'Sawantwadi Lacquered Wooden Toy & Fruit Set',
        state: 'Maharashtra',
        category: 'Wooden Craft & Toys',
        craft: 'Sawantwadi Craft',
        artisan: 'Sawantwadi Artisans',
        price: 2100,
        inStock: true,
        imageUrl: 'assets/products/heritage_craft_placeholder.svg',
        description: 'Traditional lacquered wooden toy set.'
      });
    });

    afterAll(async () => {
      await clearTestDB();
      await closeTestDB();
    });

    test('POST /api/orders enforces demo pricing (tax=0), HERITAGE10, shipping=149, total=2039, and ignores client payout override', async () => {
      const res = await request(app)
        .post('/api/orders')
        .send({
          orderItems: [{
            product: String(prod2100._id),
            name: prod2100.name,
            qty: 1,
            price: 1, // spoofed price
            artisanPayoutAmount: 99999 // spoofed payout override
          }],
          shippingAddress: {
            fullName: 'Test Collector',
            address: '12 Heritage Lane',
            city: 'Pune',
            state: 'Maharashtra',
            postalCode: '411001',
            country: 'India',
            phone: '+919876543210'
          },
          paymentMethod: 'YouPI',
          promoCode: 'HERITAGE10',
          taxPrice: 500 // client-supplied tax must be ignored in demo mode
        });

      expect(res.status).toBe(201);
      const created = res.body.data || res.body.order || res.body;
      expect(created.itemsPrice).toBe(2100);
      expect(created.discountPrice).toBe(210);
      expect(created.shippingPrice).toBe(149);
      expect(created.taxPrice).toBe(0);
      expect(created.totalPrice).toBe(2039);
      expect(created.artisanSupportContribution).toBe(1323);
      expect(created.orderItems[0].artisanPayoutAmount).toBe(1323);
    });

    test('POST /api/orders/:id/payout refuses arbitrary 3360 fallback when order has no positive eligible amount', async () => {
      const zeroOrder = await Order.create({
        user: 'guest-collector-session',
        orderItems: [{
          name: 'Zero Demo Item',
          qty: 1,
          price: 0,
          artisanPayoutAmount: 0,
          image: 'assets/products/heritage_craft_placeholder.svg',
          product: prod2100._id
        }],
        shippingAddress: {
          fullName: 'Test',
          address: 'Test',
          city: 'Pune',
          state: 'Maharashtra',
          postalCode: '411001',
          country: 'India',
          phone: '9876543210'
        },
        paymentMethod: 'YouPI',
        itemsPrice: 0,
        discountPrice: 0,
        totalPrice: 0,
        artisanSupportContribution: 0
      });

      const res = await request(app)
        .post(`/api/orders/${zeroOrder._id}/payout`)
        .send({});
      expect(res.status).toBe(400);
    });
  });
});
