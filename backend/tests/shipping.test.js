/**
 * ============================================================================
 * FILE: backend/tests/shipping.test.js
 * MODULE: Shipping & Logistics Automated Test Suite
 * PROJECT: Parampara — Sovereign Indian Heritage & GI Craft Marketplace
 * ============================================================================
 * 
 * PURPOSE:
 * Automated test suite verifying India Post Speed Post rate calculation, 6-digit PIN code serviceability, and AWB generation.
 * 
 * KEY RESPONSIBILITIES & CAPABILITIES:
 * - Tests domestic weight slab freight calculation across Local, State, and National zones
 * - Validates 6-digit Indian PIN code format enforcement
 * - Tests AWB tracking milestone progression for dispatched consignments
 * 
 * HOW TO EXPLAIN THIS FILE IN AN INTERVIEW / VIVA:
 * "This test suite checks our shipping service, ensuring India Post weight-distance freight calculations and AWB tracking operate accurately."
 * ============================================================================
 */

const request = require('supertest');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const app = require('../app');
const Order = require('../models/Order');
const User = require('../models/User');
const { connectTestDB, closeTestDB, clearTestDB } = require('./setup');

beforeAll(async () => {
  await connectTestDB();
});

afterEach(async () => {
  await clearTestDB();
});

afterAll(async () => {
  await closeTestDB();
});

describe('Shipping & Logistics API Engine (India Post & Shiprocket)', () => {
  const sampleOrderPayload = {
    orderItems: [
      {
        name: 'Authentic Jaipur Blue Pottery Royal Vase',
        qty: 1,
        price: 3400,
        giNumber: 'GI/42/RAJ/POTTERY',
        artisanName: 'Gopal Saini (Shilp Guru)',
        artisanPayoutAmount: 2380,
        product: 'rj-blue-pottery-01'
      }
    ],
    shippingAddress: {
      fullName: 'Aarav Mehta',
      address: 'Heritage Heights, Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560038',
      country: 'India',
      phone: '9876543210'
    },
    paymentMethod: 'Razorpay UPI',
    itemsPrice: 3400,
    shippingPrice: 0,
    taxPrice: 240,
    totalPrice: 3640
  };

  describe('POST /api/shipping/calculate-rates', () => {
    it('should calculate shipping rates and postal transit time for standard PIN code', async () => {
      const res = await request(app)
        .post('/api/shipping/calculate-rates')
        .send({
          deliveryPincode: '560038',
          pickupPincode: '302001',
          weightGrams: 850,
          craftValue: 4800
        });

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.serviceable).toBe(true);
      expect(res.body.destination.state).toBe('Karnataka');
      expect(Array.isArray(res.body.courierOptions)).toBe(true);
      expect(res.body.courierOptions.length).toBeGreaterThanOrEqual(2);

      const standard = res.body.courierOptions.find(c => c.id === 'standard');
      expect(standard).toBeDefined();
      expect(standard.name).toMatch(/India Post Speed Post/i);
      expect(standard.rate).toBe(0); // Free for orders >= 2000

      const express = res.body.courierOptions.find(c => c.id === 'express');
      expect(express).toBeDefined();
      expect(express.rate).toBe(299);
    });

    it('should handle special remote Himalayan / Northeast postal zones', async () => {
      const res = await request(app)
        .post('/api/shipping/calculate-rates')
        .send({
          deliveryPincode: '175131', // Kullu, Himachal Pradesh
          craftValue: 3500
        });

      expect(res.statusCode).toBe(200);
      expect(res.body.destination.zone).toMatch(/Special Remote/i);
      expect(res.body.courierOptions[0].coverage).toMatch(/100% PIN Code Reach/i);
    });

    it('should reject invalid PIN code formats', async () => {
      const res = await request(app)
        .post('/api/shipping/calculate-rates')
        .send({
          deliveryPincode: '123' // Invalid length
        });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/6 numeric digits/i);
    });
  });

  describe('GET /api/shipping/pincode/:pincode', () => {
    it('should resolve Indian postal details by PIN code', async () => {
      const res = await request(app).get('/api/shipping/pincode/110001');

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.city).toBe('New Delhi');
      expect(res.body.data.state).toBe('Delhi');
      expect(res.body.data.zone).toBe('North');
    });

    it('should return 400 for malformed PIN code', async () => {
      const res = await request(app).get('/api/shipping/pincode/ABC');
      expect(res.statusCode).toBe(400);
    });
  });

  describe('POST /api/shipping/create-shipment', () => {
    it('should generate official AWB code and schedule automated artisan cluster pickup', async () => {
      // 1. Create order
      const createRes = await request(app)
        .post('/api/orders')
        .send(sampleOrderPayload);

      const orderId = createRes.body.data._id;

      // 2. Book shipment
      const res = await request(app)
        .post('/api/shipping/create-shipment')
        .send({
          orderId,
          provider: 'India Post Speed Post',
          pickupDetails: {
            clusterLocation: 'Jaipur Blue Pottery Craft Guild, Rajasthan',
            artisanName: 'Gopal Saini (Shilp Guru)'
          },
          shippingAddress: sampleOrderPayload.shippingAddress,
          totalAmount: 5040
        });

      expect(res.statusCode).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.shipment).toHaveProperty('awb');
      expect(res.body.shipment.awb).toMatch(/^IP\d+IN$/); // India Post AWB format
      expect(res.body.shipment.pickupDetails).toHaveProperty('pickupToken');
      expect(res.body.shipment.pickupDetails.status).toBe('Scheduled');
      expect(Array.isArray(res.body.shipment.shippingTimeline)).toBe(true);
    });
  });

  describe('GET /api/shipping/track/:awb', () => {
    it('should return complete tracking timeline for an AWB or Order ID', async () => {
      // 1. Create and dispatch order
      const createRes = await request(app)
        .post('/api/orders')
        .send(sampleOrderPayload);

      const orderId = createRes.body.data._id;

      const shipRes = await request(app)
        .post(`/api/orders/${orderId}/dispatch`)
        .send({
          provider: 'India Post Speed Post',
          clusterLocation: 'Jaipur Craft Hub'
        });

      const awb = shipRes.body.shipment.awb;

      // 2. Track via public tracking endpoint
      const trackRes = await request(app).get(`/api/shipping/track/${awb}`);

      expect(trackRes.statusCode).toBe(200);
      expect(trackRes.body.success).toBe(true);
      expect(trackRes.body.data.awb).toBe(awb);
      expect(trackRes.body.data.courierPartner).toMatch(/India Post/i);
      expect(Array.isArray(trackRes.body.data.timeline)).toBe(true);
      expect(trackRes.body.data.timeline.length).toBeGreaterThanOrEqual(3);
    });

    it('should query MongoDB directly by { awb } without CastError for ordinary AWB numbers and redact recipient PII publicly', async () => {
      const persistedAwb = 'IP881234567IN';
      const savedOrder = await Order.create({
        user: 'guest-collector-session',
        orderItems: sampleOrderPayload.orderItems.map(item => ({
          name: item.name,
          qty: item.qty,
          price: item.price,
          artisanPayoutAmount: item.artisanPayoutAmount
        })),
        shippingAddress: {
          fullName: 'Meera Nair',
          address: '42 Heritage Courtyard',
          city: 'Mysuru',
          state: 'Karnataka',
          postalCode: '570001',
          country: 'India',
          phone: '9876500001'
        },
        paymentMethod: 'COD',
        totalPrice: 3400,
        awb: persistedAwb,
        courierPartner: 'India Post Speed Post',
        orderStatus: 'Dispatched',
        pickupDetails: { clusterLocation: 'Channapatna Toy Guild, Karnataka' },
        shippingTimeline: [
          {
            status: 'Dispatched from Hub',
            location: 'Bengaluru NSH',
            timestamp: new Date(),
            details: 'Consignment scanned and loaded for Mysuru delivery.'
          }
        ]
      });

      const findOneSpy = jest.spyOn(Order, 'findOne');
      const findByIdSpy = jest.spyOn(Order, 'findById');

      const res = await request(app).get(`/api/shipping/track/${persistedAwb}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.awb).toBe(persistedAwb);
      expect(String(res.body.data.orderId)).toBe(String(savedOrder._id));
      expect(res.body.data.origin.cluster).toBe('Channapatna Toy Guild, Karnataka');
      expect(res.body.data.destination.city).toBe('Mysuru');
      expect(res.body.data.destination.state).toBe('Karnataka');
      expect(res.body.data.destination.pincode).toBe('570001');
      // Public unauthenticated AWB tracking must not leak recipient fullName
      expect(res.body.data.destination.fullName).toBeUndefined();
      // Verify conditional query used { awb } and never attempted ObjectId lookup
      expect(findByIdSpy).not.toHaveBeenCalled();
      expect(findOneSpy).toHaveBeenCalledWith({ awb: persistedAwb });

      findOneSpy.mockRestore();
      findByIdSpy.mockRestore();
    });

    it('should track an authenticated owner order by valid MongoDB ObjectId', async () => {
      const secret = process.env.JWT_SECRET || 'parampara_secret_key_2026';
      const owner = await User.create({
        name: 'Ananya Rao',
        email: 'ananya.track@example.com',
        password: 'Password@123'
      });
      const ownerToken = jwt.sign({ id: owner._id, email: owner.email }, secret, { expiresIn: '1h' });

      const savedOrder = await Order.create({
        user: owner._id,
        orderItems: [{ name: 'Jaipur Blue Pottery Vase', qty: 1, price: 3400, artisanPayoutAmount: 2380 }],
        shippingAddress: {
          fullName: 'Ananya Rao',
          address: '10 Silk Road',
          city: 'Jaipur',
          state: 'Rajasthan',
          postalCode: '302001',
          country: 'India',
          phone: '9876500002',
          email: owner.email
        },
        paymentMethod: 'Razorpay UPI',
        totalPrice: 3400,
        awb: 'IP771234567IN',
        courierPartner: 'India Post Speed Post',
        orderStatus: 'Dispatched'
      });

      const res = await request(app)
        .get(`/api/shipping/track/${savedOrder._id}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(String(res.body.data.orderId)).toBe(String(savedOrder._id));
      expect(res.body.data.awb).toBe('IP771234567IN');
      expect(res.body.data.destination.fullName).toBe('Ananya Rao');
      expect(res.body.data.destination.city).toBe('Jaipur');
    });

    it('should return 404 for an unknown AWB tracking number', async () => {
      const res = await request(app).get('/api/shipping/track/IP999999999IN');
      expect(res.statusCode).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/no shipment found/i);
    });

    it('should return 400 for an invalid tracking identifier format', async () => {
      const res1 = await request(app).get('/api/shipping/track/ab');
      expect(res1.statusCode).toBe(400);
      expect(res1.body.success).toBe(false);
      expect(res1.body.message).toMatch(/invalid tracking identifier/i);

      const res2 = await request(app).get('/api/shipping/track/' + encodeURIComponent('$ne:null!'));
      expect(res2.statusCode).toBe(400);
      expect(res2.body.success).toBe(false);
    });

    it('should return 400 when tracking identifier is missing or whitespace', async () => {
      const resMissing = await request(app).get('/api/shipping/track');
      expect(resMissing.statusCode).toBe(400);
      expect(resMissing.body.success).toBe(false);
      expect(resMissing.body.message).toMatch(/required/i);

      const resBlank = await request(app).get('/api/shipping/track/%20%20%20');
      expect(resBlank.statusCode).toBe(400);
      expect(resBlank.body.success).toBe(false);
    });

    it('should block unauthorized order access for another user order (401 unauthenticated ObjectId, 403 wrong user)', async () => {
      const secret = process.env.JWT_SECRET || 'parampara_secret_key_2026';
      const owner = await User.create({
        name: 'Owner Collector',
        email: 'owner.track@example.com',
        password: 'Password@123'
      });
      const intruder = await User.create({
        name: 'Other Collector',
        email: 'intruder.track@example.com',
        password: 'Password@123'
      });
      const intruderToken = jwt.sign({ id: intruder._id, email: intruder.email }, secret, { expiresIn: '1h' });

      const privateOrder = await Order.create({
        user: owner._id,
        orderItems: [{ name: 'Bidriware Vase', qty: 1, price: 4200, artisanPayoutAmount: 2940 }],
        shippingAddress: {
          fullName: 'Owner Collector',
          address: 'Private Lane 1',
          city: 'Hyderabad',
          state: 'Telangana',
          postalCode: '500001',
          country: 'India',
          phone: '9876500003',
          email: owner.email
        },
        paymentMethod: 'COD',
        totalPrice: 4200,
        awb: 'IP661234567IN',
        orderStatus: 'Dispatched'
      });

      // Unauthenticated ObjectId lookup -> 401
      const unauthRes = await request(app).get(`/api/shipping/track/${privateOrder._id}`);
      expect(unauthRes.statusCode).toBe(401);
      expect(unauthRes.body.success).toBe(false);

      // Authenticated as different user (ObjectId) -> 403
      const forbiddenObjRes = await request(app)
        .get(`/api/shipping/track/${privateOrder._id}`)
        .set('Authorization', `Bearer ${intruderToken}`);
      expect(forbiddenObjRes.statusCode).toBe(403);
      expect(forbiddenObjRes.body.success).toBe(false);

      // Authenticated as different user (AWB) -> 403
      const forbiddenAwbRes = await request(app)
        .get(`/api/shipping/track/${privateOrder.awb}`)
        .set('Authorization', `Bearer ${intruderToken}`);
      expect(forbiddenAwbRes.statusCode).toBe(403);
      expect(forbiddenAwbRes.body.success).toBe(false);

      // Invalid Bearer token -> 401
      const badTokenRes = await request(app)
        .get(`/api/shipping/track/${privateOrder.awb}`)
        .set('Authorization', 'Bearer invalid.jwt.token');
      expect(badTokenRes.statusCode).toBe(401);
      expect(badTokenRes.body.success).toBe(false);
    });

    it('should return 503 cleanly on database errors instead of swallowing failures', async () => {
      const dbErrorSpy = jest.spyOn(Order, 'findOne').mockImplementationOnce(() => ({
        select: () => ({
          lean: () => Promise.reject(new Error('Simulated MongoDB topology failure'))
        })
      }));

      const res = await request(app).get('/api/shipping/track/IP551234567IN');

      expect(res.statusCode).toBe(503);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/temporarily unavailable/i);
      // Never leak internal error stack/details
      expect(res.body.message).not.toMatch(/topology failure/i);

      dbErrorSpy.mockRestore();
    });
  });

  describe('POST /api/shipping/webhook', () => {
    it('should receive and process courier milestone updates', async () => {
      const webhookPayload = {
        awb: 'IP849201938IN',
        current_status: 'IN_TRANSIT',
        location: 'National Sorting Hub, Delhi NSH',
        remarks: 'Item dispatched to destination delivery center'
      };

      const res = await request(app)
        .post('/api/shipping/webhook')
        .send(webhookPayload);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.orderStage).toBe('Dispatched');
    });

    it('should mark order stage as Delivered when final delivery event is received', async () => {
      const webhookPayload = {
        awb: 'IP849201938IN',
        current_status: 'DELIVERED',
        location: 'Indiranagar Sub-Post Office',
        remarks: 'Delivered to recipient with digital signature'
      };

      const res = await request(app)
        .post('/api/shipping/webhook')
        .send(webhookPayload);

      expect(res.statusCode).toBe(200);
      expect(res.body.orderStage).toBe('Delivered');
    });
  });

  describe('Order Workflow Dispatch Integration (POST /:id/dispatch & PUT /:id/status)', () => {
    it('should automatically generate AWB and schedule pickup when order transitions to Dispatched', async () => {
      const createRes = await request(app)
        .post('/api/orders')
        .send(sampleOrderPayload);

      const orderId = createRes.body.data._id;

      const res = await request(app)
        .put(`/api/orders/${orderId}/status`)
        .send({
          status: 'Dispatched',
          clusterLocation: 'Kullu Shawl Weavers Hub'
        });

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.order.orderStatus).toBe('Dispatched');
      expect(res.body.order).toHaveProperty('awb');
      expect(res.body.order.awb).toMatch(/^IP\d+IN$/);
    });
  });

});

