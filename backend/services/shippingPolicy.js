/**
 * ============================================================================
 * FILE: backend/services/shippingPolicy.js
 * MODULE: Shared Authoritative Shipping Policy Engine (UMD)
 * PROJECT: Parampara — Sovereign Indian Heritage & GI Craft Marketplace
 * ============================================================================
 *
 * PURPOSE:
 * Single source of truth for shipping fees, free-shipping thresholds,
 * zone delivery estimates, optional packaging, COD surcharges, and promo rates
 * across Express backend routes, Mitra chatbot, and storefront pages.
 *
 * KEY RULES (PAISE INTEGER ARITHMETIC):
 * - Merchandise subtotal (< ₹2,000) -> ₹149 Standard Delivery (India Post Speed Post)
 * - Merchandise subtotal (>= ₹2,000) -> FREE Standard Delivery
 * - Eligibility is computed AFTER valid merchandise discounts, strictly excluding
 *   packaging, GST, COD charges, and delivery fees.
 * - ₹1,999.80 (199980 paise) < ₹2,000.00 (200000 paise) -> ₹149 shipping (never rounded up).
 * - Empty cart (₹0) has no payable shipping (₹0), separate from invalid inputs.
 * - Express Delivery (₹299) and Imperial White-Glove (₹450) remain separate paid tiers.
 * - Raw Silk Gift Box (₹350) is an explicit optional add-on, never bundled into transit fee.
 * ============================================================================
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ParamparaShippingPolicy = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const FREE_SHIPPING_THRESHOLD_INR = 2000;
  const FREE_SHIPPING_THRESHOLD_PAISE = 200000;

  const STANDARD_SHIPPING_FEE_INR = 149;
  const STANDARD_SHIPPING_FEE_PAISE = 14900;

  const EXPRESS_SHIPPING_FEE_INR = 299;
  const EXPRESS_SHIPPING_FEE_PAISE = 29900;

  const WHITE_GLOVE_FEE_INR = 450;
  const WHITE_GLOVE_FEE_PAISE = 45000;

  const RAW_SILK_BOX_FEE_INR = 350;
  const RAW_SILK_BOX_FEE_PAISE = 35000;

  const COD_SURCHARGE_INR = 99;
  const COD_SURCHARGE_PAISE = 9900;

  const TRANSIT_TIERS = {
    standard: {
      id: 'standard',
      label: 'Standard Insured Carriage (India Post Speed Post)',
      feePaise: STANDARD_SHIPPING_FEE_PAISE,
      freeEligible: true
    },
    express: {
      id: 'express',
      label: 'Express Air Courier (Shiprocket / BlueDart)',
      feePaise: EXPRESS_SHIPPING_FEE_PAISE,
      freeEligible: false
    },
    white_glove: {
      id: 'white_glove',
      label: 'Imperial White-Glove Museum Escort',
      feePaise: WHITE_GLOVE_FEE_PAISE,
      freeEligible: false
    }
  };

  const PACKAGING_OPTIONS = {
    none: { id: 'none', label: 'Standard Museum Protective Wrapping', feePaise: 0 },
    lokta_paper: { id: 'lokta_paper', label: 'Handcrafted Lokta Botanical Paper', feePaise: 0 },
    silk_coffer: { id: 'silk_coffer', label: 'Raw Silk Keepsake Gift Box', feePaise: RAW_SILK_BOX_FEE_PAISE }
  };

  const DELIVERY_ZONES = {
    intra_city: { zoneLabel: 'Intra-City', standardMinDays: 2, standardMaxDays: 4, expressMinDays: 1, expressMaxDays: 2 },
    regional: { zoneLabel: 'Regional / Intra-State', standardMinDays: 3, standardMaxDays: 5, expressMinDays: 2, expressMaxDays: 3 },
    national: { zoneLabel: 'National', standardMinDays: 4, standardMaxDays: 6, expressMinDays: 2, expressMaxDays: 3 },
    remote: { zoneLabel: 'Remote / Himalayan & Northeast', standardMinDays: 6, standardMaxDays: 8, expressMinDays: 3, expressMaxDays: 4 },
    white_glove: { zoneLabel: 'White-Glove Museum Escort', minDays: 2, maxDays: 3 }
  };

  const PROMO_RATES = {
    HERITAGE10: 10,
    ARTISAN10: 10,
    PATRON10: 10,
    HERITAGE15: 15,
    PARAMPARA: 10,
    ROYAL20: 20
  };

  /**
   * Parses a non-negative monetary amount into exact integer paise.
   * Explicitly rejects booleans, null, undefined, empty strings, NaN, Infinity, and negatives.
   */
  function toPaise(rawValue, fieldName = 'amount') {
    if (
      rawValue === null ||
      rawValue === undefined ||
      rawValue === '' ||
      typeof rawValue === 'boolean'
    ) {
      throw new Error(`Valid non-negative ${fieldName} is required.`);
    }
    const num = Number(rawValue);
    if (!Number.isFinite(num) || num < 0) {
      throw new Error(`Invalid ${fieldName}: must be a finite non-negative number.`);
    }
    // Truncate/round floating-point representation at 0.01 INR precision (1 paisa = 0.01 INR).
    return Math.round(num * 100);
  }

  function fromPaise(paise) {
    return Number((Number(paise) / 100).toFixed(2));
  }

  function formatINR(inrAmount) {
    const num = Number(inrAmount) || 0;
    const paise = Math.round(num * 100);
    if (paise % 100 !== 0) {
      return `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    return `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
  }

  function resolveDiscountPaise(grossSubtotalPaise, options = {}) {
    const hasExplicitDiscount =
      options.discount !== undefined || options.discountAmount !== undefined;
    const rawDiscount = options.discountAmount !== undefined ? options.discountAmount : options.discount;

    if (hasExplicitDiscount && rawDiscount !== null && rawDiscount !== '') {
      const discountPaise = toPaise(rawDiscount, 'discount amount');
      if (discountPaise > grossSubtotalPaise) {
        throw new Error('Discount amount cannot exceed merchandise subtotal.');
      }
      return discountPaise;
    }

    if (options.promoCode && String(options.promoCode).trim()) {
      const cleanCode = String(options.promoCode).trim().toUpperCase();
      const ratePercent = PROMO_RATES[cleanCode];
      if (!ratePercent) {
        throw new Error(`Invalid promo code "${cleanCode}".`);
      }
      return Math.round((grossSubtotalPaise * ratePercent) / 100);
    }

    return 0;
  }

  /**
   * Calculates standard shipping eligibility and fee from merchandise subtotal and discounts.
   * Uses integer paise arithmetic so ₹1999.80 (199980 paise) remains < ₹2000.00 (200000 paise).
   */
  function calculateStandardShipping(options = {}) {
    const grossSubtotalPaise = toPaise(options.subtotal, 'merchandise subtotal');
    const discountPaise = resolveDiscountPaise(grossSubtotalPaise, options);

    if (grossSubtotalPaise === 0) {
      return {
        isEmptyCart: true,
        grossSubtotal: 0,
        grossSubtotalPaise: 0,
        discountAmount: 0,
        discountPaise: 0,
        eligibleSubtotal: 0,
        eligibleSubtotalPaise: 0,
        shippingFee: 0,
        shippingFeePaise: 0,
        isFree: false,
        threshold: FREE_SHIPPING_THRESHOLD_INR,
        standardFee: STANDARD_SHIPPING_FEE_INR,
        remainingForFree: FREE_SHIPPING_THRESHOLD_INR,
        remainingForFreePaise: FREE_SHIPPING_THRESHOLD_PAISE,
        progressPercent: 0
      };
    }

    const eligibleSubtotalPaise = Math.max(0, grossSubtotalPaise - discountPaise);
    const isFree = eligibleSubtotalPaise >= FREE_SHIPPING_THRESHOLD_PAISE;
    const shippingFeePaise = isFree ? 0 : STANDARD_SHIPPING_FEE_PAISE;
    const remainingForFreePaise = isFree ? 0 : Math.max(0, FREE_SHIPPING_THRESHOLD_PAISE - eligibleSubtotalPaise);
    const progressPercent = Math.min(100, Math.floor((eligibleSubtotalPaise / FREE_SHIPPING_THRESHOLD_PAISE) * 100));

    return {
      isEmptyCart: false,
      grossSubtotal: fromPaise(grossSubtotalPaise),
      grossSubtotalPaise,
      discountAmount: fromPaise(discountPaise),
      discountPaise,
      eligibleSubtotal: fromPaise(eligibleSubtotalPaise),
      eligibleSubtotalPaise,
      shippingFee: fromPaise(shippingFeePaise),
      shippingFeePaise,
      isFree,
      threshold: FREE_SHIPPING_THRESHOLD_INR,
      standardFee: STANDARD_SHIPPING_FEE_INR,
      remainingForFree: fromPaise(remainingForFreePaise),
      remainingForFreePaise,
      progressPercent
    };
  }

  /**
   * Computes complete itemized order quote across Standard/Express/White-Glove,
   * optional Silk Gift Box packaging, and optional Cash on Delivery surcharge.
   */
  function calculateOrderQuote(options = {}) {
    let grossSubtotalPaise = 0;

    if (Array.isArray(options.items)) {
      for (let i = 0; i < options.items.length; i++) {
        const item = options.items[i] || {};
        const unitPricePaise = toPaise(item.price, `items[${i}].price`);
        const rawQty = item.qty !== undefined ? item.qty : (item.quantity !== undefined ? item.quantity : 1);
        const qtyNum = Number(rawQty);
        if (!Number.isFinite(qtyNum) || !Number.isInteger(qtyNum) || qtyNum < 1) {
          throw new Error(`Invalid quantity for item ${i + 1}: must be a positive integer.`);
        }
        grossSubtotalPaise += unitPricePaise * qtyNum;
      }
    } else if (options.subtotal !== undefined) {
      grossSubtotalPaise = toPaise(options.subtotal, 'merchandise subtotal');
    } else {
      throw new Error('Either items array or numeric subtotal is required.');
    }

    const tierKey = String(options.transitTier || 'standard').trim().toLowerCase();
    const tierSpec = TRANSIT_TIERS[tierKey];
    if (!tierSpec) {
      throw new Error(`Invalid delivery tier "${options.transitTier}".`);
    }

    const packKey = String(options.packaging || 'none').trim().toLowerCase();
    const packSpec = PACKAGING_OPTIONS[packKey];
    if (!packSpec) {
      throw new Error(`Invalid packaging option "${options.packaging}".`);
    }

    const std = calculateStandardShipping({
      subtotal: fromPaise(grossSubtotalPaise),
      discountAmount: options.discountAmount !== undefined ? options.discountAmount : options.discount,
      promoCode: options.promoCode
    });

    if (std.isEmptyCart) {
      return {
        isEmptyCart: true,
        grossSubtotal: 0,
        grossSubtotalPaise: 0,
        discountAmount: 0,
        discountPaise: 0,
        eligibleSubtotal: 0,
        eligibleSubtotalPaise: 0,
        isFreeStandard: false,
        remainingForFree: FREE_SHIPPING_THRESHOLD_INR,
        remainingForFreePaise: FREE_SHIPPING_THRESHOLD_PAISE,
        progressPercent: 0,
        transitTier: tierKey,
        transitFee: 0,
        transitFeePaise: 0,
        packaging: packKey,
        packagingFee: 0,
        packagingFeePaise: 0,
        isCod: Boolean(options.isCod),
        codFee: 0,
        codFeePaise: 0,
        taxPrice: 0,
        taxPaise: 0,
        artisanShare: 0,
        artisanSharePaise: 0,
        totalPayable: 0,
        totalPayablePaise: 0
      };
    }

    let transitFeePaise;
    if (tierKey === 'standard') {
      transitFeePaise = std.isFree ? 0 : STANDARD_SHIPPING_FEE_PAISE;
    } else {
      transitFeePaise = tierSpec.feePaise;
    }

    const packagingFeePaise = packSpec.feePaise;
    const isCod = Boolean(options.isCod);
    const codFeePaise = isCod ? COD_SURCHARGE_PAISE : 0;
    const taxPaise = 0;
    const artisanSharePaise = Math.round(std.eligibleSubtotalPaise * 0.70);
    const totalPayablePaise = std.eligibleSubtotalPaise + transitFeePaise + packagingFeePaise + codFeePaise + taxPaise;

    return {
      isEmptyCart: false,
      grossSubtotal: std.grossSubtotal,
      grossSubtotalPaise: std.grossSubtotalPaise,
      discountAmount: std.discountAmount,
      discountPaise: std.discountPaise,
      eligibleSubtotal: std.eligibleSubtotal,
      eligibleSubtotalPaise: std.eligibleSubtotalPaise,
      isFreeStandard: std.isFree,
      remainingForFree: std.remainingForFree,
      remainingForFreePaise: std.remainingForFreePaise,
      progressPercent: std.progressPercent,
      transitTier: tierKey,
      transitLabel: tierSpec.label,
      transitFee: fromPaise(transitFeePaise),
      transitFeePaise,
      packaging: packKey,
      packagingLabel: packSpec.label,
      packagingFee: fromPaise(packagingFeePaise),
      packagingFeePaise,
      isCod,
      codFee: fromPaise(codFeePaise),
      codFeePaise,
      taxPrice: 0,
      taxPaise,
      artisanShare: fromPaise(artisanSharePaise),
      artisanSharePaise,
      totalPayable: fromPaise(totalPayablePaise),
      totalPayablePaise
    };
  }

  function getPolicySummary() {
    return {
      freeShippingThreshold: FREE_SHIPPING_THRESHOLD_INR,
      standardShippingFee: STANDARD_SHIPPING_FEE_INR,
      expressShippingFee: EXPRESS_SHIPPING_FEE_INR,
      whiteGloveFee: WHITE_GLOVE_FEE_INR,
      rawSilkBoxFee: RAW_SILK_BOX_FEE_INR,
      codSurcharge: COD_SURCHARGE_INR,
      eligibilityRule: 'Calculated on merchandise subtotal after valid discounts (excluding packaging, GST, COD, and delivery charges).',
      zones: DELIVERY_ZONES,
      promoRates: { ...PROMO_RATES }
    };
  }

  return {
    FREE_SHIPPING_THRESHOLD_INR,
    FREE_SHIPPING_THRESHOLD_PAISE,
    STANDARD_SHIPPING_FEE_INR,
    STANDARD_SHIPPING_FEE_PAISE,
    EXPRESS_SHIPPING_FEE_INR,
    EXPRESS_SHIPPING_FEE_PAISE,
    WHITE_GLOVE_FEE_INR,
    WHITE_GLOVE_FEE_PAISE,
    RAW_SILK_BOX_FEE_INR,
    RAW_SILK_BOX_FEE_PAISE,
    COD_SURCHARGE_INR,
    COD_SURCHARGE_PAISE,
    TRANSIT_TIERS,
    PACKAGING_OPTIONS,
    DELIVERY_ZONES,
    PROMO_RATES,
    toPaise,
    fromPaise,
    formatINR,
    calculateStandardShipping,
    calculateOrderQuote,
    getPolicySummary
  };
}));
