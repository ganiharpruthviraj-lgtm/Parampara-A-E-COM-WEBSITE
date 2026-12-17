'use strict';

/**
 * Shared immutable GI fallback catalogue loader & O(1) lookup index.
 * Eliminates repeated synchronous fs.readFileSync + JSON.parse calls across
 * products.js, chat.js, gi.js, orders.js, and saathiService.js.
 */

const fs = require('fs');
const path = require('path');
const { buildCatalogVocabulary } = require('../services/catalogService');

const GI_DATA_PATH = path.join(__dirname, '../data/gi-database.json');

let GI_DATA = [];
const GI_BY_EXACT_KEY = new Map();
const GI_BY_CLEAN_KEY = new Map();
let GI_VOCABULARY = null;

function cleanKey(val) {
  return String(val || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
}

function loadOnce() {
  try {
    const parsed = JSON.parse(fs.readFileSync(GI_DATA_PATH, 'utf-8'));
    GI_DATA = Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('Could not load gi-database.json:', err.message);
    GI_DATA = [];
  }

  GI_BY_EXACT_KEY.clear();
  GI_BY_CLEAN_KEY.clear();

  for (const item of GI_DATA) {
    if (!item) continue;
    const keys = [item.id, item._id, item.giNumber, item.giTag].filter(Boolean);
    for (const k of keys) {
      const exact = String(k).trim();
      if (exact && !GI_BY_EXACT_KEY.has(exact)) {
        GI_BY_EXACT_KEY.set(exact, item);
      }
      const cleaned = cleanKey(exact);
      if (cleaned && !GI_BY_CLEAN_KEY.has(cleaned)) {
        GI_BY_CLEAN_KEY.set(cleaned, item);
      }
    }
  }
  // Preserve legacy GI-001 alias in routes/gi.js
  if (GI_BY_EXACT_KEY.has('hp-kullu-shawl-01') && !GI_BY_EXACT_KEY.has('GI-001')) {
    GI_BY_EXACT_KEY.set('GI-001', GI_BY_EXACT_KEY.get('hp-kullu-shawl-01'));
  }

  GI_VOCABULARY = buildCatalogVocabulary(GI_DATA);
}

loadOnce();

function getGiCatalog() {
  return GI_DATA;
}

function findGiItemById(rawId, { fuzzyClean = false } = {}) {
  if (!rawId) return null;
  const key = String(rawId).trim();
  if (GI_BY_EXACT_KEY.has(key)) return GI_BY_EXACT_KEY.get(key);
  if (fuzzyClean) {
    const cleaned = cleanKey(key);
    if (cleaned && GI_BY_CLEAN_KEY.has(cleaned)) return GI_BY_CLEAN_KEY.get(cleaned);
  }
  return null;
}

function getGiVocabulary() {
  if (!GI_VOCABULARY) {
    GI_VOCABULARY = buildCatalogVocabulary(GI_DATA);
  }
  return GI_VOCABULARY;
}

module.exports = {
  getGiCatalog,
  findGiItemById,
  getGiVocabulary
};
