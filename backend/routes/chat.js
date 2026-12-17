/**
 * ============================================================================
 * FILE: backend/routes/chat.js
 * MODULE: Parampara Mitra AI Concierge Router
 * PROJECT: Parampara — Sovereign Indian Heritage & GI Craft Marketplace
 * ============================================================================
 * 
 * PURPOSE:
 * AI shopping concierge supporting fuzzy craft recommendations and typo-tolerant search using Levenshtein distance.
 * 
 * KEY RESPONSIBILITIES & CAPABILITIES:
 * - POST /api/chat: Parses patron craft queries, applies typo tolerance, and returns matching certified crafts
 * - Extracts budget constraints, target states, and craft categories from natural language inputs
 * 
 * HOW TO EXPLAIN THIS FILE IN AN INTERVIEW / VIVA:
 * "This route powers Parampara Mitra, our shopping assistant. It uses the shared catalogService for strict/inclusive budget parsing, database-side filtering, and session-isolated conversational follow-ups."
 * ============================================================================
 */

const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Order = require('../models/Order');
const {
  parseBudgetQuery,
  resolveBudgetConstraints,
  normalizeProduct,
  buildMongoQuery,
  queryCatalogItems,
  detectQueryLanguage
} = require('../services/catalogService');
const shippingPolicy = require('../services/shippingPolicy');
const { getGiCatalog } = require('../utils/giCatalogCache');
const { BoundedTtlMap } = require('../utils/boundedTtlMap');

// Bounded + TTL per-session search context store (keyed strictly by sessionId)
const MAX_SESSIONS = 500;
const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes idle expiry
const sessionContexts = new BoundedTtlMap({
  maxEntries: MAX_SESSIONS,
  ttlMs: SESSION_TTL_MS,
  sweepIntervalMs: 5 * 60 * 1000
});
let catalogOverrideFn = null;

function createEmptySearchContext() {
  return {
    state: null,
    craft: null,
    queryText: '',
    minPrice: null,
    minInclusive: true,
    maxPrice: null,
    maxInclusive: true,
    alreadyShownCount: 0
  };
}

function getFallbackCatalog() {
  if (typeof catalogOverrideFn === 'function') {
    return catalogOverrideFn();
  }
  return getGiCatalog();
}

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ── Pre-allocated module-level helpers & compiled regex dictionaries (Phase 4) ──
function getLevenshtein(a, b) {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const d = [];
  for (let i = 0; i <= b.length; i++) d[i] = [i];
  for (let j = 0; j <= a.length; j++) d[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      d[i][j] = b.charAt(i - 1) === a.charAt(j - 1)
        ? d[i - 1][j - 1]
        : Math.min(d[i - 1][j - 1] + 1, d[i][j - 1] + 1, d[i - 1][j] + 1);
    }
  }
  return d[b.length][a.length];
}

const STATE_ALIASES = {
  'karnataka': 'Karnataka', 'karnatka': 'Karnataka', 'karnatak': 'Karnataka', 'kanataka': 'Karnataka', 'bangalore': 'Karnataka', 'bengaluru': 'Karnataka', 'mysore': 'Karnataka', 'mysuru': 'Karnataka',
  'kashmir': 'Jammu and Kashmir', 'kasmir': 'Jammu and Kashmir', 'kashmeer': 'Jammu and Kashmir', 'jammu': 'Jammu and Kashmir', 'j&k': 'Jammu and Kashmir', 'jk': 'Jammu and Kashmir', 'srinagar': 'Jammu and Kashmir',
  'rajasthan': 'Rajasthan', 'rajsthan': 'Rajasthan', 'rajastan': 'Rajasthan', 'jaipur': 'Rajasthan', 'jodhpur': 'Rajasthan', 'udaipur': 'Rajasthan',
  'bengal': 'West Bengal', 'west bengal': 'West Bengal', 'kolkata': 'West Bengal', 'calcutta': 'West Bengal', 'darjeeling': 'West Bengal',
  'up': 'Uttar Pradesh', 'uttar pradesh': 'Uttar Pradesh', 'uttarpradesh': 'Uttar Pradesh', 'varanasi': 'Uttar Pradesh', 'banaras': 'Uttar Pradesh', 'kashi': 'Uttar Pradesh', 'lucknow': 'Uttar Pradesh',
  'mp': 'Madhya Pradesh', 'madhya pradesh': 'Madhya Pradesh', 'madhyapradesh': 'Madhya Pradesh', 'indore': 'Madhya Pradesh', 'bhopal': 'Madhya Pradesh',
  'tn': 'Tamil Nadu', 'tamil nadu': 'Tamil Nadu', 'tamilnadu': 'Tamil Nadu', 'chennai': 'Tamil Nadu', 'thanjavur': 'Tamil Nadu', 'tanjore': 'Tamil Nadu',
  'andhra': 'Andhra Pradesh', 'andhra pradesh': 'Andhra Pradesh', 'ap': 'Andhra Pradesh',
  'maharashtra': 'Maharashtra', 'maharastra': 'Maharashtra', 'mh': 'Maharashtra', 'mumbai': 'Maharashtra', 'bombay': 'Maharashtra', 'pune': 'Maharashtra', 'kolhapur': 'Maharashtra',
  'odisha': 'Odisha', 'orissa': 'Odisha', 'odisa': 'Odisha', 'bhubaneswar': 'Odisha', 'puri': 'Odisha',
  'gujarat': 'Gujarat', 'gujrat': 'Gujarat', 'gujarath': 'Gujarat', 'ahmedabad': 'Gujarat', 'surat': 'Gujarat', 'patan': 'Gujarat', 'kutch': 'Gujarat',
  'assam': 'Assam', 'asam': 'Assam', 'guwahati': 'Assam',
  'bihar': 'Bihar', 'patna': 'Bihar', 'madhubani': 'Bihar',
  'chhattisgarh': 'Chhattisgarh', 'chattisgarh': 'Chhattisgarh', 'bastar': 'Chhattisgarh',
  'himachal': 'Himachal Pradesh', 'himachal pradesh': 'Himachal Pradesh', 'kullu': 'Himachal Pradesh', 'shimla': 'Himachal Pradesh',
  'kerala': 'Kerala', 'cochin': 'Kerala', 'kochi': 'Kerala',
  'punjab': 'Punjab', 'amritsar': 'Punjab', 'phulkari': 'Punjab',
  'telangana': 'Telangana', 'hyderabad': 'Telangana', 'pochampally': 'Telangana'
};

const CRAFT_ALIASES = {
  'pashmina': 'Pashmina', 'pashmeena': 'Pashmina', 'pashminaa': 'Pashmina', 'cashmere': 'Pashmina',
  'bidri': 'Bidriware', 'bidriware': 'Bidriware', 'bidree': 'Bidriware',
  'channapatna': 'Channapatna', 'chanapatna': 'Channapatna', 'channapatana': 'Channapatna',
  'rosewood': 'Rosewood', 'sheesham': 'Rosewood', 'sandalwood': 'Wood', 'sandal': 'Wood', 'chandan': 'Wood',
  'banarasi': 'Banarasi', 'banaras': 'Banarasi', 'kashi': 'Banarasi',
  'blue pottery': 'Blue Pottery', 'bluepottery': 'Blue Pottery', 'quartz pottery': 'Quartz Pottery',
  'kantha': 'Kantha', 'kanta': 'Kantha',
  'madhubani': 'Madhubani', 'mithila': 'Madhubani',
  'chikankari': 'Chikankari', 'chikan': 'Chikankari',
  'kinhal': 'Kinhal', 'kinnal': 'Kinhal',
  'ganjifa': 'Ganjifa', 'ganjifa cards': 'Ganjifa',
  'navalgund': 'Navalgund', 'jamkhana': 'Navalgund',
  'kasuti': 'Kasuti', 'kasuthi': 'Kasuti',
  'lambani': 'Lambani', 'banjara': 'Lambani',
  'sanganeri': 'Sanganeri', 'sanganer': 'Sanganeri',
  'dokra': 'Lost-Wax', 'dhokra': 'Lost-Wax', 'lost wax': 'Lost-Wax', 'lost-wax': 'Lost-Wax',
  'phulkari': 'Phulkari',
  'thanjavur': 'Tanjore', 'tanjore': 'Tanjore',
  'muga': 'Muga', 'muga silk': 'Muga',
  'kanchipuram': 'Kanchipuram', 'kanjeevaram': 'Kanchipuram', 'kanchi': 'Kanchipuram',
  'paithani': 'Paithani', 'yeola': 'Paithani',
  'chanderi': 'Chanderi',
  'baluchari': 'Baluchari',
  'kosa': 'Kosa', 'tussar': 'Kosa',
  'papier mache': 'Papier', 'papier-mache': 'Papier', 'naqashi': 'Papier',
  'walnut': 'Walnut', 'walnut wood': 'Walnut',
  'kolhapuri': 'Kolhapuri', 'chappal': 'Kolhapuri', 'sandals': 'Kolhapuri',
  'pochampally': 'Pochampally', 'ikat': 'Ikat',
  'saffron': 'Saffron', 'kesar': 'Saffron',
  'tea': 'Tea', 'darjeeling': 'Tea', 'assam tea': 'Tea',
  'sitar': 'Sitar', 'tanpura': 'Tanpura', 'miraj': 'Miraj',
  'aranmula': 'Metal Mirror', 'kannadi': 'Metal Mirror',
  'kasavu': 'Kasavu',
  'solapur': 'Solapur', 'chaddar': 'Solapur',
  'warli': 'Warli'
};

// Pre-sorted longest-first and pre-compiled once at startup (eliminates ~120 RegExp builds per turn)
const SORTED_STATE_PATTERNS = Object.entries(STATE_ALIASES)
  .sort((a, b) => b[0].length - a[0].length)
  .map(([alias, realState]) => ({
    alias,
    realState,
    testRx: new RegExp('\\b' + escapeRegExp(alias) + '\\b', 'i'),
    stripRx: new RegExp('\\b' + escapeRegExp(alias) + '\\b', 'ig')
  }));

const SORTED_CRAFT_PATTERNS = Object.entries(CRAFT_ALIASES)
  .sort((a, b) => b[0].length - a[0].length)
  .map(([alias, realCraft]) => ({
    alias,
    realCraft,
    testRx: new RegExp('\\b' + escapeRegExp(alias) + '\\b', 'i')
  }));

const CANONICAL_STATES = [
  'Andhra Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Gujarat',
  'Himachal Pradesh', 'Jammu and Kashmir', 'Karnataka', 'Kerala',
  'Madhya Pradesh', 'Maharashtra', 'Odisha', 'Punjab', 'Rajasthan',
  'Tamil Nadu', 'Telangana', 'Uttar Pradesh', 'West Bengal'
].map(s => ({ canonical: s, lower: s.toLowerCase(), maxDist: s.length >= 7 ? 2 : 1 }));

const CHAT_FILLER_WORDS = new Set([
  'what', 'products', 'product', 'items', 'item', 'famous', 'best', 'tell', 'show', 'list',
  'about', 'some', 'give', 'good', 'crafts', 'craft', 'from', 'with', 'have', 'there', 'please',
  'where', 'when', 'which', 'made', 'make', 'makes', 'maker', 'who', 'how', 'much', 'cost', 'price',
  'buy', 'shop', 'order', 'want', 'need', 'looking', 'find', 'get', 'help', 'can', 'you', 'are',
  'policy', 'return', 'returns', 'refund', 'shipping', 'delivery', 'they', 'them', 'these', 'those',
  'work', 'works', 'does', 'the', 'a', 'an', 'and', 'for', 'in', 'on', 'at', 'to', 'is', 'it',
  'under', 'below', 'above', 'upto', 'within', 'dikhao', 'batao', 'chahiye', 'hoga', 'milega', 'aur',
  'more', 'only', 'just', 'again', 'all', 'states', 'state', 'india', 'any', 'every',
  'gift', 'gifts', 'present', 'presents', 'tohfa', 'something', 'anything', 'stuff', 'things',
  'budget', 'rupees', 'rupee', 'rupaye', 'rupay', 'rs', 'inr', 'ke', 'se', 'andar', 'kam', 'tak', 'ka', 'ki',
  'me', 'my', 'now', 'currently', 'available'
]);

const RX_RESET = /\b(start\s+over|clear\s+(?:my\s+)?(?:previous\s+)?search|reset\s+(?:my\s+)?search|new\s+search|clear\s+filters?)\b/i;
const RX_CLEAR_STATE = /\b(all\s+states|any\s+state|all\s+india|remove\s+state(?:\s+filter)?|clear\s+state|every\s+state)\b/i;
const RX_CLEAR_STATE_STRIP = /\b(all\s+states|any\s+state|all\s+india|remove\s+state(?:\s+filter)?|clear\s+state|every\s+state)\b/ig;
const RX_PAGINATION = /^(show more|what else|more crafts|next|more items|show next|aur dikhao|aur batao|aur kya hai|other items|what other crafts)[\s.?!]*$/i;
const RX_NEGATIVE_PRICE = /(?:under|below|less\s+than|at\s+most|up\s+to|upto|above|over|min(?:imum)?|max(?:imum)?)\s*(?:rs\.?|inr|₹)?\s*-\s*\d+/i;

function isPaymentMethodQuery(textLower) {
  const hasCurrencyContext = /\d\s*rupay(?:e)?\b/i.test(textLower)
    || /\b(?:ke\s+andar|se\s+kam|tak|dikhao)\b/i.test(textLower);
  const hasRuPayNetwork = !hasCurrencyContext && /\brupay\b/i.test(textLower);
  return /\b(payments?|upi|cod|credit\s+cards?|debit\s+cards?|netbanking|payment\s+methods?|how\s+to\s+pay)\b/i.test(textLower)
    || hasRuPayNetwork;
}

function isNonSearchUtilityTurn(textLower) {
  return textLower.includes('database') || textLower.includes('db connected')
    || /\b(return|refund|exchange)\b/i.test(textLower)
    || /\b(shipping|delivery|courier)\b/i.test(textLower)
    || isPaymentMethodQuery(textLower) || textLower.includes('70%')
    || textLower.includes('fair trade') || textLower.includes('gi tag') || textLower.includes('authenticity')
    || textLower.includes('what is in my bag') || textLower.includes('in my bag') || textLower.includes('clear bag')
    || textLower.includes('who made') || textLower.includes('provenance') || textLower.includes('how to buy');
}

function extractTurnIntent(turnText) {
  const raw = (turnText || '').trim();
  const lower = raw.toLowerCase();

  const isReset = RX_RESET.test(lower);
  const clearState = RX_CLEAR_STATE.test(lower);
  const isPagination = RX_PAGINATION.test(lower)
    || lower.includes('show more') || lower.includes('what else') || lower.includes('more crafts') || lower.includes('aur dikhao') || lower.includes('other crafts');

  let matchedState = null;
  let matchedStateStripRx = null;
  let matchedStateAlias = null;
  for (let i = 0; i < SORTED_STATE_PATTERNS.length; i++) {
    const entry = SORTED_STATE_PATTERNS[i];
    if (entry.testRx.test(lower)) {
      matchedState = entry.realState;
      matchedStateAlias = entry.alias;
      matchedStateStripRx = entry.stripRx;
      break;
    }
  }

  if (!matchedState && !clearState && !isReset) {
    const queryWords = lower
      .replace(/[^a-z\s]/g, '')
      .split(/\s+/)
      .filter(w => w.length >= 4 && !CHAT_FILLER_WORDS.has(w));
    for (const w of queryWords) {
      for (const st of CANONICAL_STATES) {
        if (Math.abs(w.length - st.lower.length) > st.maxDist) continue;
        if (getLevenshtein(w, st.lower) <= st.maxDist) {
          matchedState = st.canonical;
          matchedStateAlias = w;
          break;
        }
      }
      if (matchedState) break;
    }
  }

  let matchedCraft = null;
  for (let i = 0; i < SORTED_CRAFT_PATTERNS.length; i++) {
    const entry = SORTED_CRAFT_PATTERNS[i];
    if (entry.testRx.test(lower)) {
      matchedCraft = entry.realCraft;
      break;
    }
  }

  const hasNegativePrice = RX_NEGATIVE_PRICE.test(lower);
  const parsedBudget = parseBudgetQuery(raw);
  const hasBudget = parsedBudget.minPrice !== null || parsedBudget.maxPrice !== null;
  const budgetCheck = resolveBudgetConstraints({ q: raw });

  let remaining = parsedBudget.cleanedQuery || '';
  if (matchedStateStripRx) {
    remaining = remaining.replace(matchedStateStripRx, ' ');
  } else if (matchedStateAlias) {
    remaining = remaining.replace(new RegExp('\\b' + escapeRegExp(matchedStateAlias) + '\\b', 'ig'), ' ');
  }
  if (clearState) {
    remaining = remaining.replace(RX_CLEAR_STATE_STRIP, ' ');
  }
  const cleanTokens = remaining
    .replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map(t => t.trim())
    .filter(t => t.length >= 2 && !CHAT_FILLER_WORDS.has(t.toLowerCase()) && !/^\d+$/.test(t));

  const cleanedKeywords = cleanTokens.join(' ');
  const isPureRefinement = !isReset && (
    isPagination
    || clearState
    || (Boolean(matchedState) && !cleanedKeywords && !matchedCraft)
    || (hasBudget && !cleanedKeywords && !matchedState && !matchedCraft)
  );

  return {
    isReset,
    clearState,
    isPagination,
    matchedState,
    matchedCraft,
    hasNegativePrice,
    parsedBudget,
    hasBudget,
    impossibleRange: budgetCheck.impossibleRange,
    conflictNotice: budgetCheck.conflictNotice,
    cleanedKeywords,
    isPureRefinement
  };
}

function applyTurnToContext(ctx, turn) {
  if (turn.isReset) {
    return createEmptySearchContext();
  }

  const next = { ...ctx };
  if (!turn.isPagination) {
    next.alreadyShownCount = 0;
  }

  if (turn.clearState) {
    next.state = null;
  } else if (turn.matchedState) {
    next.state = turn.matchedState;
  } else if (!turn.isPureRefinement) {
    next.state = null;
  }

  if (turn.hasBudget) {
    next.minPrice = turn.parsedBudget.minPrice;
    next.minInclusive = turn.parsedBudget.minInclusive;
    next.maxPrice = turn.parsedBudget.maxPrice;
    next.maxInclusive = turn.parsedBudget.maxInclusive;
  }

  if (!turn.isPureRefinement) {
    next.craft = turn.matchedCraft;
    next.queryText = turn.cleanedKeywords;
  }

  return next;
}

router._resetForTests = function () {
  sessionContexts.clear();
  catalogOverrideFn = null;
};

router._setCatalogOverride = function (fn) {
  catalogOverrideFn = fn;
};

router._getSessionStoreStats = function () {
  return sessionContexts.getStats();
};

router._sessionStore = sessionContexts;

/**
 * @route   POST /api/chat
 * @desc    Parampara Mitra AI Shopping Concierge & Cultural Intelligence
 * @access  Public
 */
// Parampara Mitra Chatbot Endpoint (Connected to MongoDB Product, Order & Store Knowledge Base)
router.post('/', async (req, res) => {
  const { message, history, cart } = req.body;
  const rawMessage = typeof message === 'string' ? message.trim() : '';
  if (!rawMessage) {
    return res.status(400).json({ error: 'Message query is required' });
  }

  const query = rawMessage.toLowerCase();
  const isDbConnected = mongoose.connection.readyState === 1;
  const sessionId = (typeof req.body.sessionId === 'string' && req.body.sessionId.trim())
    || (typeof req.headers['x-session-id'] === 'string' && req.headers['x-session-id'].trim())
    || null;

  let reply = '';
  let suggestions = [];

  function buildSearchContextFromSession() {
    let ctx = createEmptySearchContext();
    let shownFromHistory = 0;

    if (Array.isArray(history) && history.length > 0) {
      for (let i = 0; i < history.length; i++) {
        const h = history[i];
        if (!h || !h.content) continue;
        const text = String(h.content);
        if (h.role === 'assistant') {
          if (/cleared your previous search/i.test(text)) {
            shownFromHistory = 0;
          } else {
            const cardMatches = text.match(/\[action:product-card\|/g);
            if (cardMatches) shownFromHistory += cardMatches.length;
          }
        } else if (h.role === 'user') {
          if (isNonSearchUtilityTurn(text.toLowerCase())) continue;
          const t = extractTurnIntent(text);
          ctx = applyTurnToContext(ctx, t);
          if (t.isReset || !t.isPagination) {
            shownFromHistory = 0;
          }
        }
      }
      ctx.alreadyShownCount = shownFromHistory;
      return ctx;
    }

    if (sessionId) {
      const stored = sessionContexts.get(sessionId);
      if (stored) {
        return { ...stored };
      }
    }

    return ctx;
  }

  function saveSessionContext(ctx) {
    if (!sessionId) return;
    sessionContexts.set(sessionId, { ...ctx });
  }

  function getRecentContext() {
    const ctx = buildSearchContextFromSession();
    return {
      state: ctx.state,
      craft: ctx.craft,
      alreadyShownCount: ctx.alreadyShownCount
    };
  }

  // ── 1. Database Status Query ──
  if (query.includes('database') || query.includes('db connected') || query.includes('connection status') || query.includes('connected to database')) {
    if (isDbConnected) {
      try {
        const productCount = await Product.countDocuments();
        const host = mongoose.connection.host || 'MongoDB Atlas';
        reply = `🟢 **Database Connected!**\n\n• **Status:** Active & Online (State: Connected)\n• **Host:** ${host}\n• **Total Products Registered:** ${productCount} authentic heritage items across all 28 states of India\n• **Collections Connected:** Products, Users, Orders, GI Registry\n\nParampara Mitra has full real-time access to the live product catalog, order tracking, and pricing database.`;
        suggestions = ['Karnataka crafts', 'Kashmir Pashmina', 'Return policy', 'How to buy?'];
      } catch (err) {
        reply = `🟡 Database is connected, but query failed: ${err.message}`;
      }
    } else {
      reply = `🔴 **Database Offline:** MongoDB is currently in offline mode. Responses are using local GI knowledge base fallbacks.`;
    }
    return res.json({ reply, suggestions });
  }

  // ── 2. Live Order Tracking (Grounded in MongoDB Order Collection) ──
  const isOrderQuery = query.includes('track') || query.includes('order') || query.includes('where is my order')
    || query.includes('order status') || query.includes('mera order') || query.includes('order kab aayega');

  const orderIdMatch = rawMessage.match(/\b([a-f0-9]{24}|(?:PRM|PAR|ORD)[-_]?[0-9]+[a-z0-9_-]*|order_[a-z0-9_]+)\b/i);

  if (isOrderQuery && (orderIdMatch || query.includes('track order') || query.includes('where is my order') || query.includes('order status') || query.includes('mera order'))) {
    if (orderIdMatch) {
      const orderIdStr = (orderIdMatch[1] || orderIdMatch[0]).trim();
      let foundOrder = null;
      if (isDbConnected) {
        try {
          if (mongoose.Types.ObjectId.isValid(orderIdStr)) {
            foundOrder = await Order.findById(orderIdStr);
          }
          if (!foundOrder) {
            foundOrder = await Order.findOne({
              $or: [
                { _id: orderIdStr },
                { 'paymentResult.razorpayOrderId': orderIdStr },
                { 'paymentResult.id': orderIdStr }
              ]
            });
          }
        } catch (e) {}
      }

      if (foundOrder) {
        const statusEmoji = {
          'Processing': '⏳',
          'Handcrafted': '🏺',
          'Dispatched': '🚚',
          'Delivered': '✅'
        }[foundOrder.orderStatus] || '📦';

        const orderItemsSummary = (foundOrder.orderItems || []).map(i => `• **${i.name}** × ${i.qty || 1} — ₹${((i.price || 0) * (i.qty || 1)).toLocaleString('en-IN')}`).join('\n');
        const artisanContribution = foundOrder.artisanSupportContribution || Math.round((foundOrder.totalPrice || 0) * 0.7);
        const destination = foundOrder.shippingAddress ? `${foundOrder.shippingAddress.city}, ${foundOrder.shippingAddress.state}` : 'Registered Address';

        reply = `📦 **Live Order Tracking — Order #${foundOrder._id}:**\n\n• **Fulfillment Status:** ${statusEmoji} **${foundOrder.orderStatus || 'Processing'}**\n• **Payment:** ${foundOrder.isPaid ? 'Paid & Verified ✓' : 'Payment Pending'}\n• **Destination:** ${destination}\n• **Total Amount:** ₹${(foundOrder.totalPrice || 0).toLocaleString('en-IN')}\n• **70% Direct Artisan Payout:** ₹${artisanContribution.toLocaleString('en-IN')} (Directly credited to artisan cluster)\n\n**Items in this Order:**\n${orderItemsSummary || '• Authenticated Heritage Craft Piece'}\n\n📄 [Download Official GI Certificate & Tax Invoice (PDF)](/api/orders/${foundOrder._id}/invoice-pdf)`;
        suggestions = ['Shipping Policy', 'Return Policy', 'What is in my bag?', 'Browse Shop'];
        return res.json({ reply, suggestions });
      } else {
        reply = `🔍 **Order Tracking Lookup:**\n\nWe could not find an active order matching ID **"${orderIdStr}"** in our database.\n\nPlease verify the Order ID received in your checkout confirmation screen, SMS, or email (format: \`PAR-2026-XXXX\` or 24-character ID).\n\nIf you placed your order recently, standard museum-grade packing and artisan inspection takes **24–48 hours**, followed by **3–5 business days** insured doorstep delivery.`;
        suggestions = ['Shipping Policy', 'What is in my bag?', 'Return Policy', 'Browse Shop'];
        return res.json({ reply, suggestions });
      }
    } else {
      reply = `📦 **Track Your Authentic Heritage Order:**\n\nTo view real-time fulfillment status, artisan certificate verification, and delivery timeline, please reply with your **Order ID**.\n\n*(Example: "Track order 65f1234..." or "Where is order PAR-2026-9821")*\n\n• **Standard Insured Delivery:** 3 to 5 business days across India.\n• **Museum Packaging:** Insured against transit damage with sealed GI provenance holograms.`;
      suggestions = ['Shipping Policy', 'Return Policy', 'What is in my bag?', 'Browse Shop'];
      return res.json({ reply, suggestions });
    }
  }

  // ── 3. Conversational Add-to-Cart Intent ("Add [Craft/Product] to bag/cart") ──
  const isAddToCartIntent = (query.includes('add') || query.includes('daal') || query.includes('rakh'))
    && (query.includes('cart') || query.includes('bag') || query.includes('basket') || query.includes('bag me') || query.includes('cart me'));

  if (isAddToCartIntent && isDbConnected) {
    const rawTarget = query.replace(/add|to|my|the|cart|bag|basket|in|into|daal|do|rakh|me/gi, '').trim();
    if (rawTarget.length > 2) {
      try {
        const safeTargetRx = new RegExp(escapeRegExp(rawTarget), 'i');
        const prodToAdd = await Product.findOne({
          inStock: { $ne: false },
          $or: [
            { craft: safeTargetRx },
            { name: safeTargetRx },
            { state: safeTargetRx }
          ]
        }).select('_id name price state craft').lean();
        if (prodToAdd) {
          const safeName = prodToAdd.name.replace(/\|/g, '-');
          reply = `🛍️ **Added to Your Shopping Bag!**\n\nI have added **${prodToAdd.name}** (₹${prodToAdd.price.toLocaleString('en-IN')}) from **${prodToAdd.state}** to your bag.\n\n• **70% Direct Artisan Share:** ₹${Math.round(prodToAdd.price * 0.7).toLocaleString('en-IN')}\n• **GI Certified Authenticity:** Verified ✓\n\n[action:add-to-cart|${prodToAdd._id}|${safeName}|${prodToAdd.price}]`;
          suggestions = ['What is in my bag?', 'Proceed to Checkout', `More from ${prodToAdd.state}`, 'Shipping Policy'];
          return res.json({ reply, suggestions });
        }
      } catch (e) {}
    }
  }

  // ── 4. Live Cart & Bag Inspection (Aware of user's active bag) ──
  const isCartQuery = query.includes('cart') || query.includes('bag') || query.includes('basket')
    || query.includes('mera bag') || query.includes('bag me kya') || query.includes('cart me kya') || query.includes('kitna hua');

  if (isCartQuery && !query.includes('add')) {
    if (query.includes('clear') || query.includes('empty') || query.includes('hata do') || query.includes('khali')) {
      reply = `🗑️ **Your shopping bag has been cleared.**\n\nWould you like recommendations for mastercraft pieces from Karnataka or Kashmir to begin a new collection?\n\n[action:clear-cart]`;
      suggestions = ['Karnataka crafts', 'Kashmir Pashmina', 'Browse Shop', 'Return Policy'];
      return res.json({ reply, suggestions });
    }

    const currentCart = Array.isArray(cart) ? cart : [];
    if (currentCart.length === 0) {
      reply = `🛍️ **Your Shopping Bag is Currently Empty:**\n\nYou haven't added any certified heritage crafts to your bag yet.\n\nWould you like me to recommend top GI-certified treasures from **Karnataka** (Bidriware, Rosewood), **Kashmir** (Pashmina), or **Rajasthan** (Blue Pottery)?`;
      suggestions = ['Karnataka crafts', 'Kashmir Pashmina', 'Browse Shop', 'Return Policy'];
      return res.json({ reply, suggestions });
    }

    let subtotal = 0;
    let itemCount = 0;
    const itemsList = currentCart.map((item, idx) => {
      const qty = Number(item.quantity) || 1;
      const price = Number(item.price) || 0;
      const itemTotal = price * qty;
      subtotal += itemTotal;
      itemCount += qty;
      return `${idx + 1}. **${item.name}** × ${qty} — ₹${itemTotal.toLocaleString('en-IN')}`;
    }).join('\n');

    const shipQuote = shippingPolicy.calculateStandardShipping({ subtotal });
    const artisanShare = Math.round(subtotal * 0.7);
    const shippingLine = shipQuote.isFree
      ? 'FREE Insured Standard Delivery ✓'
      : `₹${shippingPolicy.STANDARD_SHIPPING_FEE_INR} (Add ${shippingPolicy.formatINR(shipQuote.remainingForFree)} more for Free Standard Delivery at ₹${shippingPolicy.FREE_SHIPPING_THRESHOLD_INR.toLocaleString('en-IN')}+)`;

    reply = `🛍️ **Your Current Shopping Bag (${itemCount} ${itemCount === 1 ? 'item' : 'items'}):**\n\n${itemsList}\n\n• **Subtotal:** ₹${subtotal.toLocaleString('en-IN')}\n• **Shipping:** ${shippingLine}\n• **70% Direct Artisan Payout:** ₹${artisanShare.toLocaleString('en-IN')}\n\n[action:cart-summary|${subtotal}]`;
    suggestions = ['Proceed to Checkout', 'Clear Bag', 'More Karnataka Crafts', 'Shipping Policy'];
    return res.json({ reply, suggestions });
  }

  // ── 5. Store Policies & FAQs (Handled BEFORE Product Search to prevent false matches) ──
  if (query.includes('return') || query.includes('refund') || query.includes('exchange') || query.includes('cancellation')
    || query === 'policy' || query.includes('return policy') || query.includes('wapas') || query.includes('badalna')) {
    reply = `🛡️ **Parampara Return & Refund Policy:**\n\n• **30-Day Heritage Guarantee:** If you receive a damaged or unauthentic item, you can request a 100% full refund or free replacement within 30 days of delivery.\n• **Free Insured Reverse Pickup:** Our logistics partner picks up the piece from your doorstep at zero cost.\n• **Artisan Protection:** Genuine handcrafted variations in weave or glaze are natural hallmarks of authentic handwork, not defects.\n\nNeed help with an order? Contact our support concierge or check your order status in [Your Bag](checkout.html).`;
    suggestions = ['Shipping Policy', 'GI Authenticity', 'Payment Methods', 'Browse Shop'];
    return res.json({ reply, suggestions });
  }

  if (query.includes('shipping') || query.includes('delivery') || query.includes('courier') || query.includes('dispatch')
    || query.includes('how long') || query.includes('kab tak') || query.includes('kitne din')) {
    const z = shippingPolicy.DELIVERY_ZONES;
    reply = `📦 **Shipping & Delivery Details:**\n\n• **Standard Insured Delivery (India Post Speed Post):** **₹${shippingPolicy.STANDARD_SHIPPING_FEE_INR}** on orders below **₹${shippingPolicy.FREE_SHIPPING_THRESHOLD_INR.toLocaleString('en-IN')}**; **FREE** on merchandise subtotals of **₹${shippingPolicy.FREE_SHIPPING_THRESHOLD_INR.toLocaleString('en-IN')} or above** (after valid discounts, excluding packaging/GST/COD).\n• **Estimated Delivery Windows (by Destination Zone):** Intra-City **${z.intra_city.standardMinDays}–${z.intra_city.standardMaxDays}**, Regional **${z.regional.standardMinDays}–${z.regional.standardMaxDays}**, National **${z.national.standardMinDays}–${z.national.standardMaxDays}**, Remote Himalayan/Northeast **${z.remote.standardMinDays}–${z.remote.standardMaxDays} business days**.\n• **Express Air Delivery:** **₹${shippingPolicy.EXPRESS_SHIPPING_FEE_INR}** (separate priority air tier; 1–4 business days by zone).\n• **Imperial White-Glove & Gift Box:** White-Glove Museum Escort **₹${shippingPolicy.WHITE_GLOVE_FEE_INR}** (est. ${z.white_glove.minDays}–${z.white_glove.maxDays} business days); optional Raw Silk Gift Box **₹${shippingPolicy.RAW_SILK_BOX_FEE_INR}**; COD handling **₹${shippingPolicy.COD_SURCHARGE_INR}**.\n• **Tracking:** Real-time SMS and email tracking links are sent upon dispatch.`;
    suggestions = ['Return Policy', 'Payment Methods', 'How to buy?', 'Browse Shop'];
    return res.json({ reply, suggestions });
  }

  if (isPaymentMethodQuery(query)) {
    reply = `💳 **Payment Methods Accepted:**\n\n• **Instant UPI:** Google Pay, PhonePe, Paytm, BHIM.\n• **Cards & NetBanking:** Visa, MasterCard, RuPay, American Express, and all major Indian banks.\n• **Cash on Delivery (COD):** Available for orders up to ₹10,000.\n• **Direct Fair-Trade Payout:** 70% of your payment is credited directly into the master artisan's cluster bank account via automated payment splits.`;
    suggestions = ['70% Artisan Share', 'Shipping Info', 'Browse Shop', 'How to buy?'];
    return res.json({ reply, suggestions });
  }

  if (query.includes('70%') || query.includes('fair trade') || query.includes('artisan pay') || query.includes('artisan share') || query.includes('how artisans are paid') || query.includes('artisan ko')) {
    reply = `🏺 **Parampara 70% Direct Fair-Trade Model:**\n\nUnlike traditional commercial retail where middlemen take 60–80% of margins, Parampara operates on a transparent direct model:\n\n• **70% Direct to Artisan:** Credited immediately to the artisan cluster bank account.\n• **15% Raw Materials:** Dedicated to GI-grade pure natural dyes, mulberry silk, and metals.\n• **10% GI Provenance:** Covers physical certification testing, museum packaging & insurance.\n• **5% Apprentice Fund:** Invested in revival workshops for younger village weavers.`;
    suggestions = ['Browse Shop', 'GI Authenticity', 'Karnataka crafts', 'Kashmir Pashmina'];
    return res.json({ reply, suggestions });
  }

  if (query.includes('gi tag') || query.includes('authenticity') || query.includes('authentic') || query.includes('fake') || query.includes('certificate') || query.includes('asli') || query.includes('nakli') || query.includes('original')) {
    reply = `🏛️ **Official GI (Geographical Indication) Authenticity:**\n\n• **100% Certified Origin:** Every product is verified under the Geographical Indications of Goods Act 1999.\n• **Physical Provenance Certificate:** Every order includes an official numbered GI certificate stamped with the artisan cluster's registration.\n• **Counterfeit Protection:** We never sell powerloom copies or synthetic factory prints. A burn test, reverse weave inspection, and yarn audit guarantee 100% purity.`;
    suggestions = ['70% Artisan Share', 'Browse Shop', 'Return Policy', 'How to buy?'];
    return res.json({ reply, suggestions });
  }

  // ── 6. Specific Artisan Lookup: "who made [craft/product]?" ──
  if (query.includes('who made') || query.includes('artisan for') || query.includes('who makes') || query.includes('maker of') || query.includes('artisan of') || query.includes('kisne banaya')) {
    if (isDbConnected) {
      try {
        const craftKeywords = query.replace(/who|made|makes|artisan|for|the|of|this|piece|craft|kisne|banaya/gi, '').trim();
        if (craftKeywords.length > 2) {
          const safeCraftRx = new RegExp(escapeRegExp(craftKeywords), 'i');
          const product = await Product.findOne({
            inStock: { $ne: false },
            $or: [
              { craft: safeCraftRx },
              { name: safeCraftRx },
              { state: safeCraftRx }
            ]
          }).select('_id name state craft price artisan giTagged imageUrl').lean();
          if (product && product.artisan) {
            const masterpieceUrl = `masterpiece.html?id=${product._id}`;
            const safeImg = product.imageUrl || 'assets/products/blue_pottery_vase.webp';
            reply = `🎨 **Master Artisan Profile:**\n\n• **Craft:** ${product.craft} (${product.state})\n• **Master Artisan:** **${product.artisan}**\n• **Signature Piece:** [${product.name}](${masterpieceUrl})\n• **Price:** ₹${product.price.toLocaleString('en-IN')}\n\nUnder Parampara's direct fair-trade model, 70% of the purchase goes straight into this master artisan's cluster bank account.\n\n[action:product-card|${product._id}|${product.name.replace(/\|/g, '-')}|${product.price}|${product.state}|${product.craft.replace(/\|/g, '-')}|${product.artisan.replace(/\|/g, '-')}|${product.giTagged ? '1' : '0'}|${safeImg}|${masterpieceUrl}]`;
            suggestions = [`View ${product.craft}`, '70% Artisan Share', 'GI Authenticity', 'Other Crafts'];
            return res.json({ reply, suggestions });
          }
        }
      } catch (e) {}
    }
  }

  // ── 7. Provenance & Heritage Inquiries ──
  if (query.includes('provenance') || query.includes('cultural lore') || query.includes('history of these') || query.includes('story behind') || query.includes('itihas')) {
    const ctx = getRecentContext();
    const stateCapitalized = ctx.state ? ctx.state : 'Indian Heritage';
    reply = `📜 **Cultural Provenance & Heritage of ${stateCapitalized}:**\n\nEach certified piece is anchored in centuries of living artisan tradition:\n\n• **Generational Lineage:** Handcrafted using methods passed down through families for over 400+ years.\n• **Protected Guilds:** Authenticated under the GI Act 1999 to shield indigenous artisans from industrial machine copies.\n• **Direct Fair-Trade Payout:** 70% of every sale goes directly into the artisan cluster bank account.\n\nWould you like to explore available pieces in the **[${stateCapitalized} Shop](state_categories.html?name=${encodeURIComponent(stateCapitalized)})**?`;
    suggestions = [`Browse ${stateCapitalized}`, '70% Artisan Share', 'Return Policy', 'Other States'];
    return res.json({ reply, suggestions });
  }

  // ── 8. How to Buy / Purchase Follow-up ──
  if (query.includes('how to buy') || query.includes('how to order') || query.includes('how do i buy') || query.includes('how can i buy') || query.includes('how to purchase') || query.includes('where to buy') || query.includes('kaise khareede') || query.includes('kaise order')) {
    const ctx = getRecentContext();
    const stateCapitalized = ctx.state || '';
    const stateMention = stateCapitalized ? ` for **${stateCapitalized}** crafts` : '';
    reply = `🛍️ **How to Buy on Parampara${stateMention}:**\n\n1. **Direct from Chat:** Simply click the **➕ Add to Bag** button under any product card in this chat!\n2. **Explore Masterpiece Details:** Click any product title or card to view high-resolution photos, 360 viewer, and GI certificate details.\n3. **View Bag & Checkout:** Click the shopping bag icon in the top header or proceed directly to **[Checkout](checkout.html)**.\n\nEvery order includes an official physical GI Certificate and guarantees a 70% direct payment to the artisan!`;
    suggestions = ['View Shopping Bag', 'Payment Methods', 'Shipping Policy', 'Browse Shop'];
    return res.json({ reply, suggestions });
  }

  // ── 9. Search Reset & Conversational Context Resolution ──
  const turn = extractTurnIntent(rawMessage);

  if (turn.isReset) {
    if (sessionId) sessionContexts.delete(sessionId);
    reply = `🔄 **I have cleared your previous search filters** so we can start fresh.\n\nTell me a state (e.g., *Karnataka*, *Rajasthan*), a craft (*Blue Pottery*, *Channapatna*), or a budget (*crafts under ₹3,000*) to explore!`;
    suggestions = ['Crafts under ₹3,000', 'Karnataka crafts', 'Rajasthan Blue Pottery', 'Browse Shop'];
    return res.json({ reply, suggestions, contextReset: true });
  }

  if (turn.hasNegativePrice) {
    reply = `Please enter a valid positive budget amount in INR (for example, *"crafts under ₹1,000"* or *"between ₹500 and ₹2,000"*).`;
    suggestions = ['Crafts under ₹3,000', 'Crafts under ₹1,000', 'Browse Shop'];
    return res.json({ reply, suggestions });
  }

  if (turn.impossibleRange) {
    reply = `⚠️ **Conflicting price bounds:** ${turn.conflictNotice}\n\nPlease adjust either your minimum or maximum budget so I can search available crafts accurately.`;
    suggestions = ['Crafts between ₹500 and ₹2,000', 'Crafts under ₹3,000', 'Start over'];
    return res.json({ reply, suggestions });
  }

  // ── 10. Affirmative Follow-Ups ("yes", "show in shop", "browse") ──
  const isAffirmative = /^(yes|yeah|yep|sure|ok|okay|show me|take me there|view them|view in shop|browse|tell me more|yes please|show|see more|haan|dikhao)[\s.?!]*$/i.test(query)
    || query.includes('show in shop') || query.includes('view in shop') || query.includes('take me to') || query.includes('view these');

  if (isAffirmative && !turn.isPagination) {
    const ctx = buildSearchContextFromSession();
    if (ctx.state) {
      const statePage = ctx.state.toLowerCase() === 'karnataka' ? 'karnataka.html' : `state_categories.html?name=${encodeURIComponent(ctx.state)}`;
      reply = `✨ **Exploring ${ctx.state} Crafts:**\n\nYou can view all certified masterpieces from ${ctx.state} directly in our shop:\n\n• 🛍️ **[Browse ${ctx.state} Collection](${statePage})**\n• 🔍 **[Search all ${ctx.state} Crafts](search.html?state=${encodeURIComponent(ctx.state)})**\n\nEach order comes with an official GI Authenticity Certificate and guarantees a 70% direct payment to the master artisan!`;
      suggestions = [`More from ${ctx.state}`, 'Shipping Policy', 'Return Policy', 'Other States'];
    } else {
      reply = `✨ You can explore our complete curated collection of authentic GI-tagged masterpieces:\n\n• 🛍️ **[Open Full Shop Catalog](search.html)**\n• 🗺️ **[Explore 28 States Interactive Map](states.html)**\n• 📜 **[Meet Our Master Artisans](artisans.html)**\n\nWould you like recommendations for a specific craft, state, or occasion (e.g., wedding gifts, home decor)?`;
      suggestions = ['Karnataka products', 'Banarasi Silk', 'Darjeeling Tea', 'How to buy?'];
    }
    return res.json({ reply, suggestions });
  }

  // ── 11. Shared Catalogue Search (MongoDB + Local GI Fallback + Outage Handling) ──
  const baseCtx = buildSearchContextFromSession();
  const activeCtx = applyTurnToContext(baseCtx, turn);
  const hasSearchCriteria = Boolean(
    activeCtx.state
    || activeCtx.craft
    || activeCtx.queryText
    || activeCtx.minPrice !== null
    || activeCtx.maxPrice !== null
    || turn.isPagination
  );

  if (hasSearchCriteria) {
    saveSessionContext(activeCtx);

    let sortOption = 'default';
    if (query.includes('most expensive') || query.includes('luxury') || query.includes('premium') || query.includes('highest price') || query.includes('mehenga')) {
      sortOption = 'price-desc';
    } else if (activeCtx.minPrice !== null || activeCtx.maxPrice !== null || query.includes('cheapest') || query.includes('lowest price') || query.includes('sasta')) {
      sortOption = 'price-asc';
    }

    const skipOffset = turn.isPagination ? activeCtx.alreadyShownCount : 0;
    const pageSize = 4;
    const pageNumber = Math.floor(skipOffset / pageSize) + 1;

    const filterOptions = {
      q: activeCtx.queryText || activeCtx.craft || '',
      state: activeCtx.state || '',
      minPrice: activeCtx.minPrice,
      minInclusive: activeCtx.minInclusive,
      maxPrice: activeCtx.maxPrice,
      maxInclusive: activeCtx.maxInclusive,
      sort: sortOption,
      page: pageNumber,
      limit: pageSize
    };

    let matchedProducts = [];
    let totalMatching = 0;
    let usedFallback = false;
    let catalogueFailed = false;

    if (isDbConnected) {
      try {
        const { mongoQuery, sortSpec } = buildMongoQuery(filterOptions);
        const [counted, rawDocs] = await Promise.all([
          Product.countDocuments(mongoQuery).maxTimeMS(2000),
          Product.find(mongoQuery)
            .sort(sortSpec)
            .skip(skipOffset)
            .limit(pageSize)
            .select('_id name state craft category price artisan giTagged inStock imageUrl')
            .lean()
            .maxTimeMS(2000)
        ]);

        let dbSeeded = counted > 0;
        if (!dbSeeded) {
          const dbHasProducts = await Product.estimatedDocumentCount().maxTimeMS(2000);
          dbSeeded = dbHasProducts > 0;
        }

        if (dbSeeded) {
          totalMatching = counted;
          matchedProducts = rawDocs.map(normalizeProduct);
        } else {
          usedFallback = true;
        }
      } catch (dbErr) {
        console.warn('MongoDB chat query failed, falling back to local GI archive:', dbErr.message);
        usedFallback = true;
      }
    } else {
      usedFallback = true;
    }

    if (usedFallback) {
      try {
        const fallbackItems = getFallbackCatalog();
        if (!Array.isArray(fallbackItems) || fallbackItems.length === 0) {
          catalogueFailed = true;
        } else {
          const fbResult = queryCatalogItems(fallbackItems, filterOptions);
          matchedProducts = fbResult.products;
          totalMatching = fbResult.total;
        }
      } catch (fbErr) {
        console.warn('Local GI fallback catalog unavailable:', fbErr.message);
        catalogueFailed = true;
      }
    }

    if (catalogueFailed) {
      reply = `⚠️ **Catalogue Temporarily Unavailable:** I couldn't reach our product catalogue to verify current items, prices, and availability.\n\nPlease retry in a moment, or visit the **[Shop Catalog](search.html)** directly.`;
      suggestions = ['Retry search', 'Browse Shop', 'Return Policy'];
      return res.json({ reply, suggestions, source: 'unavailable', catalogueUnavailable: true });
    }

    const formatBudgetSummary = () => {
      if (activeCtx.minPrice !== null && activeCtx.maxPrice !== null) {
        return ` priced between ₹${activeCtx.minPrice.toLocaleString('en-IN')} and ₹${activeCtx.maxPrice.toLocaleString('en-IN')}`;
      }
      if (activeCtx.maxPrice !== null) {
        const word = activeCtx.maxInclusive ? 'at most' : 'under';
        return ` ${word} ₹${activeCtx.maxPrice.toLocaleString('en-IN')}`;
      }
      if (activeCtx.minPrice !== null) {
        const word = activeCtx.minInclusive ? 'at least' : 'above';
        return ` ${word} ₹${activeCtx.minPrice.toLocaleString('en-IN')}`;
      }
      return '';
    };

    if (matchedProducts.length > 0) {
      const stateName = activeCtx.state || matchedProducts[0].state;
      const productItemsText = matchedProducts.map((p) => {
        const prodId = String(p._id || p.id);
        const masterpieceUrl = `masterpiece.html?id=${prodId}`;
        const safeName = (p.name || '').replace(/\|/g, '-');
        const safeCraft = (p.craft || 'Heritage Craft').replace(/\|/g, '-');
        const safeArtisan = (p.artisan || 'Master Artisan Guild').replace(/\|/g, '-');
        const safeImg = p.imageUrl || 'assets/products/blue_pottery_vase.webp';
        return `[action:product-card|${prodId}|${safeName}|${p.price}|${p.state}|${safeCraft}|${safeArtisan}|${p.giTagged ? '1' : '0'}|${safeImg}|${masterpieceUrl}]`;
      }).join('\n\n');

      const budgetPrefix = formatBudgetSummary();
      const statePrefix = activeCtx.state ? ` from **${activeCtx.state}**` : '';
      const pageNotice = turn.isPagination ? ` (Showing ${skipOffset + 1}–${skipOffset + matchedProducts.length} of ${totalMatching})` : '';
      const shopSearchParams = new URLSearchParams();
      if (activeCtx.queryText) shopSearchParams.set('q', activeCtx.queryText);
      if (activeCtx.state) shopSearchParams.set('state', activeCtx.state);
      const shopLink = `search.html${shopSearchParams.toString() ? '?' + shopSearchParams.toString() : ''}`;

      const fallbackNotice = usedFallback
        ? `\n\n*Note: Live database is currently offline; showing verified items from our local GI archive (live stock availability cannot be verified).*`
        : '';

      const queryLang = detectQueryLanguage(rawMessage);
      let introLine = `Here are certified heritage masterpieces${statePrefix}${budgetPrefix} from our **${usedFallback ? 'local GI archive' : 'live product catalog'}**${pageNotice}:`;
      if (queryLang === 'marathi') {
        introLine = `येथे आपल्या शोधाशी जुळणाऱ्या अस्सल हस्तकला वस्तू${statePrefix}${budgetPrefix} (**${usedFallback ? 'स्थानिक GI संग्रह' : 'थेट कॅटलॉग'}**)${pageNotice} आहेत:`;
      } else if (queryLang === 'kannada') {
        introLine = `ನಿಮ್ಮ ಹುಡುಕಾಟಕ್ಕೆ ಹೊಂದುವ ಅಧಿಕೃತ ಕರಕುಶಲ ವಸ್ತುಗಳು${statePrefix}${budgetPrefix} (**${usedFallback ? 'ಸ್ಥಳೀಯ GI ಸಂಗ್ರಹ' : 'ಲೈವ್ ಕ್ಯಾಟಲಾಗ್'}**)${pageNotice} ಇಲ್ಲಿವೆ:`;
      } else if (queryLang === 'hinglish') {
        introLine = `Aapki pasand ke mutabik pramanit hastashilp kalakritiyan${statePrefix}${budgetPrefix} (**${usedFallback ? 'local GI archive' : 'live product catalog'}**)${pageNotice} yahan hain:`;
      }

      reply = `${introLine}\n\n${productItemsText}${fallbackNotice}\n\nEvery piece guarantees a 70% direct payment to the master artisan. Click **View Piece** for GI provenance or **[Browse all ${totalMatching} matching results in Shop](${shopLink})**.`;
      suggestions = [
        totalMatching > (skipOffset + matchedProducts.length) ? 'Show more crafts' : `🛍️ View all ${stateName}`,
        'Only from Karnataka',
        'Show all states again',
        'Clear my previous search'
      ];
      return res.json({
        reply,
        suggestions,
        language: queryLang,
        source: usedFallback ? 'fallback' : 'database',
        total: totalMatching
      });
    }

    if (turn.isPagination && totalMatching > 0 && skipOffset >= totalMatching) {
      const stateName = activeCtx.state || 'this collection';
      reply = `🏺 **You have viewed all ${totalMatching} certified masterpieces from ${stateName}!**\n\nWould you like to remove filters, explore another state, or start over?`;
      suggestions = ['Show all states again', 'Clear my previous search', 'Browse Shop'];
      return res.json({ reply, suggestions, source: usedFallback ? 'fallback' : 'database', total: totalMatching });
    }

    // Genuine empty search result (catalogue succeeded, 0 matches)
    const criteriaDesc = [
      activeCtx.queryText ? `"${activeCtx.queryText}"` : null,
      activeCtx.state ? `in ${activeCtx.state}` : null,
      formatBudgetSummary().trim() || null
    ].filter(Boolean).join(' ');

    const emptyLang = detectQueryLanguage(rawMessage);
    if (emptyLang === 'marathi') {
      reply = `सध्या ${criteriaDesc || 'या शोधासाठी'} उपलब्ध हस्तकला वस्तू आढळल्या नाहीत.\n\nमी आपल्या बजेटबाहेरील वस्तू दाखवणार नाही. आपण बजेट वाढवून किंवा राज्य फिल्टर काढून पुन्हा शोधू शकता.`;
    } else if (emptyLang === 'kannada') {
      reply = `ಪ್ರಸ್ತುತ ${criteriaDesc || 'ಈ ಹುಡುಕಾಟಕ್ಕೆ'} ಲಭ್ಯವಿರುವ ಕರಕುಶಲ ವಸ್ತುಗಳು ಕಂಡುಬಂದಿಲ್ಲ.\n\nನಿಮ್ಮ ಬಜೆಟ್ ಮೀರಿದ ವಸ್ತುಗಳನ್ನು ನಾನು ತೋರಿಸುವುದಿಲ್ಲ. ನೀವು ಬಜೆಟ್ ಹೆಚ್ಚಿಸಿ ಅಥವಾ ರಾಜ್ಯ ಫಿಲ್ಟರ್ ತೆಗೆದು ಮತ್ತೆ ಹುಡುಕಬಹುದು.`;
    } else if (emptyLang === 'hinglish') {
      reply = `Abhi ${criteriaDesc || 'is khoj'} ke liye koi uplabdh kalakriti nahi mili.\n\nMain aapke budget ke bahar ke products nahi dikhaunga. Aap budget badha kar ya state filter hata kar dubara try kar sakte hain.`;
    } else {
      reply = `I couldn't find any available crafts matching ${criteriaDesc || 'that request'} right now.\n\nI will not show items outside your budget. You can try broadening your budget, removing the state filter, or starting a fresh search.`;
    }
    suggestions = ['Show all states again', 'Crafts under ₹3,000', 'Clear my previous search', 'Browse Shop'];
    return res.json({
      reply,
      suggestions,
      language: emptyLang,
      source: usedFallback ? 'fallback' : 'database',
      total: 0
    });
  }

  // ── 12. Fallback Heritage Knowledge (Strict Parampara Mitra Identity) ──
  reply = `Namaste! I am **Parampara Mitra**, your AI shopping concierge for authentic Indian heritage handicrafts.\n\nWe directly connect you with verified master artisans across India's 28 states with 100% GI provenance certification and 70% direct artisan payouts.\n\nHow can I help you today? You can ask me:\n• To find products from any state (e.g. *Karnataka*, *Kashmir*, *Rajasthan*)\n• For budget recommendations (e.g. *Crafts under ₹3,000*)\n• Check what is in your bag (e.g. *What's in my bag?*)\n• Track your order (e.g. *Track order PAR-2026-XXXX*)\n• About store policies like shipping, delivery, or returns.`;
  suggestions = ['Karnataka products', 'Crafts under ₹3,000', 'What is in my bag?', 'Track my order'];

  return res.json({ reply, suggestions });
});

module.exports = router;
