/**
 * ============================================================================
 * FILE: backend/routes/shipping.js
 * MODULE: India Post Speed Post Logistics Router
 * PROJECT: Parampara — Sovereign Indian Heritage & GI Craft Marketplace
 * ============================================================================
 * 
 * PURPOSE:
 * Calculates domestic shipping charges across 19,000+ PIN codes and tracks Speed Post consignment status.
 * 
 * KEY RESPONSIBILITIES & CAPABILITIES:
 * - POST /api/shipping/calculate: Computes zonal freight cost based on parcel weight slabs and postal PIN codes
 * - GET /api/shipping/track/:awb: Returns live tracking timeline milestones for a given 13-character AWB
 * - Validates 6-digit Indian PIN codes against domestic postal circles
 * 
 * HOW TO EXPLAIN THIS FILE IN AN INTERVIEW / VIVA:
 * "This route handles shipping logistics. It computes India Post Speed Post charges based on weight slabs and destination zones, and simulates live AWB tracking milestones."
 * ============================================================================
 */

const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const Order = require('../models/Order');
const User = require('../models/User');
const shippingService = require('../services/shippingService');
const shippingPolicy = require('../services/shippingPolicy');

// In-memory fallback tracking store for offline testing
const inMemoryShipments = new Map();

const STRICT_OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;
const VALID_AWB_OR_REF_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{4,47}$/;
const TRACKING_ORDER_PROJECTION = '_id user awb courierPartner orderStatus pickupDetails shippingTimeline shippingAddress.city shippingAddress.state shippingAddress.postalCode shippingAddress.fullName shippingAddress.email';

function isStrictObjectId(value) {
  return typeof value === 'string' && STRICT_OBJECT_ID_RE.test(value) && mongoose.Types.ObjectId.isValid(value);
}

function isValidTrackingCode(value) {
  return typeof value === 'string' && VALID_AWB_OR_REF_RE.test(value);
}

async function resolveOptionalAuthContext(req) {
  const authHeader = req.headers && req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { hasHeader: false, authenticated: false, userId: null, email: null, role: null };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return { hasHeader: true, authenticated: false, userId: null, email: null, role: null };
  }
  try {
    const secret = process.env.JWT_SECRET || 'parampara_secret_key_2026';
    const decoded = jwt.verify(token, secret);
    const userId = decoded && decoded.id ? String(decoded.id) : null;
    let email = decoded && decoded.email ? String(decoded.email) : null;
    let role = decoded && decoded.role ? String(decoded.role) : 'user';

    if (userId && mongoose.connection.readyState === 1 && isStrictObjectId(userId)) {
      try {
        const dbUser = await User.findById(userId).select('_id email role').lean();
        if (dbUser) {
          email = dbUser.email || email;
          role = dbUser.role || role;
        }
      } catch (_) {}
    }

    return { hasHeader: true, authenticated: Boolean(userId), userId, email, role };
  } catch (_) {
    return { hasHeader: true, authenticated: false, userId: null, email: null, role: null };
  }
}

function isOwnedByRegisteredUser(order) {
  if (!order || !order.user) return false;
  const uid = String(order.user).trim();
  return Boolean(uid && uid !== 'guest-collector-session' && uid !== 'demo-collector-id');
}

function isAuthorizedForOrder(order, authCtx) {
  if (!authCtx || !authCtx.authenticated) return false;
  if (authCtx.role === 'admin' || authCtx.role === 'artisan') return true;
  if (order.user && authCtx.userId && String(order.user) === String(authCtx.userId)) return true;
  if (
    authCtx.email &&
    order.shippingAddress &&
    order.shippingAddress.email &&
    String(order.shippingAddress.email).toLowerCase() === String(authCtx.email).toLowerCase()
  ) {
    return true;
  }
  return false;
}

function sanitizeTrackingData(trackingData, includeRecipientName) {
  if (!trackingData || typeof trackingData !== 'object') return trackingData;
  if (!includeRecipientName && trackingData.destination && typeof trackingData.destination === 'object') {
    const { fullName, ...publicDestination } = trackingData.destination;
    return {
      ...trackingData,
      destination: publicDestination
    };
  }
  return trackingData;
}

/**
 * @desc    Return authoritative shared shipping policy configuration & delivery zones
 * @route   GET /api/shipping/policy
 * @access  Public
 */
router.get('/policy', (req, res) => {
  res.json(shippingPolicy.getPolicySummary());
});

/**
 * @desc    Calculate live shipping rates and delivery estimates by postal PIN code
 * @route   POST /api/shipping/calculate-rates
 * @access  Public
 */
router.post('/calculate-rates', (req, res) => {
  try {
    const {
      deliveryPincode,
      pickupPincode = '302001',
      weightGrams = 850,
      isCod = false,
      craftValue,
      discountAmount,
      promoCode
    } = req.body || {};

    if (!deliveryPincode) {
      return res.status(400).json({ success: false, message: 'Delivery PIN code is required.' });
    }

    const rates = shippingService.calculateShippingRates({
      deliveryPincode,
      pickupPincode,
      weightGrams,
      isCod: Boolean(isCod),
      craftValue,
      discountAmount,
      promoCode
    });

    res.json(rates);
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

/**
 * @desc    Lookup Indian PIN Code details (City, State, Zone)
 * @route   GET /api/shipping/pincode/:pincode
 * @access  Public
 */
router.get('/pincode/:pincode', (req, res) => {
  const result = shippingService.resolvePincode(req.params.pincode);
  if (!result.valid) {
    return res.status(400).json({ success: false, message: result.message });
  }
  res.json({ success: true, data: result });
});

/**
 * @desc    Book shipment, generate AWB, and schedule automated artisan cluster pickup
 * @route   POST /api/shipping/create-shipment
 * @access  Public / Artisan Guild
 */
router.post('/create-shipment', async (req, res) => {
  try {
    const {
      orderId,
      pickupDetails = {},
      shippingAddress = {},
      orderItems = [],
      totalAmount = 5040,
      provider = 'India Post Speed Post',
      isCod = false
    } = req.body;

    if (!orderId) {
      return res.status(400).json({ success: false, message: 'Order ID is required to create a shipment.' });
    }

    // 1. Generate verified shipment with Courier engine
    const shipment = await shippingService.createShipmentAndPickup({
      orderId,
      pickupDetails,
      shippingAddress,
      orderItems,
      totalAmount,
      provider,
      isCod
    });

    // 2. Persist to MongoDB if connected
    let updatedOrder = null;
    if (mongoose.connection.readyState === 1 && mongoose.Types.ObjectId.isValid(orderId)) {
      try {
        updatedOrder = await Order.findByIdAndUpdate(
          orderId,
          {
            awb: shipment.awb,
            courierPartner: shipment.courierPartner,
            trackingUrl: shipment.trackingUrl,
            orderStatus: 'Dispatched',
            pickupDetails: shipment.pickupDetails,
            shippingTimeline: shipment.shippingTimeline
          },
          { returnDocument: 'after' }
        );
      } catch (dbErr) {
        console.warn('DB update notice for shipment:', dbErr.message);
      }
    }

    // In-memory caching for resilience
    inMemoryShipments.set(shipment.awb, shipment);
    inMemoryShipments.set(orderId, shipment);

    res.status(201).json({
      success: true,
      message: shipment.message,
      shipment,
      order: updatedOrder || { _id: orderId, orderStatus: 'Dispatched', awb: shipment.awb }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Shipment booking failed: ' + error.message });
  }
});

/**
 * @desc    Reject missing tracking identifier explicitly
 * @route   GET /api/shipping/track
 * @access  Public
 */
router.get('/track', (req, res) => {
  return res.status(400).json({
    success: false,
    message: 'Tracking identifier (AWB or Order ID) is required.'
  });
});

/**
 * @desc    Track shipment by AWB or Order ID
 * @route   GET /api/shipping/track/:awb
 * @access  Public (AWB with PII redaction) / Authenticated Owner (Order ObjectId)
 */
router.get('/track/:awb', async (req, res) => {
  try {
    const queryId = typeof req.params.awb === 'string' ? req.params.awb.trim() : '';
    if (!queryId) {
      return res.status(400).json({
        success: false,
        message: 'Tracking identifier (AWB or Order ID) is required.'
      });
    }

    const isObjectIdLookup = isStrictObjectId(queryId);
    const isAwbLookup = !isObjectIdLookup && isValidTrackingCode(queryId);

    if (!isObjectIdLookup && !isAwbLookup) {
      return res.status(400).json({
        success: false,
        message: 'Invalid tracking identifier format. Provide a valid AWB code or 24-character Order ID.'
      });
    }

    const authCtx = await resolveOptionalAuthContext(req);
    if (authCtx.hasHeader && !authCtx.authenticated) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired authorization token.'
      });
    }

    let foundOrder = null;

    if (mongoose.connection.readyState === 1) {
      try {
        if (isObjectIdLookup) {
          // Strict 24-hex ObjectId lookup — never passes non-ObjectId strings into _id
          foundOrder = await Order.findById(queryId)
            .select(TRACKING_ORDER_PROJECTION)
            .lean();
        } else {
          // Ordinary AWB tracking number — query strictly on indexed { awb } field
          foundOrder = await Order.findOne({ awb: queryId })
            .select(TRACKING_ORDER_PROJECTION)
            .lean();
        }
      } catch (dbErr) {
        if (process.env.NODE_ENV !== 'test') {
          console.error('Shipping tracking database lookup error:', dbErr.message);
        }
        return res.status(503).json({
          success: false,
          message: 'Shipment tracking service is temporarily unavailable. Please try again shortly.'
        });
      }
    }

    if (foundOrder) {
      const ownedByUser = isOwnedByRegisteredUser(foundOrder);
      const isOwner = ownedByUser ? isAuthorizedForOrder(foundOrder, authCtx) : authCtx.authenticated;

      if (ownedByUser) {
        if (isObjectIdLookup && !authCtx.authenticated) {
          return res.status(401).json({
            success: false,
            message: 'Authentication required to track this order by Order ID.'
          });
        }
        if ((isObjectIdLookup || authCtx.authenticated) && !isOwner) {
          return res.status(403).json({
            success: false,
            message: 'Not authorized to access tracking details for this order.'
          });
        }
      }

      const trackingData = sanitizeTrackingData(
        shippingService.getTrackingDetails(queryId, foundOrder),
        Boolean(isOwner)
      );
      return res.json({ success: true, data: trackingData });
    }

    if (inMemoryShipments.has(queryId)) {
      const cached = inMemoryShipments.get(queryId);
      const trackingData = sanitizeTrackingData(
        shippingService.getTrackingDetails(queryId, {
          _id: cached.orderId,
          awb: cached.awb,
          courierPartner: cached.courierPartner,
          orderStatus: 'Dispatched',
          pickupDetails: cached.pickupDetails,
          shippingTimeline: cached.shippingTimeline,
          shippingAddress: cached.deliveryDetails
        }),
        false
      );
      return res.json({ success: true, data: trackingData });
    }

    return res.status(404).json({
      success: false,
      message: 'No shipment found for the provided tracking identifier.'
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Tracking lookup failed: ' + error.message });
  }
});

/**
 * @desc    Courier Tracking Webhook (Shiprocket / India Post)
 * @route   POST /api/shipping/webhook
 * @access  Public (Webhook verified)
 */
router.post('/webhook', async (req, res) => {
  try {
    const result = shippingService.handleCourierWebhook(req.body);
    const { awb, orderStage, timelineEvent } = result;

    if (awb && mongoose.connection.readyState === 1) {
      try {
        await Order.findOneAndUpdate(
          { awb },
          {
            orderStatus: orderStage,
            $push: { shippingTimeline: timelineEvent }
          }
        );
      } catch (dbErr) {
        console.warn('Webhook order update notice:', dbErr.message);
      }
    }

    if (awb && inMemoryShipments.has(awb)) {
      const cached = inMemoryShipments.get(awb);
      cached.shippingTimeline = cached.shippingTimeline || [];
      cached.shippingTimeline.push(timelineEvent);
      inMemoryShipments.set(awb, cached);
    }

    res.json({
      success: true,
      message: `Courier webhook processed for AWB: ${awb}`,
      orderStage
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Courier webhook processing error: ' + error.message });
  }
});

module.exports = router;

