/**
 * ============================================================================
 * FILE: backend/services/catalogService.js
 * MODULE: Shared Catalogue Search, Normalization, Ranking & Budget Engine
 * PROJECT: Parampara — Sovereign Indian Heritage & GI Craft Marketplace
 * ============================================================================
 *
 * PURPOSE:
 * Provides a single reusable UMD search, relevance-ranking, typo-suggestion,
 * and budget-filtering engine shared by the Express API (MongoDB queries and
 * JSON fallback) and the storefront offline fallback.
 *
 * CAPABILITIES:
 * - Parses natural-language price limits with strict (<) vs inclusive (<=) bounds
 * - Guards against treating dimensions, years, quantities, or IDs as prices
 * - Compares prices in integer minor units (paise) before ranking and pagination
 * - Deterministic 6-tier relevance ranking with stable tie-breaking
 * - Separates direct matches from related ("You May Also Like") items
 * - Lightweight Damerau-Levenshtein typo tolerance with "Did you mean?" suggestions
 * - Normalizes inconsistent GI catalog fields (name/title, image/imageUrl, craft/giTag)
 * ============================================================================
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ParamparaCatalog = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const REGION_STATES = {
    'North India': [
      'Himachal Pradesh', 'Jammu and Kashmir', 'Jammu & Kashmir', 'Ladakh',
      'Punjab', 'Haryana', 'Uttarakhand', 'Uttar Pradesh', 'Delhi', 'Chandigarh'
    ],
    'South India': [
      'Karnataka', 'Kerala', 'Tamil Nadu', 'Andhra Pradesh', 'Telangana', 'Puducherry'
    ],
    'West India': [
      'Rajasthan', 'Gujarat', 'Maharashtra', 'Goa', 'Dadra and Nagar Haveli', 'Daman and Diu'
    ],
    'East India': [
      'Odisha', 'West Bengal', 'Bihar', 'Jharkhand', 'Chhattisgarh', 'Madhya Pradesh'
    ],
    'Northeast India': [
      'Sikkim', 'Arunachal Pradesh', 'Assam', 'Meghalaya', 'Nagaland', 'Manipur', 'Mizoram', 'Tripura'
    ]
  };

  const CATEGORY_SYNONYMS = {
    'toys': ['wood', 'toy', 'doll', 'folk', 'home'],
    'home decor': ['home', 'decor', 'rug', 'metal', 'clay', 'wood', 'folk', 'ceramic'],
    'home décor': ['home', 'decor', 'rug', 'metal', 'clay', 'wood', 'folk', 'ceramic'],
    'art & paintings': ['paint', 'art', 'folk'],
    'paintings & art': ['paint', 'art', 'folk'],
    'textiles & weaves': ['textile', 'weave', 'handloom', 'embroid', 'rug', 'shawl', 'saree', 'silk'],
    'textiles & clothing': ['textile', 'weave', 'handloom', 'embroid', 'shawl', 'saree'],
    'jewelry & ornaments': ['jewel', 'ornament', 'adornment', 'silver', 'gold'],
    'jewelry & bangles': ['jewel', 'ornament', 'adornment'],
    'pottery & ceramics': ['pottery', 'ceramic', 'clay', 'terracotta'],
    'metalwork': ['metal', 'brass', 'dokra', 'bidri'],
    'natural wellness': ['natural', 'wellness', 'beverage', 'spice', 'oil', 'tea', 'agricult'],
    'food & sweets': ['natural', 'wellness', 'beverage', 'spice', 'agricult'],
    'agricultural products': ['natural', 'wellness', 'beverage', 'spice', 'agricult'],
    'natural beauty products': ['natural', 'wellness', 'oil'],
    'wooden crafts': ['wood', 'toy', 'doll', 'bamboo', 'cane'],
    'gift collections': ['gift', 'decor', 'toy', 'jewel', 'textile']
  };

  const STOP_WORDS = new Set([
    'a', 'an', 'and', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with',
    'me', 'show', 'find', 'get', 'give', 'crafts', 'craft', 'products', 'product',
    'items', 'item', 'price', 'budget', 'rupees', 'rupee', 'rupaye', 'rupay', 'rs', 'inr',
    'ke', 'se', 'andar', 'kam', 'tak', 'ka', 'ki', 'dikhao'
  ]);

  const DOMAIN_VOCAB_SEEDS = [
    'karnataka', 'rajasthan', 'kashmir', 'maharashtra', 'gujarat', 'odisha', 'assam',
    'kerala', 'bihar', 'punjab', 'telangana', 'chhattisgarh', 'jharkhand', 'uttarakhand',
    'jaipur', 'channapatna', 'bidriware', 'banarasi', 'pashmina', 'patola', 'pattachitra',
    'madhubani', 'chikankari', 'kalamkari', 'dokra', 'terracotta', 'meenakari', 'kanchipuram',
    'sambalpuri', 'phulkari', 'kolhapuri', 'thanjavur', 'pottery', 'handicrafts', 'dolls',
    'toys', 'vase', 'shawl', 'saree', 'silk', 'jewelry', 'wood', 'brass', 'silver'
  ];

  const VOCAB_CACHE = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function toMinorUnits(inrValue) {
    const num = Number(inrValue);
    if (!Number.isFinite(num)) return null;
    return Math.round(num * 100);
  }

  function formatINR(inrValue) {
    return Number(inrValue).toLocaleString('en-IN');
  }

  /**
   * Parse explicit price numbers from UI/query inputs; returns null for empty,
   * non-numeric, or negative values.
   */
  function parsePriceNumber(rawValue) {
    if (rawValue === null || rawValue === undefined) return null;
    const cleaned = String(rawValue)
      .replace(/₹|rs\.?|inr/gi, '')
      .replace(/,/g, '')
      .trim();
    if (!cleaned || !/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num < 0) return null;
    return Math.round(num);
  }

  /**
   * Parses natural-language price phrases while preserving non-price numbers
   * such as dimensions (12x8, 10cm), volumes (250ml), years (1944), and IDs (GI-34).
   */
  function parseBudgetQuery(rawQuery) {
    if (!rawQuery || typeof rawQuery !== 'string') {
      return {
        originalQuery: '',
        cleanedQuery: '',
        minPrice: null,
        minInclusive: true,
        maxPrice: null,
        maxInclusive: true,
        extractedPhrases: []
      };
    }

    let working = rawQuery;
    let minPrice = null;
    let minInclusive = true;
    let maxPrice = null;
    let maxInclusive = true;
    const extractedPhrases = [];

    const unitSuffixGuard = '(?!\\s*(?:ml|l|litre|liters|g|gm|grams|kg|cm|mm|m|ft|inch|inches|in|x\\s*\\d|%|st|nd|rd|th|pcs|pieces|items|pack|sets|yr|yrs|years)\\b)';
    const numGroup = '(\\d[\\d,]*(?:\\.\\d+)?)' + unitSuffixGuard;
    const currencyOpt = '(?:(?:rs\\.?|inr|₹)\\s*)?';

    const applyMax = (val, inclusive, matchedText) => {
      const parsed = parsePriceNumber(val);
      if (parsed === null) return;
      if (maxPrice === null || parsed < maxPrice || (parsed === maxPrice && !inclusive)) {
        maxPrice = parsed;
        maxInclusive = inclusive;
      }
      extractedPhrases.push(matchedText.trim());
    };

    const applyMin = (val, inclusive, matchedText) => {
      const parsed = parsePriceNumber(val);
      if (parsed === null) return;
      if (minPrice === null || parsed > minPrice || (parsed === minPrice && !inclusive)) {
        minPrice = parsed;
        minInclusive = inclusive;
      }
      extractedPhrases.push(matchedText.trim());
    };

    // 1. Range: "between ₹500 and ₹2000" / "from 500 to 2000"
    const rangeRegex = new RegExp(
      '(?:^|[\\s,;(])((?:between|from)\\s+' + currencyOpt + numGroup + '\\s+(?:and|to|-)\\s+' + currencyOpt + numGroup + '(?:\\s*(?:rupees|rs\\.?|inr))?)(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(rangeRegex, (full, clause, lowRaw, highRaw) => {
      const low = parsePriceNumber(lowRaw);
      const high = parsePriceNumber(highRaw);
      if (low !== null && high !== null) {
        const orderedLow = Math.min(low, high);
        const orderedHigh = Math.max(low, high);
        applyMin(orderedLow, true, clause);
        applyMax(orderedHigh, true, clause);
        return ' ';
      }
      return full;
    });

    // 2. Strict upper bound: "under ₹3,000", "below Rs. 1000", "less than 2000"
    const strictUpperRegex = new RegExp(
      '(?:^|[\\s,;(])((?:under|below|less\\s+than|cheaper\\s+than|lower\\s+than)\\s+' + currencyOpt + numGroup + '(?:\\s*(?:rupees?|rupaye|rupay|rs\\.?|inr))?)(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(strictUpperRegex, (full, clause, valRaw) => {
      applyMax(valRaw, false, clause);
      return ' ';
    });

    // 2b. Hinglish strict upper bound: "1000 rupaye ke andar", "1000 se kam", "₹1000 ke andar"
    const hinglishStrictUpperRegex = new RegExp(
      '(?:^|[\\s,;(])(' + currencyOpt + numGroup + '(?:\\s*(?:rupees?|rupaye|rupay|rs\\.?|inr))?\\s*(?:ke\\s+andar|se\\s+kam))(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(hinglishStrictUpperRegex, (full, clause, valRaw) => {
      applyMax(valRaw, false, clause);
      return ' ';
    });

    // 3. Inclusive upper bound: "at most ₹950", "up to ₹1500", "upto 950", "within ₹1,000", "max 950"
    const inclusiveUpperRegex = new RegExp(
      '(?:^|[\\s,;(])((?:at\\s+most|up\\s+to|upto|within|not\\s+more\\s+than|max(?:imum)?(?:\\s+price)?)\\s+' + currencyOpt + numGroup + '(?:\\s*(?:rupees?|rupaye|rupay|rs\\.?|inr))?)(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(inclusiveUpperRegex, (full, clause, valRaw) => {
      applyMax(valRaw, true, clause);
      return ' ';
    });

    // 3b. Hinglish inclusive upper bound: "1000 rupaye tak", "₹1000 tak"
    const hinglishInclusiveUpperRegex = new RegExp(
      '(?:^|[\\s,;(])(' + currencyOpt + numGroup + '(?:\\s*(?:rupees?|rupaye|rupay|rs\\.?|inr))?\\s*tak)(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(hinglishInclusiveUpperRegex, (full, clause, valRaw) => {
      applyMax(valRaw, true, clause);
      return ' ';
    });

    // 4. Strict lower bound: "above ₹1000", "over Rs. 1000", "more than 1000"
    const strictLowerRegex = new RegExp(
      '(?:^|[\\s,;(])((?:above|over|more\\s+than|greater\\s+than|costlier\\s+than|higher\\s+than)\\s+' + currencyOpt + numGroup + '(?:\\s*(?:rupees|rs\\.?|inr))?)(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(strictLowerRegex, (full, clause, valRaw) => {
      applyMin(valRaw, false, clause);
      return ' ';
    });

    // 5. Inclusive lower bound: "at least ₹1000", "min 500", "minimum 500"
    const inclusiveLowerRegex = new RegExp(
      '(?:^|[\\s,;(])((?:at\\s+least|min(?:imum)?(?:\\s+price)?|starting\\s+(?:at|from))\\s+' + currencyOpt + numGroup + '(?:\\s*(?:rupees|rs\\.?|inr))?)(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(inclusiveLowerRegex, (full, clause, valRaw) => {
      applyMin(valRaw, true, clause);
      return ' ';
    });

    const cleanedQuery = working
      .replace(/\s+/g, ' ')
      .replace(/^[\s,;-]+|[\s,;-]+$/g, '')
      .trim();

    return {
      originalQuery: rawQuery.trim(),
      cleanedQuery,
      minPrice,
      minInclusive,
      maxPrice,
      maxInclusive,
      extractedPhrases
    };
  }

  /**
   * Combines natural-language budget bounds with explicit UI/query price controls.
   * Explicit UI minPrice / maxPrice inputs are inclusive.
   */
  function resolveBudgetConstraints(options = {}) {
    const parsed = parseBudgetQuery(options.q || '');
    const manualMin = parsePriceNumber(options.minPrice);
    const manualMax = parsePriceNumber(options.maxPrice);
    const manualMinInc = options.minInclusive !== undefined ? Boolean(options.minInclusive) : true;
    const manualMaxInc = options.maxInclusive !== undefined ? Boolean(options.maxInclusive) : true;

    let minPrice = parsed.minPrice;
    let minInclusive = parsed.minInclusive;
    let maxPrice = parsed.maxPrice;
    let maxInclusive = parsed.maxInclusive;
    let hasConflict = false;
    const notices = [];

    if (manualMax !== null) {
      if (parsed.maxPrice !== null) {
        if (manualMax < parsed.maxPrice) {
          hasConflict = true;
          maxPrice = manualMax;
          maxInclusive = manualMaxInc;
          notices.push(
            `Applied stricter ₹ Max filter (up to ₹${formatINR(manualMax)}) over search text limit (₹${formatINR(parsed.maxPrice)}).`
          );
        } else if (parsed.maxPrice < manualMax) {
          hasConflict = true;
          maxPrice = parsed.maxPrice;
          maxInclusive = parsed.maxInclusive;
          const label = parsed.maxInclusive ? 'at most' : 'under';
          notices.push(
            `Applied stricter search limit (${label} ₹${formatINR(parsed.maxPrice)}) over ₹ Max filter (₹${formatINR(manualMax)}).`
          );
        } else if (!parsed.maxInclusive || !manualMaxInc) {
          if (parsed.maxInclusive !== manualMaxInc) hasConflict = true;
          maxPrice = parsed.maxPrice;
          maxInclusive = false;
          if (hasConflict) {
            notices.push(
              `Applied stricter search limit (under ₹${formatINR(parsed.maxPrice)}) alongside ₹ Max filter.`
            );
          }
        }
      } else {
        maxPrice = manualMax;
        maxInclusive = manualMaxInc;
      }
    }

    if (manualMin !== null) {
      if (parsed.minPrice !== null) {
        if (manualMin > parsed.minPrice) {
          hasConflict = true;
          minPrice = manualMin;
          minInclusive = manualMinInc;
          notices.push(
            `Applied stricter ₹ Min filter (at least ₹${formatINR(manualMin)}) over search text limit (₹${formatINR(parsed.minPrice)}).`
          );
        } else if (parsed.minPrice > manualMin) {
          hasConflict = true;
          minPrice = parsed.minPrice;
          minInclusive = parsed.minInclusive;
          const label = parsed.minInclusive ? 'at least' : 'above';
          notices.push(
            `Applied stricter search limit (${label} ₹${formatINR(parsed.minPrice)}) over ₹ Min filter (₹${formatINR(manualMin)}).`
          );
        } else if (!parsed.minInclusive || !manualMinInc) {
          if (parsed.minInclusive !== manualMinInc) hasConflict = true;
          minPrice = parsed.minPrice;
          minInclusive = false;
          if (hasConflict) {
            notices.push(
              `Applied stricter search limit (above ₹${formatINR(parsed.minPrice)}) alongside ₹ Min filter.`
            );
          }
        }
      } else {
        minPrice = manualMin;
        minInclusive = manualMinInc;
      }
    }

    let impossibleRange = false;
    if (minPrice !== null && maxPrice !== null) {
      if (minPrice > maxPrice || (minPrice === maxPrice && (!minInclusive || !maxInclusive))) {
        hasConflict = true;
        impossibleRange = true;
        notices.push(
          `Conflicting price bounds: minimum ₹${formatINR(minPrice)} leaves no room below maximum ₹${formatINR(maxPrice)}.`
        );
      }
    }

    return {
      originalQuery: parsed.originalQuery,
      cleanedQuery: parsed.cleanedQuery,
      parsedBudget: parsed,
      manualMin,
      manualMax,
      minPrice,
      minInclusive,
      maxPrice,
      maxInclusive,
      hasConflict,
      impossibleRange,
      conflictNotice: notices.length > 0 ? notices.join(' ') : null
    };
  }

  function inferRegionFromState(stateName) {
    if (!stateName) return 'India';
    const lower = String(stateName).toLowerCase().trim();
    for (const [region, states] of Object.entries(REGION_STATES)) {
      if (states.some(s => lower.includes(s.toLowerCase()))) {
        return region;
      }
    }
    return 'India';
  }

  function normalizeProduct(item) {
    if (!item || typeof item !== 'object') return null;
    const plain = typeof item.toObject === 'function' ? item.toObject() : item;
    const resolvedName = plain.name || plain.title || 'Heritage Craft';
    const resolvedImage = plain.imageUrl || plain.image || '';
    const resolvedGiTag = plain.giTag || (plain.giTagged === false ? 'Heritage Craft' : 'GI Registered');
    const resolvedCraft = plain.craft || plain.giTag || resolvedGiTag;
    const resolvedArtisan = plain.artisan || plain.applicant || 'Master Artisan Guild';
    const resolvedState = plain.state || 'Karnataka';
    const resolvedDistrict = plain.originHub || plain.district || resolvedState;
    const resolvedRegion = (plain.region && plain.region !== 'India')
      ? plain.region
      : inferRegionFromState(resolvedState);
    const resolvedId = plain._id || plain.id;
    const numericPrice = Number(plain.price);

    return {
      ...plain,
      _id: resolvedId,
      id: plain.id || (resolvedId ? String(resolvedId) : undefined),
      title: plain.title || resolvedName,
      name: resolvedName,
      state: resolvedState,
      region: resolvedRegion,
      craft: resolvedCraft,
      category: plain.category || plain.subCategory || 'Handicrafts',
      price: Number.isFinite(numericPrice) ? numericPrice : 4200,
      currency: plain.currency || 'INR',
      imageUrl: resolvedImage,
      image: resolvedImage,
      giTag: resolvedGiTag,
      badge: plain.badge || resolvedGiTag,
      description: plain.description || '',
      artisan: resolvedArtisan,
      originHub: plain.originHub || resolvedDistrict,
      artisanCount: plain.artisanCount || 2500,
      district: resolvedDistrict,
      rating: plain.rating || 4.8,
      inStock: plain.inStock !== false,
      giNumber: plain.giNumber || resolvedGiTag,
      registrationYear: plain.registrationYear || 2015,
      exportEligible: plain.exportEligible !== false,
      giTagged: plain.giTagged !== false
    };
  }

  function extractSearchTokens(cleanedQuery) {
    if (!cleanedQuery || typeof cleanedQuery !== 'string') return [];
    return cleanedQuery
      .toLowerCase()
      .replace(/[^\w\s-]/g, ' ')
      .split(/\s+/)
      .map(t => t.trim())
      .filter(t => t.length >= 2 && !STOP_WORDS.has(t));
  }

  function tokenToPattern(token) {
    const clean = token.toLowerCase();
    if (clean === 'handicrafts' || clean === 'handicraft') {
      return '(?:handicrafts?|handcrafted)';
    }
    // Simple safe plural handling with trailing word boundary so "dols" does not match "dolls" as exact
    if (clean.length >= 4 && clean.endsWith('s') && !clean.endsWith('ss')) {
      return '\\b' + escapeRegex(clean.slice(0, -1)) + 's?\\b';
    }
    return escapeRegex(clean);
  }

  /**
   * Damerau-Levenshtein edit distance (supports adjacent transpositions as cost 1).
   */
  function damerauLevenshtein(a, b) {
    const lenA = a.length;
    const lenB = b.length;
    if (lenA === 0) return lenB;
    if (lenB === 0) return lenA;
    const dp = Array.from({ length: lenA + 1 }, () => new Array(lenB + 1).fill(0));
    for (let i = 0; i <= lenA; i++) dp[i][0] = i;
    for (let j = 0; j <= lenB; j++) dp[0][j] = j;
    for (let i = 1; i <= lenA; i++) {
      for (let j = 1; j <= lenB; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let val = Math.min(
          dp[i - 1][j] + 1,
          dp[i][j - 1] + 1,
          dp[i - 1][j - 1] + cost
        );
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          val = Math.min(val, dp[i - 2][j - 2] + 1);
        }
        dp[i][j] = val;
      }
    }
    return dp[lenA][lenB];
  }

  /**
   * Builds and caches a weighted vocabulary map ({ word -> weight }) from catalog items
   * so typo suggestions never require per-request full-table scans.
   */
  function buildCatalogVocabulary(items) {
    if (Array.isArray(items) && VOCAB_CACHE && VOCAB_CACHE.has(items)) {
      return VOCAB_CACHE.get(items);
    }

    const vocab = new Map();
    const addWord = (w, weight) => {
      const clean = w.toLowerCase().trim();
      if (clean.length < 4 || STOP_WORDS.has(clean) || /^\d+$/.test(clean)) return;
      vocab.set(clean, (vocab.get(clean) || 0) + weight);
    };

    for (const seed of DOMAIN_VOCAB_SEEDS) {
      addWord(seed, 5);
    }

    if (Array.isArray(items)) {
      for (const raw of items) {
        if (!raw) continue;
        const fields = [
          [raw.state, 6],
          [raw.craft || raw.giTag, 5],
          [raw.name || raw.title, 4],
          [raw.district || raw.originHub, 4],
          [raw.category, 3]
        ];
        for (const [text, weight] of fields) {
          if (!text) continue;
          const words = String(text).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/);
          for (const w of words) addWord(w, weight);
        }
      }
    }

    if (Array.isArray(items) && VOCAB_CACHE) {
      VOCAB_CACHE.set(items, vocab);
    }
    return vocab;
  }

  /**
   * Generates a controlled "Did you mean?" query when exact tokens miss,
   * rejecting low-confidence corrections for gibberish/unrelated terms.
   */
  function suggestSpelling(cleanedQuery, vocabInput) {
    const tokens = extractSearchTokens(cleanedQuery);
    if (tokens.length === 0) {
      return { didYouMean: null, correctedTokens: [], typoTokens: [] };
    }

    const vocab = vocabInput instanceof Map ? vocabInput : buildCatalogVocabulary(vocabInput || []);
    const vocabEntries = Array.from(vocab.entries());
    const correctedTokens = [];
    const typoTokens = [];
    let changed = false;

    for (const token of tokens) {
      const lower = token.toLowerCase();
      const stem = (lower.length >= 4 && lower.endsWith('s') && !lower.endsWith('ss')) ? lower.slice(0, -1) : lower;

      if (lower.length < 4 || vocab.has(lower) || vocab.has(stem) || vocab.has(lower + 's')) {
        correctedTokens.push(lower);
        continue;
      }

      const maxAllowedDist = lower.length <= 5 ? 1 : 2;
      let bestWord = null;
      let bestDist = Infinity;
      let bestWeight = -1;

      for (const [candidate, weight] of vocabEntries) {
        if (Math.abs(candidate.length - lower.length) > maxAllowedDist) continue;
        // Guard: require matching first letter or second letter to avoid aggressive false positives
        if (candidate[0] !== lower[0] && (candidate.length < 2 || lower.length < 2 || candidate[1] !== lower[1])) {
          continue;
        }
        const dist = damerauLevenshtein(lower, candidate);
        if (dist > maxAllowedDist) continue;
        if (dist / Math.max(lower.length, candidate.length) > 0.34) continue;

        if (dist < bestDist || (dist === bestDist && weight > bestWeight)) {
          bestDist = dist;
          bestWord = candidate;
          bestWeight = weight;
        }
      }

      if (bestWord) {
        correctedTokens.push(bestWord);
        typoTokens.push({ original: token, corrected: bestWord, distance: bestDist });
        changed = true;
      } else {
        correctedTokens.push(lower);
      }
    }

    if (!changed) {
      return { didYouMean: null, correctedTokens: tokens, typoTokens: [] };
    }

    // Capitalize first letter of state/craft-looking words nicely while staying readable
    const didYouMean = correctedTokens
      .map((w, idx) => (idx === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
      .join(' ');

    return { didYouMean, correctedTokens, typoTokens };
  }

  function matchesCategoryFilter(itemCategory, filterCategory) {
    if (!filterCategory || !String(filterCategory).trim()) return true;
    const catLower = String(filterCategory).toLowerCase().trim();
    if (catLower === 'all') return true;
    const target = String(itemCategory || '').toLowerCase();
    if (target.includes(catLower) || catLower.includes(target)) return true;
    const keywords = CATEGORY_SYNONYMS[catLower];
    if (keywords) {
      return keywords.some(kw => target.includes(kw));
    }
    return false;
  }

  function matchesPriceBounds(priceInr, constraints) {
    const priceMinor = toMinorUnits(priceInr);
    if (priceMinor === null) return false;

    if (constraints.minPrice !== null) {
      const minMinor = toMinorUnits(constraints.minPrice);
      if (constraints.minInclusive ? priceMinor < minMinor : priceMinor <= minMinor) {
        return false;
      }
    }
    if (constraints.maxPrice !== null) {
      const maxMinor = toMinorUnits(constraints.maxPrice);
      if (constraints.maxInclusive ? priceMinor > maxMinor : priceMinor >= maxMinor) {
        return false;
      }
    }
    return true;
  }

  const ALLOWED_SORTS = ['relevance', 'price-asc', 'price-desc', 'rating'];

  const ALLOWED_CERTS = ['Heritage Certified', 'Master Artisan', 'GI Tagged'];

  const CATEGORY_DISPLAY_MAP = {
    'toys': 'Home Décor',
    'home décor': 'Home Décor',
    'home decor': 'Home Décor',
    'paintings & art': 'Art & Paintings',
    'art & paintings': 'Art & Paintings',
    'textiles & clothing': 'Textiles & Weaves',
    'textiles & weaves': 'Textiles & Weaves',
    'jewelry & bangles': 'Jewelry & Ornaments',
    'jewelry & ornaments': 'Jewelry & Ornaments',
    'pottery & ceramics': 'Pottery & Ceramics',
    'metalwork': 'Metalwork',
    'food & sweets': 'Natural Wellness',
    'agricultural products': 'Natural Wellness',
    'natural beauty products': 'Natural Wellness',
    'natural wellness': 'Natural Wellness',
    'wooden crafts': 'Wooden Crafts',
    'gift collections': 'Home Décor'
  };

  function normalizeCategoryParam(rawCategory) {
    if (!rawCategory || typeof rawCategory !== 'string') return '';
    const trimmed = rawCategory.trim();
    if (!trimmed || trimmed.toLowerCase() === 'all') return '';
    return CATEGORY_DISPLAY_MAP[trimmed.toLowerCase()] || trimmed.slice(0, 80);
  }

  function normalizeRegionParam(rawRegion) {
    if (!rawRegion || typeof rawRegion !== 'string') return '';
    const trimmed = rawRegion.trim();
    if (!trimmed || trimmed.toLowerCase() === 'all regions' || trimmed.toLowerCase() === 'all') return '';
    const matched = Object.keys(REGION_STATES).find(r => r.toLowerCase() === trimmed.toLowerCase());
    return matched || '';
  }

  function normalizeCertParam(rawCert) {
    if (!rawCert || typeof rawCert !== 'string') return '';
    const trimmed = rawCert.trim();
    if (!trimmed || trimmed.toLowerCase() === 'all') return '';
    const matched = ALLOWED_CERTS.find(c => c.toLowerCase() === trimmed.toLowerCase());
    return matched || '';
  }

  function normalizeSortParam(rawSort) {
    if (!rawSort || typeof rawSort !== 'string') return 'relevance';
    const clean = rawSort.trim().toLowerCase();
    return ALLOWED_SORTS.includes(clean) ? clean : 'relevance';
  }

  function normalizePageParam(rawPage) {
    const num = Number(rawPage);
    if (!Number.isFinite(num) || num < 1) return 1;
    return Math.min(1000, Math.floor(num));
  }

  /**
   * Parses and sanitizes URL query string parameters into canonical search state.
   * Ignores unknown/invalid values and strips sensitive/private keys so URLs
   * remain safe, deterministic, and shareable.
   */
  function parseSearchStateFromUrl(rawSearch) {
    const queryStr = typeof rawSearch === 'string'
      ? (rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch)
      : '';
    const params = new URLSearchParams(queryStr);

    const rawQ = (params.get('q') || '').trim().slice(0, 200);
    const rawState = (params.get('state') || '').trim().slice(0, 80);
    const region = normalizeRegionParam(params.get('region') || '');
    const category = normalizeCategoryParam(params.get('category') || '');
    const cert = normalizeCertParam(params.get('cert') || '');
    const parsedMin = parsePriceNumber(params.get('minPrice'));
    const parsedMax = parsePriceNumber(params.get('maxPrice'));
    const minPrice = parsedMin !== null ? String(parsedMin) : '';
    const maxPrice = parsedMax !== null ? String(parsedMax) : '';
    const sort = normalizeSortParam(params.get('sort'));
    const page = normalizePageParam(params.get('page'));

    return {
      q: rawQ,
      state: rawState,
      region,
      category,
      cert,
      minPrice,
      maxPrice,
      sort,
      page
    };
  }

  /**
   * Builds canonical URLSearchParams omitting default/empty values and never
   * emitting personal data, auth tokens, or private chat fields.
   */
  function buildUrlSearchParams(state = {}) {
    const params = new URLSearchParams();
    const cleanQ = typeof state.q === 'string' ? state.q.trim().slice(0, 200) : '';
    const cleanState = typeof state.state === 'string' ? state.state.trim().slice(0, 80) : '';
    const cleanRegion = normalizeRegionParam(state.region || '');
    const cleanCategory = normalizeCategoryParam(state.category || '');
    const cleanCert = normalizeCertParam(state.cert || '');
    const cleanMin = parsePriceNumber(state.minPrice);
    const cleanMax = parsePriceNumber(state.maxPrice);
    const cleanSort = normalizeSortParam(state.sort);
    const cleanPage = normalizePageParam(state.page);

    if (cleanQ) params.set('q', cleanQ);
    if (cleanState) params.set('state', cleanState);
    if (cleanRegion) params.set('region', cleanRegion);
    if (cleanCategory) params.set('category', cleanCategory);
    if (cleanCert) params.set('cert', cleanCert);
    if (cleanMin !== null) params.set('minPrice', String(cleanMin));
    if (cleanMax !== null) params.set('maxPrice', String(cleanMax));
    if (cleanSort && cleanSort !== 'relevance') params.set('sort', cleanSort);
    if (cleanPage > 1) params.set('page', String(cleanPage));

    return params;
  }

  function matchesCertFilter(item, filterCert) {
    const canonical = normalizeCertParam(filterCert);
    if (!canonical) return true;
    const badge = String(item.badge || '');
    const giNumber = String(item.giNumber || '');
    const artisan = String(item.artisan || '');
    const craft = String(item.craft || '');

    if (canonical === 'GI Tagged') {
      return item.giTagged === true || /\bgi\b|gi\s*tagged|gi\//i.test(badge) || /^GI\//i.test(giNumber);
    }
    if (canonical === 'Master Artisan') {
      return /master\s*artisan/i.test(badge) || Boolean(artisan.trim() && !/guild/i.test(artisan));
    }
    if (canonical === 'Heritage Certified') {
      return /heritage\s*certified/i.test(badge) || (item.giTagged !== false && Boolean(craft.trim()));
    }
    return true;
  }

  function matchesHardConstraints(item, options, constraints) {
    if (!item || item.inStock === false) return false;
    if (constraints.impossibleRange) return false;
    if (!matchesPriceBounds(item.price, constraints)) return false;

    if (options.state && String(options.state).trim()) {
      const statePattern = escapeRegex(String(options.state).trim()).replace(/\b(and|&)\b/gi, '(and|&)');
      const stateRegex = new RegExp(statePattern, 'i');
      if (!stateRegex.test(item.state || '')) return false;
    }

    if (options.region && String(options.region).trim() && String(options.region).toLowerCase() !== 'all regions') {
      const reg = String(options.region).trim();
      const statesForRegion = REGION_STATES[reg] || [];
      const regLower = reg.toLowerCase();
      const itemRegLower = String(item.region || '').toLowerCase();
      const matchesRegField = itemRegLower === regLower || itemRegLower.includes(regLower);
      const matchesStateList = statesForRegion.some(s => (item.state || '').toLowerCase().includes(s.toLowerCase()));
      if (!matchesRegField && !matchesStateList) return false;
    }

    if (!matchesCategoryFilter(item.category, options.category)) {
      return false;
    }

    if (!matchesCertFilter(item, options.cert)) {
      return false;
    }

    return true;
  }

  function itemMatchesAllTokens(item, tokens) {
    if (!tokens || tokens.length === 0) return true;
    const haystack = [
      item.name,
      item.title,
      item.craft,
      item.giTag,
      item.state,
      item.category,
      item.district,
      item.originHub,
      item.description
    ].join(' ');
    return tokens.every(tok => new RegExp(tokenToPattern(tok), 'i').test(haystack));
  }

  /**
   * Deterministic 6-tier relevance scorer:
   * 1. Exact product name match (+1000)
   * 2. Exact craft name match (+750)
   * 3. Exact phrase match in name / craft / description (+500 / +400 / +250)
   * 4. Craft + geographical origin co-match (+300)
   * 5. Weighted per-token field matches (+45 name, +38 craft, +28 geo, +20 category, +8 desc)
   * 6. Controlled spelling match penalty (-30 if via typo fallback)
   */
  function scoreProductMatch(item, queryStr, tokens, isTypoMatch = false) {
    const qNorm = String(queryStr || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const nameLower = String(item.name || '').toLowerCase();
    const craftLower = String(item.craft || '').toLowerCase();
    const giTagLower = String(item.giTag || '').toLowerCase();
    const stateLower = String(item.state || '').toLowerCase();
    const districtLower = String(item.district || item.originHub || '').toLowerCase();
    const categoryLower = String(item.category || '').toLowerCase();
    const descLower = String(item.description || '').toLowerCase();

    if (!qNorm && (!tokens || tokens.length === 0)) {
      return 0;
    }

    let score = 0;

    // Tier 1: Exact product name match
    if (qNorm && nameLower === qNorm) score += 1000;
    // Tier 2: Exact craft name match
    if (qNorm && (craftLower === qNorm || giTagLower === qNorm)) score += 750;

    // Tier 3: Exact phrase substring match
    if (qNorm) {
      if (nameLower.includes(qNorm)) score += 500;
      if (craftLower.includes(qNorm) || giTagLower.includes(qNorm)) score += 400;
      if (descLower.includes(qNorm) || districtLower.includes(qNorm)) score += 250;
    }

    let matchedCraftOrNameToken = false;
    let matchedGeoToken = false;
    let matchedTokenCount = 0;

    for (const tok of tokens) {
      const rx = new RegExp(tokenToPattern(tok), 'i');
      let tokenMatched = false;

      if (rx.test(nameLower)) { score += 45; tokenMatched = true; matchedCraftOrNameToken = true; }
      if (rx.test(craftLower) || rx.test(giTagLower)) { score += 38; tokenMatched = true; matchedCraftOrNameToken = true; }
      if (rx.test(stateLower) || rx.test(districtLower)) { score += 28; tokenMatched = true; matchedGeoToken = true; }
      if (rx.test(categoryLower)) { score += 20; tokenMatched = true; matchedCraftOrNameToken = true; }
      if (rx.test(descLower)) { score += 8; tokenMatched = true; }

      if (tokenMatched) matchedTokenCount++;
    }

    // Tier 4: Craft + geographical origin match
    if (tokens.length >= 2 && matchedCraftOrNameToken && matchedGeoToken) {
      score += 300;
    }

    // Bonus for matching every query token
    if (tokens.length > 0 && matchedTokenCount === tokens.length) {
      score += 80;
    }

    // Tier 6: Controlled spelling penalty so exact matches always outrank fuzzy matches
    if (isTypoMatch) {
      score = Math.max(1, score - 30);
    }

    return score;
  }

  function stableTieBreak(a, b) {
    const ratingDiff = (b.rating || 0) - (a.rating || 0);
    if (ratingDiff !== 0) return ratingDiff;
    const nameDiff = String(a.name || '').localeCompare(String(b.name || ''));
    if (nameDiff !== 0) return nameDiff;
    return String(a._id || a.id || '').localeCompare(String(b._id || b.id || ''));
  }

  function rankCatalogItems(items, queryStr, tokens, sort = 'relevance', isTypoMatch = false) {
    const list = [...items];
    if (sort === 'price-asc') {
      return list.sort((a, b) => (a.price || 0) - (b.price || 0) || stableTieBreak(a, b));
    }
    if (sort === 'price-desc') {
      return list.sort((a, b) => (b.price || 0) - (a.price || 0) || stableTieBreak(a, b));
    }
    if (sort === 'rating') {
      return list.sort((a, b) => stableTieBreak(a, b));
    }
    if (sort === 'newest') {
      return list;
    }

    // Default / 'relevance' deterministic scoring
    return list
      .map(item => ({ item, score: scoreProductMatch(item, queryStr, tokens, isTypoMatch) }))
      .sort((a, b) => (b.score - a.score) || stableTieBreak(a.item, b.item))
      .map(entry => entry.item);
  }

  /**
   * Selects up to 4 related recommendations ("You May Also Like") from candidates
   * that already pass all hard constraints and are excluded from direct results.
   */
  function selectRelatedProducts(candidates, directItems, queryStr, tokens, maxCount = 4) {
    if (!tokens || tokens.length === 0) return [];
    const directIds = new Set(directItems.map(p => String(p._id || p.id || p.name)));
    const topDirect = directItems[0] || null;
    const scored = [];

    for (const item of candidates) {
      const idStr = String(item._id || item.id || item.name);
      if (directIds.has(idStr)) continue;

      let relScore = 0;
      const textFields = `${item.name} ${item.craft} ${item.state} ${item.category}`;
      for (const tok of tokens) {
        if (new RegExp(tokenToPattern(tok), 'i').test(textFields)) {
          relScore += 25;
        }
      }
      if (topDirect) {
        if (item.category && topDirect.category && item.category.toLowerCase() === topDirect.category.toLowerCase()) {
          relScore += 20;
        }
        if (item.state && topDirect.state && item.state.toLowerCase() === topDirect.state.toLowerCase()) {
          relScore += 15;
        }
      }

      if (relScore > 0) {
        scored.push({ item, score: relScore });
      }
    }

    return scored
      .sort((a, b) => (b.score - a.score) || stableTieBreak(a.item, b.item))
      .slice(0, maxCount)
      .map(entry => entry.item);
  }

  function parsePagination(options = {}) {
    const rawPage = Number(options.page);
    const rawLimit = Number(options.limit);
    const hasLimit = options.limit !== undefined && options.limit !== null && options.limit !== '' && Number.isFinite(rawLimit) && rawLimit > 0;
    const limit = hasLimit ? Math.min(200, Math.floor(rawLimit)) : null;
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    return { page, limit };
  }

  /**
   * Builds a MongoDB filter & sort/pagination spec so hard constraints and keyword
   * filtering execute inside MongoDB rather than loading the entire collection.
   */
  function buildMongoQuery(options = {}) {
    const constraints = resolveBudgetConstraints(options);
    const { page, limit } = parsePagination(options);
    const mongoQuery = { inStock: { $ne: false } };
    const andOrClauses = [];

    if (constraints.minPrice !== null || constraints.maxPrice !== null) {
      const priceFilter = {};
      if (constraints.minPrice !== null) {
        priceFilter[constraints.minInclusive ? '$gte' : '$gt'] = constraints.minPrice;
      }
      if (constraints.maxPrice !== null) {
        priceFilter[constraints.maxInclusive ? '$lte' : '$lt'] = constraints.maxPrice;
      }
      mongoQuery.price = priceFilter;
    }

    if (options.state && String(options.state).trim()) {
      const statePattern = escapeRegex(String(options.state).trim()).replace(/\b(and|&)\b/gi, '(and|&)');
      mongoQuery.state = { $regex: statePattern, $options: 'i' };
    }

    if (options.region && String(options.region).trim() && String(options.region).toLowerCase() !== 'all regions') {
      const reg = String(options.region).trim();
      const statesForRegion = REGION_STATES[reg] || [];
      const regionOr = [{ region: { $regex: escapeRegex(reg), $options: 'i' } }];
      if (statesForRegion.length > 0) {
        regionOr.push({ state: { $in: statesForRegion.map(s => new RegExp('^' + escapeRegex(s) + '$', 'i')) } });
      }
      andOrClauses.push({ $or: regionOr });
    }

    if (options.category && String(options.category).trim() && String(options.category).toLowerCase() !== 'all') {
      const catLower = String(options.category).toLowerCase().trim();
      const keywords = CATEGORY_SYNONYMS[catLower];
      if (keywords && keywords.length > 0) {
        const catPattern = [escapeRegex(catLower), ...keywords.map(escapeRegex)].join('|');
        mongoQuery.category = { $regex: catPattern, $options: 'i' };
      } else {
        const regexStr = escapeRegex(catLower).replace(/[eé]/g, '[eé]');
        mongoQuery.category = { $regex: regexStr, $options: 'i' };
      }
    }

    const canonicalCert = normalizeCertParam(options.cert);
    if (canonicalCert === 'GI Tagged') {
      andOrClauses.push({
        $or: [
          { giTagged: true },
          { badge: { $regex: '(?:\\bgi\\b|gi\\s*tagged|gi/)', $options: 'i' } },
          { giNumber: { $regex: '^GI/', $options: 'i' } }
        ]
      });
    } else if (canonicalCert === 'Master Artisan') {
      andOrClauses.push({
        $or: [
          { badge: { $regex: 'master\\s*artisan', $options: 'i' } },
          { $and: [{ artisan: { $exists: true, $ne: '' } }, { artisan: { $not: /guild/i } }] }
        ]
      });
    } else if (canonicalCert === 'Heritage Certified') {
      andOrClauses.push({
        $or: [
          { badge: { $regex: 'heritage\\s*certified', $options: 'i' } },
          { giTagged: { $ne: false }, craft: { $exists: true, $ne: '' } }
        ]
      });
    }

    const tokens = Array.isArray(options.overrideTokens)
      ? options.overrideTokens
      : extractSearchTokens(constraints.cleanedQuery);

    const matchMode = options.tokenMatchMode === 'any' ? 'any' : 'all';
    if (tokens.length > 0) {
      if (matchMode === 'any') {
        const anyOr = [];
        for (const tok of tokens) {
          const pat = tokenToPattern(tok);
          const rx = { $regex: pat, $options: 'i' };
          anyOr.push({ name: rx }, { craft: rx }, { state: rx }, { category: rx });
        }
        andOrClauses.push({ $or: anyOr });
      } else {
        for (const tok of tokens) {
          const pat = tokenToPattern(tok);
          const rx = { $regex: pat, $options: 'i' };
          andOrClauses.push({
            $or: [
              { name: rx },
              { craft: rx },
              { state: rx },
              { category: rx },
              { district: rx },
              { description: rx }
            ]
          });
        }
      }
    }

    if (andOrClauses.length === 1) {
      mongoQuery.$or = andOrClauses[0].$or;
    } else if (andOrClauses.length > 1) {
      mongoQuery.$and = andOrClauses;
    }

    let sortSpec = { rating: -1, name: 1, _id: 1 };
    if (options.sort === 'price-asc') sortSpec = { price: 1, rating: -1, name: 1, _id: 1 };
    else if (options.sort === 'price-desc') sortSpec = { price: -1, rating: -1, name: 1, _id: 1 };
    else if (options.sort === 'rating') sortSpec = { rating: -1, name: 1, _id: 1 };
    else if (options.sort === 'newest') sortSpec = { createdAt: -1, _id: 1 };

    return {
      mongoQuery,
      sortSpec,
      page,
      limit,
      constraints,
      tokens
    };
  }

  /**
   * Executes normalized filtering, relevance ranking, direct vs related separation,
   * spelling suggestions, counting, and pagination on an in-memory item array.
   */
  function queryCatalogItems(items, options = {}) {
    const constraints = resolveBudgetConstraints(options);
    const { page, limit } = parsePagination(options);
    const sortMode = options.sort || 'relevance';

    const normalized = (Array.isArray(items) ? items : [])
      .map(normalizeProduct)
      .filter(Boolean);

    const hardFiltered = normalized.filter(item => matchesHardConstraints(item, options, constraints));
    const tokens = extractSearchTokens(constraints.cleanedQuery);

    let directMatches = hardFiltered.filter(item => itemMatchesAllTokens(item, tokens));
    let activeQueryStr = constraints.cleanedQuery;
    let activeTokens = tokens;
    let didYouMean = null;
    let isTypoFallback = false;

    if (tokens.length > 0 && directMatches.length === 0) {
      const vocab = buildCatalogVocabulary(normalized);
      const spelling = suggestSpelling(constraints.cleanedQuery, vocab);
      if (spelling.didYouMean) {
        const typoMatches = hardFiltered.filter(item => itemMatchesAllTokens(item, spelling.correctedTokens));
        if (typoMatches.length > 0) {
          directMatches = typoMatches;
          activeQueryStr = spelling.didYouMean;
          activeTokens = spelling.correctedTokens;
          didYouMean = spelling.didYouMean;
          isTypoFallback = true;
        } else {
          // Check if corrected tokens yield related partial matches (e.g., state + broad descriptor)
          const partialOnCorrected = selectRelatedProducts(hardFiltered, [], spelling.didYouMean, spelling.correctedTokens, 4);
          if (partialOnCorrected.length > 0) {
            didYouMean = spelling.didYouMean;
            activeQueryStr = spelling.didYouMean;
            activeTokens = spelling.correctedTokens;
          }
        }
      }
    }

    const rankedDirect = rankCatalogItems(directMatches, activeQueryStr, activeTokens, sortMode, isTypoFallback);
    const total = rankedDirect.length;

    let paginated = rankedDirect;
    let totalPages = 1;
    if (limit !== null) {
      totalPages = Math.max(1, Math.ceil(total / limit));
      const offset = (page - 1) * limit;
      paginated = rankedDirect.slice(offset, offset + limit);
    }

    const relatedProducts = selectRelatedProducts(hardFiltered, rankedDirect, activeQueryStr, activeTokens, 4);

    return {
      count: paginated.length,
      total,
      page: limit !== null ? page : 1,
      limit,
      totalPages,
      originalQuery: constraints.originalQuery,
      didYouMean,
      effectiveFilters: {
        cleanedQuery: constraints.cleanedQuery,
        minPrice: constraints.minPrice,
        minInclusive: constraints.minInclusive,
        maxPrice: constraints.maxPrice,
        maxInclusive: constraints.maxInclusive,
        hasConflict: constraints.hasConflict,
        conflictNotice: constraints.conflictNotice
      },
      products: paginated,
      relatedProducts
    };
  }

  return {
    REGION_STATES,
    ALLOWED_SORTS,
    ALLOWED_CERTS,
    normalizeCategoryParam,
    normalizeRegionParam,
    normalizeCertParam,
    normalizeSortParam,
    normalizePageParam,
    parseSearchStateFromUrl,
    buildUrlSearchParams,
    parsePriceNumber,
    toMinorUnits,
    parseBudgetQuery,
    resolveBudgetConstraints,
    normalizeProduct,
    extractSearchTokens,
    tokenToPattern,
    damerauLevenshtein,
    buildCatalogVocabulary,
    suggestSpelling,
    scoreProductMatch,
    rankCatalogItems,
    selectRelatedProducts,
    buildMongoQuery,
    queryCatalogItems
  };
}));
