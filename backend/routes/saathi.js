const express = require('express');
const router = express.Router();

const {
  KNOWLEDGE_BASE,
  getAllCatalogSummary,
  resolveProductContext,
  retrieveKnowledgeRecord,
  calculateIllustrativeArtisanEstimate,
  buildSourceReferences,
  updateSessionContext,
  generateSaathiAnswer
} = require('../services/saathiService');

/**
 * POST /api/saathi/chat
 * Source-grounded Saathi endpoint with product context resolution & session isolation
 */
router.post('/chat', async (req, res) => {
  try {
    const { message, productId, sessionId, context, language } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ success: false, errorCode: 'MISSING_MESSAGE', message: 'Message query is required.' });
    }

    const ctxObj = context && typeof context === 'object' ? context : {};
    const resolvedId = productId || ctxObj.productId || ctxObj.id || null;

    const productContext = await resolveProductContext({
      productId: resolvedId,
      state: ctxObj.state || ctxObj.currentStateId,
      craft: ctxObj.craft || ctxObj.craftCategory,
      simulatorProduct: ctxObj.simulatorProduct
    });

    if (!productContext.found) {
      const status = productContext.errorCode === 'RETRIEVAL_UNAVAILABLE' ? 503 : 404;
      return res.status(status).json({
        success: false,
        errorCode: productContext.errorCode || 'PRODUCT_NOT_FOUND',
        message: productContext.message || 'Unable to resolve product context.'
      });
    }

    const sessionKey = sessionId || req.headers['x-session-id'] || 'anonymous';
    const sessionState = updateSessionContext(sessionKey, productContext.product.id);
    const knowledge = retrieveKnowledgeRecord(productContext.product);
    const answer = generateSaathiAnswer({ message, productContext, knowledge });

    return res.json({
      success: true,
      timestamp: new Date().toISOString(),
      sessionId: sessionKey,
      language: language || 'en',
      product: {
        id: productContext.product.id,
        name: productContext.product.name,
        price: productContext.product.price,
        state: productContext.product.state,
        district: productContext.product.district || null,
        craft: productContext.product.craft,
        category: productContext.product.category || null,
        artisan: productContext.product.artisan || null,
        giNumber: productContext.product.giNumber || null,
        imageUrl: productContext.product.imageUrl || null,
        sourceType: productContext.product.sourceType
      },
      isDemo: Boolean(productContext.isDemo),
      isOfflineFallback: Boolean(productContext.isOfflineFallback),
      previousContextCleared: sessionState.previousContextCleared,
      ...answer
    });
  } catch (error) {
    console.error('Saathi API Error:', error);
    return res.status(500).json({
      success: false,
      errorCode: 'INTERNAL_ERROR',
      message: 'Failed to process Saathi query.'
    });
  }
});

/**
 * GET /api/saathi/products
 * Returns live catalog summary + clearly tagged simulator demo items
 */
router.get('/products', (req, res) => {
  try {
    const summary = getAllCatalogSummary();
    return res.json({ success: true, ...summary });
  } catch (error) {
    return res.status(503).json({ success: false, errorCode: 'RETRIEVAL_UNAVAILABLE', message: 'Catalogue unavailable.' });
  }
});

/**
 * GET /api/saathi/context/:productId
 * Resolves a single product context, sources, and illustrative artisan share
 */
router.get('/context/:productId', async (req, res) => {
  const productContext = await resolveProductContext({ productId: req.params.productId });
  if (!productContext.found) {
    const status = productContext.errorCode === 'RETRIEVAL_UNAVAILABLE' ? 503 : 404;
    return res.status(status).json({ success: false, errorCode: productContext.errorCode, message: productContext.message });
  }
  const knowledge = retrieveKnowledgeRecord(productContext.product);
  const sources = buildSourceReferences(productContext, knowledge);
  const artisanEstimate = calculateIllustrativeArtisanEstimate(productContext.product.price, productContext.isDemo);
  return res.json({
    success: true,
    product: productContext.product,
    isDemo: Boolean(productContext.isDemo),
    isOfflineFallback: Boolean(productContext.isOfflineFallback),
    sources,
    artisanEstimate
  });
});

/**
 * GET /api/saathi/knowledge
 */
router.get('/knowledge', (req, res) => {
  res.json({
    success: true,
    knowledgeBase: KNOWLEDGE_BASE
  });
});

/**
 * GET /api/saathi/economics
 * Illustrative 70% pre-discount calculation (clearly marked as estimate)
 */
router.get('/economics', (req, res) => {
  const rawPrice = req.query.price;
  const economics = calculateIllustrativeArtisanEstimate(rawPrice);
  if (economics.amount === null) {
    return res.status(400).json({ success: false, errorCode: 'INVALID_PRICE', message: economics.note });
  }
  return res.json({
    success: true,
    economics
  });
});

module.exports = router;
module.exports.generateGroundedResponse = (query, context = {}) => {
  const knowledge = retrieveKnowledgeRecord(context);
  return generateSaathiAnswer({
    message: query,
    productContext: { found: true, product: context, isDemo: Boolean(context.isDemo), isOfflineFallback: false },
    knowledge
  });
};
