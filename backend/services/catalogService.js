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

  const NEGATION_WORDS = new Set([
    'not', 'no', 'without', 'nahi', 'nahin', 'mat', 'bina', 'except', 'excluding',
    'nako', 'shivay', 'नाही', 'नको', 'शिवाय',
    'beda', 'illade', 'alla', 'ಬೇಡ', 'ಇಲ್ಲದೆ'
  ]);

  const STOP_WORDS = new Set([
    'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'could', 'do', 'does', 'for',
    'from', 'get', 'give', 'good', 'have', 'help', 'how', 'i', 'id', 'in', 'is', 'it', 'item', 'items',
    'like', 'looking', 'made', 'make', 'me', 'my', 'need', 'of', 'on', 'or', 'please',
    'present', 'presents', 'product', 'products', 'saw', 'see', 'show', 'some', 'someone', 'something', 'anything',
    'stuff', 'tell', 'that', 'the', 'them', 'there', 'things', 'this', 'to', 'want', 'what', 'when', 'where', 'who', 'why',
    'which', 'with', 'would', 'you', 'your', 'craft', 'crafts', 'gift', 'gifts', 'any',
    'everything', 'find', 'price', 'budget', 'rupees', 'rupee', 'rs', 'inr', 'costing', 'priced', 'worth',
    'detail', 'details', 'preferably', 'ideally', 'especially',
    // Conversational occasion / recipient / room context (optional context, not product identity)
    'birthday', 'housewarming', 'wedding', 'anniversary', 'festival', 'diwali',
    'father', 'mother', 'mom', 'dad', 'maa', 'papa', 'niece', 'nephew', 'friend', 'family',
    'mandir', 'temple', 'dining', 'drawing', 'living', 'room', 'table', 'home', 'decor',
    // Hinglish conversational fillers
    'aur', 'batao', 'behtar', 'bhi', 'chahie', 'chahiye', 'chaahiye', 'cheez', 'cheeze', 'cheezein', 'chiz',
    'dekhni', 'dekhna', 'dene', 'dikha', 'dikhana', 'dikhao', 'dijiye', 'ek', 'hai', 'hain', 'ho', 'hoga',
    'ka', 'kaam', 'ke', 'ki', 'ko', 'koi', 'kuch', 'kya', 'liye', 'me', 'mein', 'milega', 'milegi',
    'milengi', 'mujhe', 'mujhko', 'par', 'pasand', 'pe', 'pehle', 'rupay', 'rupaye', 'sakte', 'se', 'tak',
    'toh', 'achha', 'acha', 'wala', 'wale', 'wali',
    // Marathi conversational fillers (Devanagari + Romanised)
    'दाखवा', 'सांगा', 'पाहिजे', 'हवे', 'हवी', 'आहे', 'आहेत', 'किमतीची', 'किमतीचे', 'किंमतीची', 'किंमतीचे',
    'रुपयांची', 'रुपयांच्या', 'रुपये', 'रुपयांपेक्षा', 'रुपयां', 'मधील', 'साठी', 'ची', 'चा', 'चे', 'च्या', 'मला', 'आणि',
    'dakhva', 'dakhava', 'sanga', 'pahije', 'have', 'havi', 'ahe', 'ahet', 'kimtichi', 'kimtiche',
    'rupayanchi', 'rupayanche', 'rupayanchya', 'rupayan', 'madhil', 'sathi', 'mala', 'ani', 'chya',
    // Kannada conversational fillers (Native + Romanised)
    'ತೋರಿಸಿ', 'ಕೊಡಿ', 'ಬೇಕು', 'ಇರುವ', 'ಬೆಲೆಯ', 'ಬೆಲೆಯಲ್ಲಿ', 'ರೂಪಾಯಿ', 'ರೂಪಾಯಿಗಿಂತ', 'ಮತ್ತು', 'ನನಗೆ', 'ಒಂದು',
    'torisi', 'thorisi', 'kodi', 'beku', 'iruva', 'beleya', 'beleyalli', 'rupayi', 'rupayiginta', 'mattu', 'nanage', 'ondu'
  ]);

  const STATE_EXTRACTION_MAP = [
    ['himachal pradesh', 'Himachal Pradesh'],
    ['andhra pradesh', 'Andhra Pradesh'],
    ['uttar pradesh', 'Uttar Pradesh'],
    ['madhya pradesh', 'Madhya Pradesh'],
    ['jammu and kashmir', 'Jammu and Kashmir'],
    ['west bengal', 'West Bengal'],
    ['tamil nadu', 'Tamil Nadu'],
    ['arunachal pradesh', 'Arunachal Pradesh'],
    ['karnataka', 'Karnataka'],
    ['कर्नाटक', 'Karnataka'],
    ['ಕರ್ನಾಟಕ', 'Karnataka'],
    ['rajasthan', 'Rajasthan'],
    ['राजस्थान', 'Rajasthan'],
    ['ರಾಜಸ್ಥಾನ', 'Rajasthan'],
    ['maharashtra', 'Maharashtra'],
    ['महाराष्ट्र', 'Maharashtra'],
    ['ಮಹಾರಾಷ್ಟ್ರ', 'Maharashtra'],
    ['gujarat', 'Gujarat'],
    ['odisha', 'Odisha'],
    ['orissa', 'Odisha'],
    ['kerala', 'Kerala'],
    ['punjab', 'Punjab'],
    ['assam', 'Assam'],
    ['bihar', 'Bihar'],
    ['chhattisgarh', 'Chhattisgarh'],
    ['telangana', 'Telangana'],
    ['jharkhand', 'Jharkhand'],
    ['uttarakhand', 'Uttarakhand'],
    ['haryana', 'Haryana'],
    ['goa', 'Goa'],
    ['manipur', 'Manipur'],
    ['meghalaya', 'Meghalaya'],
    ['mizoram', 'Mizoram'],
    ['nagaland', 'Nagaland'],
    ['sikkim', 'Sikkim'],
    ['tripura', 'Tripura'],
    ['ladakh', 'Ladakh']
  ];

  const CITY_TO_STATE_MAP = [
    ['jaipur', 'Rajasthan'],
    ['जयपूर', 'Rajasthan'],
    ['ಜೈಪುರ', 'Rajasthan'],
    ['jodhpur', 'Rajasthan'],
    ['sanganer', 'Rajasthan'],
    ['mysore', 'Karnataka'],
    ['मैसूर', 'Karnataka'],
    ['ಮೈಸೂರು', 'Karnataka'],
    ['channapatna', 'Karnataka'],
    ['चन्नपटना', 'Karnataka'],
    ['ಚನ್ನಪಟ್ಟಣ', 'Karnataka'],
    ['bidar', 'Karnataka'],
    ['बीदर', 'Karnataka'],
    ['ಬೀದರ್', 'Karnataka'],
    ['kondagaon', 'Chhattisgarh'],
    ['bastar', 'Chhattisgarh'],
    ['sawantwadi', 'Maharashtra'],
    ['सावंतवाडी', 'Maharashtra'],
    ['kolhapur', 'Maharashtra'],
    ['paithan', 'Maharashtra'],
    ['hupari', 'Maharashtra'],
    ['kullu', 'Himachal Pradesh'],
    ['कुल्लू', 'Himachal Pradesh'],
    ['ಕುಲ್ಲು', 'Himachal Pradesh'],
    ['kinnaur', 'Himachal Pradesh'],
    ['chamba', 'Himachal Pradesh'],
    ['kangra', 'Himachal Pradesh'],
    ['varanasi', 'Uttar Pradesh'],
    ['banaras', 'Uttar Pradesh'],
    ['lucknow', 'Uttar Pradesh'],
    ['kanchipuram', 'Tamil Nadu'],
    ['thanjavur', 'Tamil Nadu'],
    ['madhubani', 'Bihar'],
    ['darjeeling', 'West Bengal'],
    ['santiniketan', 'West Bengal'],
    ['kondapalli', 'Andhra Pradesh'],
    ['pochampally', 'Telangana'],
    ['bicholim', 'Goa']
  ];

  const IRREGULAR_MORPH = {
    inlaid: 'inlay',
    lacquered: 'lacquer',
    lacquerware: 'lacquer',
    patterns: 'pattern',
    motifs: 'motif',
    deities: 'deity',
    figurines: 'figurine',
    figures: 'figure',
    ceramics: 'ceramic',
    potteries: 'pottery',
    paintings: 'painting',
    carvings: 'carve',
    carved: 'carve',
    painted: 'paint',
    embroidered: 'embroidery',
    woven: 'weave',
    handwoven: 'weave',
    toys: 'toy',
    dolls: 'doll',
    stoles: 'stole',
    sarees: 'saree',
    shawls: 'shawl',
    vases: 'vase',
    caps: 'cap',
    topis: 'topi',
    musicians: 'musician',
    children: 'child',
    kids: 'child'
  };

  const BILINGUAL_SYNONYMS = {
    neela: ['blue'],
    neeli: ['blue'],
    neele: ['blue'],
    nila: ['blue'],
    laal: ['red'],
    lal: ['red'],
    hara: ['green'],
    hari: ['green'],
    peela: ['yellow'],
    pila: ['yellow'],
    safed: ['white'],
    kala: ['black'],
    kaala: ['black'],
    lakdi: ['wooden', 'wood', 'softwood'],
    lakadi: ['wooden', 'wood', 'softwood'],
    wooden: ['wood', 'softwood', 'wooden'],
    wood: ['wooden', 'softwood', 'wood'],
    khilona: ['toy', 'toys'],
    khilone: ['toy', 'toys'],
    khilauna: ['toy', 'toys'],
    gudiya: ['doll', 'dolls'],
    gudiyan: ['doll', 'dolls'],
    mitti: ['pottery', 'clay', 'ceramic', 'terracotta'],
    maati: ['pottery', 'clay', 'ceramic', 'terracotta'],
    ceramic: ['pottery', 'quartz', 'ceramic'],
    phool: ['floral'],
    phoolon: ['floral'],
    floral: ['floral', 'pattern', 'motif'],
    pattern: ['motif', 'floral', 'design', 'pattern'],
    design: ['motif', 'floral', 'pattern'],
    chandi: ['silver'],
    chaandi: ['silver'],
    resham: ['silk'],
    bachche: ['child', 'children', 'toy', 'doll'],
    bachchon: ['child', 'children', 'toy', 'doll'],
    murti: ['deity', 'figure', 'idol'],
    moorti: ['deity', 'figure', 'idol'],
    figure: ['figure', 'deity'],
    haathi: ['elephant'],
    hathi: ['elephant'],
    jewellery: ['jewelry', 'ornament', 'choker', 'payal'],
    jewelry: ['jewellery', 'ornament', 'choker', 'payal'],
    topi: ['cap', 'headwear'],
    cap: ['topi', 'headwear'],
    lacquer: ['lacquered', 'lacquer'],
    kulu: ['kullu'],
    stoll: ['stole'],
    // Marathi (Devanagari & Romanised)
    'लाकडी': ['wooden', 'wood', 'softwood'],
    'लाकूड': ['wooden', 'wood', 'softwood'],
    lakud: ['wooden', 'wood', 'softwood'],
    'खेळणी': ['toy', 'toys', 'doll'],
    'खेळणे': ['toy', 'toys', 'doll'],
    khelani: ['toy', 'toys', 'doll'],
    khelane: ['toy', 'toys', 'doll'],
    'बाहुली': ['doll', 'dolls'],
    'बाहुल्या': ['doll', 'dolls'],
    bahuli: ['doll', 'dolls'],
    bahulya: ['doll', 'dolls'],
    'निळी': ['blue'],
    'निळा': ['blue'],
    'निळे': ['blue'],
    nili: ['blue'],
    nile: ['blue'],
    'मातीची': ['pottery', 'clay', 'ceramic', 'terracotta'],
    'मातीचे': ['pottery', 'clay', 'ceramic', 'terracotta'],
    'माती': ['pottery', 'clay', 'ceramic', 'terracotta'],
    matichi: ['pottery', 'clay', 'ceramic', 'terracotta'],
    mati: ['pottery', 'clay', 'ceramic', 'terracotta'],
    'फुलदाणी': ['vase', 'pottery', 'surahi', 'urn'],
    'फुलदाण्या': ['vase', 'pottery', 'surahi', 'urn'],
    fuldani: ['vase', 'pottery', 'surahi', 'urn'],
    phuldani: ['vase', 'pottery', 'surahi', 'urn'],
    'शाल': ['shawl'],
    'साडी': ['saree'],
    saadi: ['saree'],
    sadi: ['saree'],
    'दागिने': ['jewelry', 'jewellery', 'ornament', 'choker', 'payal'],
    'दागिना': ['jewelry', 'jewellery', 'ornament', 'choker', 'payal'],
    dagine: ['jewelry', 'jewellery', 'ornament', 'choker', 'payal'],
    'चांदी': ['silver'],
    'हत्ती': ['elephant'],
    hatti: ['elephant'],
    'टोपी': ['topi', 'cap', 'headwear'],
    'जयपूर': ['jaipur'],
    'सावंतवाडी': ['sawantwadi'],
    'कुल्लू': ['kullu'],
    'चन्नपटना': ['channapatna'],
    'कोल्हापुरी': ['kolhapuri'],
    'पैठणी': ['paithani'],
    'वारली': ['warli'],
    // Kannada (Native & Romanised)
    'ಮರದ': ['wooden', 'wood', 'softwood'],
    'ಮರ': ['wooden', 'wood', 'softwood'],
    marada: ['wooden', 'wood', 'softwood'],
    mara: ['wooden', 'wood', 'softwood'],
    'ಆಟಿಕೆಗಳು': ['toy', 'toys', 'doll'],
    'ಆಟಿಕೆಗಳನ್ನು': ['toy', 'toys', 'doll'],
    'ಆಟಿಕೆ': ['toy', 'toys', 'doll'],
    aatikegalu: ['toy', 'toys', 'doll'],
    aatike: ['toy', 'toys', 'doll'],
    atikegalu: ['toy', 'toys', 'doll'],
    atike: ['toy', 'toys', 'doll'],
    'ಗೊಂಬೆ': ['doll', 'dolls'],
    'ಗೊಂಬೆಗಳು': ['doll', 'dolls'],
    gombe: ['doll', 'dolls'],
    gombegalu: ['doll', 'dolls'],
    'ನೀಲಿ': ['blue'],
    'ಮಣ್ಣಿನ': ['pottery', 'clay', 'ceramic', 'terracotta'],
    'ಮಣ್ಣು': ['pottery', 'clay', 'ceramic', 'terracotta'],
    mannina: ['pottery', 'clay', 'ceramic', 'terracotta'],
    mannu: ['pottery', 'clay', 'ceramic', 'terracotta'],
    'ಹೂದಾನಿ': ['vase', 'pottery', 'surahi', 'urn'],
    hoodani: ['vase', 'pottery', 'surahi', 'urn'],
    hudani: ['vase', 'pottery', 'surahi', 'urn'],
    'ಶಾಲು': ['shawl'],
    shaalu: ['shawl'],
    shalu: ['shawl'],
    'ಸೀರೆ': ['saree'],
    seere: ['saree'],
    'ಆಭರಣ': ['jewelry', 'jewellery', 'ornament', 'choker', 'payal'],
    'ಒಡವೆ': ['jewelry', 'jewellery', 'ornament', 'choker', 'payal'],
    aabharan: ['jewelry', 'jewellery', 'ornament', 'choker', 'payal'],
    odave: ['jewelry', 'jewellery', 'ornament', 'choker', 'payal'],
    'ಬೆಳ್ಳಿ': ['silver'],
    belli: ['silver'],
    'ಆನೆ': ['elephant'],
    aane: ['elephant'],
    'ಟೋಪಿ': ['topi', 'cap', 'headwear'],
    'ಜೈಪುರ': ['jaipur'],
    'ಚನ್ನಪಟ್ಟಣ': ['channapatna'],
    'ಮೈಸೂರು': ['mysore'],
    'ಬೀದರ್': ['bidar'],
    'ಕುಲ್ಲು': ['kullu']
  };

  const PRODUCT_TYPE_GROUPS = [
    ['vase', 'surahi', 'pottery', 'ceramic'],
    ['topi', 'cap', 'headwear'],
    ['stole', 'shawl', 'saree', 'dupatta'],
    ['doll', 'toy', 'figurine', 'deity', 'musician']
  ];
  const TYPE_NOUNS_SET = new Set(PRODUCT_TYPE_GROUPS.flat());

  // Bounded, GC-safe caches keyed by caller's catalogue array reference (zero cross-catalogue contamination)
  let INDEX_CACHE = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  let VOCAB_CACHE = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  let CATALOG_STATE_CACHE = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  const CACHE_STATS = {
    indexHits: 0,
    indexMisses: 0,
    indexInvalidations: 0,
    indexBuilds: 0,
    lastIndexBuildMs: 0,
    totalIndexBuildMs: 0,
    vocabHits: 0,
    vocabMisses: 0,
    vocabBuilds: 0
  };

  function nowMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function getCatalogCacheStats() {
    const totalIndexLookups = CACHE_STATS.indexHits + CACHE_STATS.indexMisses;
    const totalVocabLookups = CACHE_STATS.vocabHits + CACHE_STATS.vocabMisses;
    return {
      ...CACHE_STATS,
      hitRatePct: totalIndexLookups > 0
        ? Number(((CACHE_STATS.indexHits / totalIndexLookups) * 100).toFixed(2))
        : 0,
      vocabHitRatePct: totalVocabLookups > 0
        ? Number(((CACHE_STATS.vocabHits / totalVocabLookups) * 100).toFixed(2))
        : 0
    };
  }

  function resetCatalogCacheStats() {
    CACHE_STATS.indexHits = 0;
    CACHE_STATS.indexMisses = 0;
    CACHE_STATS.indexInvalidations = 0;
    CACHE_STATS.indexBuilds = 0;
    CACHE_STATS.lastIndexBuildMs = 0;
    CACHE_STATS.totalIndexBuildMs = 0;
    CACHE_STATS.vocabHits = 0;
    CACHE_STATS.vocabMisses = 0;
    CACHE_STATS.vocabBuilds = 0;
  }

  function clearCatalogCaches() {
    if (typeof WeakMap !== 'undefined') {
      INDEX_CACHE = new WeakMap();
      VOCAB_CACHE = new WeakMap();
      CATALOG_STATE_CACHE = new WeakMap();
    }
  }

  // Canonical state equality variants for index-friendly MongoDB B-tree queries (Phase 2)
  const CANONICAL_STATE_VARIANTS = new Map([
    ['andhra pradesh', ['Andhra Pradesh']],
    ['arunachal pradesh', ['Arunachal Pradesh']],
    ['assam', ['Assam']],
    ['bihar', ['Bihar']],
    ['chandigarh', ['Chandigarh']],
    ['chhattisgarh', ['Chhattisgarh']],
    ['delhi', ['Delhi']],
    ['goa', ['Goa']],
    ['gujarat', ['Gujarat']],
    ['haryana', ['Haryana']],
    ['himachal pradesh', ['Himachal Pradesh']],
    ['jammu and kashmir', ['Jammu and Kashmir', 'Jammu & Kashmir']],
    ['jammu & kashmir', ['Jammu and Kashmir', 'Jammu & Kashmir']],
    ['jharkhand', ['Jharkhand']],
    ['karnataka', ['Karnataka']],
    ['kerala', ['Kerala']],
    ['ladakh', ['Ladakh']],
    ['madhya pradesh', ['Madhya Pradesh']],
    ['maharashtra', ['Maharashtra']],
    ['manipur', ['Manipur']],
    ['meghalaya', ['Meghalaya']],
    ['mizoram', ['Mizoram']],
    ['nagaland', ['Nagaland']],
    ['odisha', ['Odisha', 'Orissa']],
    ['orissa', ['Odisha', 'Orissa']],
    ['puducherry', ['Puducherry']],
    ['punjab', ['Punjab']],
    ['rajasthan', ['Rajasthan']],
    ['sikkim', ['Sikkim']],
    ['tamil nadu', ['Tamil Nadu']],
    ['telangana', ['Telangana']],
    ['tripura', ['Tripura']],
    ['uttar pradesh', ['Uttar Pradesh']],
    ['uttarakhand', ['Uttarakhand']],
    ['west bengal', ['West Bengal']]
  ]);

  const DOMAIN_VOCAB_SEEDS = [
    'karnataka', 'rajasthan', 'kashmir', 'maharashtra', 'gujarat', 'odisha', 'assam',
    'kerala', 'bihar', 'punjab', 'telangana', 'chhattisgarh', 'jharkhand', 'uttarakhand',
    'jaipur', 'channapatna', 'bidriware', 'banarasi', 'pashmina', 'patola', 'pattachitra',
    'madhubani', 'chikankari', 'kalamkari', 'dokra', 'terracotta', 'meenakari', 'kanchipuram',
    'sambalpuri', 'phulkari', 'kolhapuri', 'thanjavur', 'pottery', 'handicrafts', 'dolls',
    'toys', 'vase', 'shawl', 'saree', 'silk', 'jewelry', 'wood', 'brass', 'silver'
  ];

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
  function normalizeIndicNumerals(str) {
    return String(str || '').replace(/[\u0966-\u096F\u0CE6-\u0CEF]/g, (ch) => {
      const code = ch.charCodeAt(0);
      if (code >= 0x0966 && code <= 0x096F) return String(code - 0x0966);
      if (code >= 0x0CE6 && code <= 0x0CEF) return String(code - 0x0CE6);
      return ch;
    });
  }

  function detectQueryLanguage(rawQuery) {
    const text = String(rawQuery || '').trim();
    if (!text) return 'english';
    if (/[\u0C80-\u0CFF]/.test(text)) return 'kannada';
    if (/[\u0900-\u097F]/.test(text)) {
      if (/(?:दिखाओ|चाहिए|रुपये|के\s+अंदर|से\s+कम|से\s+ज्यादा)/.test(text)) return 'hinglish';
      return 'marathi';
    }
    const lower = text.toLowerCase();
    if (/\b(?:peksha|dakhva|dakhava|khelani|khelane|kimtichi|kimtiche|pahije|nako|fuldani|phuldani|matichi|rupayanpeksha|paryant|sanga|ahe)\b/.test(lower)) {
      return 'marathi';
    }
    if (/\b(?:kadime|kammi|ginta|kkinta|torisi|thorisi|aatike|aatikegalu|atike|atikegalu|marada|beleya|beleyalli|rupayiginta|beku|beda|hoodani|mannina|neeli|kodi)\b/.test(lower)) {
      return 'kannada';
    }
    if (/\b(?:dikhao|chahiye|rupaye|rupay|andar|zyada|kam|behtar|achha|nahi|khilona|khilone|mitti|haathi|phool|neele|cheezein|pasand|kuch|milega)\b/.test(lower)) {
      return 'hinglish';
    }
    return 'english';
  }

  function parsePriceNumber(rawValue) {
    if (rawValue === null || rawValue === undefined) return null;
    const cleaned = normalizeIndicNumerals(rawValue)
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

    let working = normalizeIndicNumerals(rawQuery).replace(/\bek\s+(rupaye|rupay|rupees?|rs\.?|inr)\b/gi, '1 $1');
    let minPrice = null;
    let minInclusive = true;
    let maxPrice = null;
    let maxInclusive = true;
    const extractedPhrases = [];

    const unitSuffixGuard = '(?!\\s*(?:ml|l|litre|liters|g|gm|grams|kg|cm|mm|m|ft|inch|inches|in|x\\s*\\d|%|st|nd|rd|th|pcs|pieces|items|pack|sets|yr|yrs|years)\\b)';
    const numGroup = '(\\d[\\d,]*(?:\\.\\d+)?)' + unitSuffixGuard;
    const currencyOpt = '(?:(?:rs\\.?|inr|₹)\\s*)?';
    const currWordOpt = '(?:\\s*(?:rupees?|rupaye|rupayan?|rupay|rupayi|rs\\.?|inr|रुपये|रुपयां|रुपयांपेक्षा|रुपयांच्या|ರೂಪಾಯಿ(?:ಗಳ)?))?';

    const applyMax = (val, inclusive, matchedText) => {
      const parsed = parsePriceNumber(val);
      if (parsed === null) return;
      if (maxPrice === null || parsed < maxPrice || (parsed === maxPrice && !inclusive)) {
        maxPrice = parsed;
        maxInclusive = inclusive;
      }
      if (matchedText) extractedPhrases.push(matchedText.trim());
    };

    const applyMin = (val, inclusive, matchedText) => {
      const parsed = parsePriceNumber(val);
      if (parsed === null) return;
      if (minPrice === null || parsed > minPrice || (parsed === minPrice && !inclusive)) {
        minPrice = parsed;
        minInclusive = inclusive;
      }
      if (matchedText) extractedPhrases.push(matchedText.trim());
    };

    // 1a. Hinglish numeric ranges: "900 se 975 rupaye tak", "4100 se 4300 tak", "1800 se 1900"
    const hinglishRangeRegex = new RegExp(
      '(?:^|[\\s,;(])(' + currencyOpt + numGroup + currWordOpt + '\\s+se\\s+' + currencyOpt + numGroup + currWordOpt + '(?:\\s*(?:tak|ke\\s+beech|ke\\s+andar))?)(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(hinglishRangeRegex, (full, clause, lowRaw, highRaw) => {
      const low = parsePriceNumber(lowRaw);
      const high = parsePriceNumber(highRaw);
      if (low !== null && high !== null && low <= high) {
        applyMin(low, true, clause);
        applyMax(high, true, null);
        return ' ';
      }
      return full;
    });

    // 1b. English range: "between ₹500 and ₹2000" / "from 500 to 2000"
    const rangeRegex = new RegExp(
      '(?:^|[\\s,;(])((?:between|from)\\s+' + currencyOpt + numGroup + currWordOpt + '\\s+(?:and|to|-)\\s+' + currencyOpt + numGroup + currWordOpt + ')(?=$|[\\s.,;!?()])',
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

    // 2a. English inclusive upper FIRST so "no more than" is NOT hijacked by "more than"
    const inclusiveUpperRegex = new RegExp(
      '(?:^|[\\s,;(])((?:at\\s+most|up\\s+to|upto|within|not\\s+more\\s+than|no\\s+more\\s+than|max(?:imum)?(?:\\s+price)?)\\s+' + currencyOpt + numGroup + currWordOpt + ')(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(inclusiveUpperRegex, (full, clause, valRaw) => {
      applyMax(valRaw, true, clause);
      return ' ';
    });

    // 2b. English inclusive lower FIRST so "no less than" is NOT hijacked by "less than"
    const inclusiveLowerRegex = new RegExp(
      '(?:^|[\\s,;(])((?:at\\s+least|not\\s+less\\s+than|no\\s+less\\s+than|min(?:imum)?(?:\\s+price)?|starting\\s+(?:at|from))\\s+' + currencyOpt + numGroup + currWordOpt + ')(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(inclusiveLowerRegex, (full, clause, valRaw) => {
      applyMin(valRaw, true, clause);
      return ' ';
    });

    // 2c. Hinglish inclusive lower: "kam se kam 2800 rupaye"
    const hinglishInclusiveLowerRegex = new RegExp(
      '(?:^|[\\s,;(])(kam\\s+se\\s+kam\\s+' + currencyOpt + numGroup + currWordOpt + ')(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(hinglishInclusiveLowerRegex, (full, clause, valRaw) => {
      applyMin(valRaw, true, clause);
      return ' ';
    });

    // 3a. English strict upper bound: "under ₹3,000", "below Rs. 1000", "less than 2000"
    const strictUpperRegex = new RegExp(
      '(?:^|[\\s,;(])((?:under|below|less\\s+than|cheaper\\s+than|lower\\s+than)\\s+' + currencyOpt + numGroup + currWordOpt + ')(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(strictUpperRegex, (full, clause, valRaw) => {
      applyMax(valRaw, false, clause);
      return ' ';
    });

    // 3b. Hinglish strict upper bound: "1000 se kam", "1000 ke neeche", "1000 ke niche", "1000 ke andar"
    const hinglishStrictUpperRegex = new RegExp(
      '(?:^|[\\s,;(])(' + currencyOpt + numGroup + currWordOpt + '\\s*(?:se\\s+kam|ke\\s+neeche|ke\\s+niche|ke\\s+andar))(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(hinglishStrictUpperRegex, (full, clause, valRaw) => {
      applyMax(valRaw, false, clause);
      return ' ';
    });

    // 3c. Hinglish inclusive upper bound: "1000 rupaye tak"
    const hinglishInclusiveUpperRegex = new RegExp(
      '(?:^|[\\s,;(])(' + currencyOpt + numGroup + currWordOpt + '\\s*tak)(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(hinglishInclusiveUpperRegex, (full, clause, valRaw) => {
      applyMax(valRaw, true, clause);
      return ' ';
    });

    // 4a. English strict lower bound: "above ₹1000", "over Rs. 1000", "more than 1000"
    const strictLowerRegex = new RegExp(
      '(?:^|[\\s,;(])((?:above|over|more\\s+than|greater\\s+than|costlier\\s+than|higher\\s+than)\\s+' + currencyOpt + numGroup + currWordOpt + ')(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(strictLowerRegex, (full, clause, valRaw) => {
      applyMin(valRaw, false, clause);
      return ' ';
    });

    // 4b. Hinglish strict lower bound: "2900 rupaye se zyada", "se jyada", "se adhik", "se upar"
    const hinglishStrictLowerRegex = new RegExp(
      '(?:^|[\\s,;(])(' + currencyOpt + numGroup + currWordOpt + '\\s*(?:se\\s+zyada|se\\s+jyada|se\\s+adhik|se\\s+upar))(?=$|[\\s.,;!?()])',
      'gi'
    );
    working = working.replace(hinglishStrictLowerRegex, (full, clause, valRaw) => {
      applyMin(valRaw, false, clause);
      return ' ';
    });

    // 5a. Marathi & Kannada numeric ranges: "1000 te 3000 rupaye", "१००० ते ३००० रुपये", "1000 rinda 3000 rupayi"
    const indicRangeRegex = new RegExp(
      '(?:^|[\\s,;(])(' + currencyOpt + numGroup + currWordOpt + '\\s*(?:ते|te|ರಿಂದ|rinda)\\s*' + currencyOpt + numGroup + currWordOpt + ')',
      'gi'
    );
    working = working.replace(indicRangeRegex, (full, clause, lowRaw, highRaw) => {
      const low = parsePriceNumber(lowRaw);
      const high = parsePriceNumber(highRaw);
      if (low !== null && high !== null) {
        applyMin(Math.min(low, high), true, clause);
        applyMax(Math.max(low, high), true, null);
        return ' ';
      }
      return full;
    });

    // 5b. Marathi & Kannada strict upper: "१००० रुपयांपेक्षा कमी", "1000 rupayanpeksha kami", "₹1000ಕ್ಕಿಂತ ಕಡಿಮೆ", "1000 rupayiginta kadime"
    const indicStrictUpperRegex = new RegExp(
      '(?:^|[\\s,;(])(' + currencyOpt + numGroup + '\\s*(?:रुपयां?पेक्षा|रुपये\\s*पेक्षा|rupayan?peksha|rupaye\\s*peksha|पेक्षा|peksha|ರೂಪಾಯಿ(?:ಗಳ)?(?:ಕ್ಕಿಂತ|ಗಿಂತ)|rupayi(?:ginta|kkinta)|ಕ್ಕಿಂತ|ಗಿಂತ|kkinta|ginta)\\s*(?:कमी|लहान|स्वस्त|kami|lahan|swast|ಕಡಿಮೆ|ಕಮ್ಮಿ|kadime|kammi))',
      'gi'
    );
    working = working.replace(indicStrictUpperRegex, (full, clause, valRaw) => {
      applyMax(valRaw, false, clause);
      return ' ';
    });

    // 5c. Marathi & Kannada inclusive upper: "१००० रुपयांच्या आत", "१००० पर्यंत", "1000 paryant", "1000 olage", "1000 varege"
    const indicInclusiveUpperRegex = new RegExp(
      '(?:^|[\\s,;(])(' + currencyOpt + numGroup + '\\s*(?:रुपये|रुपयां?च्या|rupaye|rupayanchya|ರೂಪಾಯಿ(?:ಗಳ)?|rupayi)?\\s*(?:पर्यंत|आत|paryant|chya\\s+aat|aat|ಒಳಗೆ|ಒಳಗಾಗಿ|ವರೆಗೆ|olage|olagagi|varege))',
      'gi'
    );
    working = working.replace(indicInclusiveUpperRegex, (full, clause, valRaw) => {
      applyMax(valRaw, true, clause);
      return ' ';
    });

    const indicPrefixMaxRegex = new RegExp(
      '(?:^|[\\s,;(])((?:जास्तीत\\s*जास्त|jastit\\s*jast|ಗರಿಷ್ಠ|garishta)\\s*' + currencyOpt + numGroup + currWordOpt + ')',
      'gi'
    );
    working = working.replace(indicPrefixMaxRegex, (full, clause, valRaw) => {
      applyMax(valRaw, true, clause);
      return ' ';
    });

    // 5d. Marathi & Kannada strict lower: "१००० रुपयांपेक्षा जास्त", "1000 rupayanpeksha jast", "1000 rupayiginta hechhu"
    const indicStrictLowerRegex = new RegExp(
      '(?:^|[\\s,;(])(' + currencyOpt + numGroup + '\\s*(?:रुपयां?पेक्षा|रुपये\\s*पेक्षा|rupayan?peksha|rupaye\\s*peksha|पेक्षा|peksha|ರೂಪಾಯಿ(?:ಗಳ)?(?:ಕ್ಕಿಂತ|ಗಿಂತ)|rupayi(?:ginta|kkinta)|ಕ್ಕಿಂತ|ಗಿಂತ|kkinta|ginta)\\s*(?:जास्त|अधिक|महाग|jast|adhik|mahag|ಹೆಚ್ಚು|ಜಾಸ್ತಿ|hechhu|jaasti))',
      'gi'
    );
    working = working.replace(indicStrictLowerRegex, (full, clause, valRaw) => {
      applyMin(valRaw, false, clause);
      return ' ';
    });

    // 5e. Marathi & Kannada inclusive lower: "किमान १०००", "कमीत कमी १०००", "kamit kami 1000", "ಕನಿಷ್ಠ 1000", "kanishta 1000"
    const indicInclusiveLowerRegex = new RegExp(
      '(?:^|[\\s,;(])((?:किमान|कमीत\\s*कमी|kiman|kamit\\s*kami|ಕನಿಷ್ಠ|kanishta)\\s*' + currencyOpt + numGroup + currWordOpt + ')',
      'gi'
    );
    working = working.replace(indicInclusiveLowerRegex, (full, clause, valRaw) => {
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
      const cached = VOCAB_CACHE.get(items);
      if (cached && cached.length === items.length) {
        CACHE_STATS.vocabHits++;
        return cached.vocab;
      }
    }

    CACHE_STATS.vocabMisses++;
    CACHE_STATS.vocabBuilds++;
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
      VOCAB_CACHE.set(items, { length: items.length, vocab });
    }
    return vocab;
  }

  /**
   * Generates a controlled "Did you mean?" query when exact tokens miss,
   * rejecting low-confidence corrections for gibberish/unrelated terms.
   */
  function suggestSpelling(cleanedQuery, vocabInput, prebuiltEntries = null) {
    const tokens = extractSearchTokens(cleanedQuery);
    if (tokens.length === 0) {
      return { didYouMean: null, correctedTokens: [], typoTokens: [] };
    }

    const vocab = vocabInput instanceof Map ? vocabInput : buildCatalogVocabulary(vocabInput || []);
    let vocabEntries = prebuiltEntries;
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

      if (!vocabEntries) {
        vocabEntries = Array.from(vocab.entries());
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

  function stemWord(w) {
    const s = String(w || '').toLowerCase().trim();
    if (!s) return '';
    if (IRREGULAR_MORPH[s]) return IRREGULAR_MORPH[s];
    if (BILINGUAL_SYNONYMS[s]) return s;
    if (/^[a-z]+$/.test(s)) {
      if (s.length > 4 && s.endsWith('ies')) return s.slice(0, -3) + 'y';
      if (s.length > 4 && s.endsWith('es') && !/(?:ses|xes|zes|ches|shes)$/.test(s)) {
        return s.slice(0, -1);
      }
      if (s.length > 3 && s.endsWith('s') && !s.endsWith('ss')) return s.slice(0, -1);
      return s;
    }
    const indicSuffixes = ['च्या', 'ची', 'चा', 'चे', 'मध्ये', 'मधील', 'साठी', 'ಗಳನ್ನು', 'ಗಳು', 'ಯಲ್ಲಿ', 'ಅಲ್ಲಿ', 'ನ', 'ದ', 'ಕ್ಕೆ', 'ಗೆ'];
    for (const suf of indicSuffixes) {
      if (s.length > suf.length + 2 && s.endsWith(suf)) {
        const base = s.slice(0, -suf.length);
        if (BILINGUAL_SYNONYMS[base] || CITY_TO_STATE_MAP.some(([c]) => c === base) || STATE_EXTRACTION_MAP.some(([st]) => st === base)) {
          return base;
        }
      }
    }
    return s;
  }

  function splitAndStemText(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[\u2018\u2019']/g, '')
      .replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ')
      .replace(/-/g, ' ')
      .split(/\s+/)
      .map(t => stemWord(t))
      .filter(Boolean);
  }

  function getOrBuildCatalogIndex(normalizedItems) {
    if (INDEX_CACHE && Array.isArray(normalizedItems) && INDEX_CACHE.has(normalizedItems)) {
      const cached = INDEX_CACHE.get(normalizedItems);
      if (cached && cached.size === normalizedItems.length) {
        CACHE_STATS.indexHits++;
        return cached;
      }
    }
    CACHE_STATS.indexMisses++;
    CACHE_STATS.indexBuilds++;
    const t0 = nowMs();
    const docs = new Map();
    const docList = new Array(normalizedItems.length);
    const postings = new Map();
    const df = new Map();
    const N = normalizedItems.length || 1;
    for (let idx = 0; idx < normalizedItems.length; idx++) {
      const item = normalizedItems[idx];
      const fieldsText = [
        item.name,
        item.craft,
        item.giTag,
        item.category,
        item.state,
        item.district,
        item.originHub,
        item.description
      ].join(' ');
      const terms = splitAndStemText(fieldsText);
      const tfMap = new Map();
      for (const t of terms) {
        tfMap.set(t, (tfMap.get(t) || 0) + 1);
      }
      const identityTerms = new Set([
        ...splitAndStemText(item.name),
        ...splitAndStemText(item.craft),
        ...splitAndStemText(item.category)
      ]);
      const docEntry = { idx, tfMap, identityTerms, length: terms.length };
      docList[idx] = docEntry;
      docs.set(String(item.id || item._id), docEntry);
      for (const t of tfMap.keys()) {
        df.set(t, (df.get(t) || 0) + 1);
        let list = postings.get(t);
        if (!list) {
          list = [];
          postings.set(t, list);
        }
        list.push(idx);
      }
    }
    const idf = new Map();
    for (const [t, freq] of df.entries()) {
      idf.set(t, Math.log((N - freq + 0.5) / (freq + 0.5) + 1));
    }
    const buildMs = nowMs() - t0;
    CACHE_STATS.lastIndexBuildMs = Number(buildMs.toFixed(3));
    CACHE_STATS.totalIndexBuildMs = Number((CACHE_STATS.totalIndexBuildMs + buildMs).toFixed(3));
    const built = {
      size: normalizedItems.length,
      docs,
      docList,
      postings,
      idf,
      vocab: [...idf.keys()].filter(t => t.length >= 3)
    };
    if (INDEX_CACHE && Array.isArray(normalizedItems)) {
      INDEX_CACHE.set(normalizedItems, built);
    }
    return built;
  }

  /**
   * Checks whether a cached catalogue state still matches the raw items array
   * using O(N) scalar pointer/primitive comparisons (zero JSON serialization or hashing).
   * Detects additions, deletions, item replacements, price changes, stock toggles,
   * and any metadata/text updates immediately.
   */
  function isCatalogStateFresh(rawItems, state) {
    const len = rawItems.length;
    if (len !== state.rawLength) return false;
    const refs = state.rawRefs;
    const snap = state.snap;
    for (let i = 0; i < len; i++) {
      const r = rawItems[i];
      if (r !== refs[i]) return false;
      if (!r) continue;
      if (
        r.price !== snap.price[i] ||
        r.inStock !== snap.inStock[i] ||
        r.isAvailable !== snap.isAvailable[i] ||
        r.available !== snap.available[i] ||
        r.stock !== snap.stock[i] ||
        r.stockCount !== snap.stockCount[i] ||
        r.name !== snap.name[i] ||
        r.title !== snap.title[i] ||
        r.craft !== snap.craft[i] ||
        r.giTag !== snap.giTag[i] ||
        r.state !== snap.state[i] ||
        r.region !== snap.region[i] ||
        r.category !== snap.category[i] ||
        r.district !== snap.district[i] ||
        r.originHub !== snap.originHub[i] ||
        r.description !== snap.description[i] ||
        r.badge !== snap.badge[i] ||
        r.artisan !== snap.artisan[i] ||
        r.giNumber !== snap.giNumber[i] ||
        r.giTagged !== snap.giTagged[i] ||
        r.rating !== snap.rating[i] ||
        r.id !== snap.id[i] ||
        r._id !== snap._id[i]
      ) {
        return false;
      }
    }
    return true;
  }

  function getOrBuildCatalogState(rawItems, needsTextIndex = false) {
    const isArr = Array.isArray(rawItems);
    const cached = isArr && CATALOG_STATE_CACHE ? CATALOG_STATE_CACHE.get(rawItems) : null;

    if (cached && isCatalogStateFresh(rawItems, cached)) {
      if (!needsTextIndex) {
        return cached;
      }
      if (cached.index) {
        CACHE_STATS.indexHits++;
        return cached;
      }
      // Lazily build text index + vocab on first text query against this already-normalized state
      buildStateTextIndex(cached);
      return cached;
    }

    if (cached) {
      CACHE_STATS.indexInvalidations++;
    }

    const len = isArr ? rawItems.length : 0;
    const rawRefs = new Array(len);
    const snap = {
      price: new Array(len),
      inStock: new Array(len),
      isAvailable: new Array(len),
      available: new Array(len),
      stock: new Array(len),
      stockCount: new Array(len),
      name: new Array(len),
      title: new Array(len),
      craft: new Array(len),
      giTag: new Array(len),
      state: new Array(len),
      region: new Array(len),
      category: new Array(len),
      district: new Array(len),
      originHub: new Array(len),
      description: new Array(len),
      badge: new Array(len),
      artisan: new Array(len),
      giNumber: new Array(len),
      giTagged: new Array(len),
      rating: new Array(len),
      id: new Array(len),
      _id: new Array(len)
    };

    const normalized = [];
    const meta = [];
    const byState = new Map();
    const byCategory = new Map();

    for (let i = 0; i < len; i++) {
      const r = rawItems[i];
      rawRefs[i] = r;
      if (r) {
        snap.price[i] = r.price;
        snap.inStock[i] = r.inStock;
        snap.isAvailable[i] = r.isAvailable;
        snap.available[i] = r.available;
        snap.stock[i] = r.stock;
        snap.stockCount[i] = r.stockCount;
        snap.name[i] = r.name;
        snap.title[i] = r.title;
        snap.craft[i] = r.craft;
        snap.giTag[i] = r.giTag;
        snap.state[i] = r.state;
        snap.region[i] = r.region;
        snap.category[i] = r.category;
        snap.district[i] = r.district;
        snap.originHub[i] = r.originHub;
        snap.description[i] = r.description;
        snap.badge[i] = r.badge;
        snap.artisan[i] = r.artisan;
        snap.giNumber[i] = r.giNumber;
        snap.giTagged[i] = r.giTagged;
        snap.rating[i] = r.rating;
        snap.id[i] = r.id;
        snap._id[i] = r._id;
      }
      const norm = normalizeProduct(r);
      if (!norm) continue;
      const nIdx = normalized.length;
      normalized.push(norm);
      const stateLower = String(norm.state || '').toLowerCase();
      const catLower = String(norm.category || '').toLowerCase();
      meta.push({
        idx: nIdx,
        priceMinor: toMinorUnits(norm.price),
        nameLower: String(norm.name || '').toLowerCase(),
        craftLower: String(norm.craft || '').toLowerCase(),
        giTagLower: String(norm.giTag || '').toLowerCase(),
        stateLower,
        regionLower: String(norm.region || '').toLowerCase(),
        districtLower: String(norm.district || norm.originHub || '').toLowerCase(),
        categoryLower: catLower,
        descLower: String(norm.description || '').toLowerCase(),
        relatedText: `${norm.name} ${norm.craft} ${norm.state} ${norm.category}`
      });
      if (stateLower) {
        let sList = byState.get(stateLower);
        if (!sList) { sList = []; byState.set(stateLower, sList); }
        sList.push(nIdx);
      }
      if (catLower) {
        let cList = byCategory.get(catLower);
        if (!cList) { cList = []; byCategory.set(catLower, cList); }
        cList.push(nIdx);
      }
    }

    const state = {
      rawLength: len,
      rawRefs,
      snap,
      normalized,
      meta,
      byState,
      byCategory,
      index: null,
      vocab: null,
      vocabEntries: null
    };

    if (needsTextIndex) {
      buildStateTextIndex(state);
    }

    if (isArr && CATALOG_STATE_CACHE) {
      CATALOG_STATE_CACHE.set(rawItems, state);
    }
    return state;
  }

  function buildStateTextIndex(state) {
    CACHE_STATS.indexMisses++;
    CACHE_STATS.indexBuilds++;
    const t0 = nowMs();
    const normalizedItems = state.normalized;
    const docs = new Map();
    const docList = new Array(normalizedItems.length);
    const postings = new Map();
    const df = new Map();
    const N = normalizedItems.length || 1;

    for (let idx = 0; idx < normalizedItems.length; idx++) {
      const item = normalizedItems[idx];
      const fieldsText = [
        item.name,
        item.craft,
        item.giTag,
        item.category,
        item.state,
        item.district,
        item.originHub,
        item.description
      ].join(' ');
      const terms = splitAndStemText(fieldsText);
      const tfMap = new Map();
      for (const t of terms) {
        tfMap.set(t, (tfMap.get(t) || 0) + 1);
      }
      const identityTerms = new Set([
        ...splitAndStemText(item.name),
        ...splitAndStemText(item.craft),
        ...splitAndStemText(item.category)
      ]);
      const docEntry = { idx, tfMap, identityTerms, length: terms.length };
      docList[idx] = docEntry;
      docs.set(String(item.id || item._id), docEntry);
      for (const t of tfMap.keys()) {
        df.set(t, (df.get(t) || 0) + 1);
        let list = postings.get(t);
        if (!list) {
          list = [];
          postings.set(t, list);
        }
        list.push(idx);
      }
    }

    const idf = new Map();
    for (const [t, freq] of df.entries()) {
      idf.set(t, Math.log((N - freq + 0.5) / (freq + 0.5) + 1));
    }

    const buildMs = nowMs() - t0;
    CACHE_STATS.lastIndexBuildMs = Number(buildMs.toFixed(3));
    CACHE_STATS.totalIndexBuildMs = Number((CACHE_STATS.totalIndexBuildMs + buildMs).toFixed(3));

    state.index = {
      size: normalizedItems.length,
      docs,
      docList,
      postings,
      idf,
      vocab: [...idf.keys()].filter(t => t.length >= 3)
    };
  }

  function getStateVocabulary(state) {
    if (state.vocab) {
      CACHE_STATS.vocabHits++;
      return { vocab: state.vocab, entries: state.vocabEntries };
    }
    CACHE_STATS.vocabMisses++;
    CACHE_STATS.vocabBuilds++;
    const vocab = new Map();
    const addWord = (w, weight) => {
      const clean = w.toLowerCase().trim();
      if (clean.length < 4 || STOP_WORDS.has(clean) || /^\d+$/.test(clean)) return;
      vocab.set(clean, (vocab.get(clean) || 0) + weight);
    };
    for (const seed of DOMAIN_VOCAB_SEEDS) addWord(seed, 5);
    for (const raw of state.normalized) {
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
    state.vocab = vocab;
    state.vocabEntries = Array.from(vocab.entries());
    return { vocab: state.vocab, entries: state.vocabEntries };
  }

  function expandExcludedTerm(term) {
    const stemmed = stemWord(term);
    if (!stemmed) return [];
    const set = new Set([stemmed]);
    const syns = BILINGUAL_SYNONYMS[stemmed] || [];
    for (const s of syns) {
      const st = stemWord(s);
      if (st) set.add(st);
    }
    for (const grp of PRODUCT_TYPE_GROUPS) {
      if (grp.includes(stemmed)) {
        for (const g of grp) set.add(g);
      }
    }
    return [...set];
  }

  function analyzeSearchQuery(cleanedQuery, options = {}) {
    let working = String(cleanedQuery || '').trim();
    const excludedRaw = [];

    // 1. Extract explicit negations BEFORE stop-word or preference splitting
    working = working.replace(/(?:^|\s)([^\s,;.!?()]+)\s+(?:nahi|nahin|mat|nako|beda|नाही|नको|ಬೇಡ)(?=$|\s|[,;.!?()])/gi, (_, term) => {
      excludedRaw.push(term.toLowerCase());
      return ' ';
    });
    working = working.replace(/\b(?:not|no|without|except|excluding|bina|shivay|illade)\s+(?:a|an|the|any)?\s*([^\s,;.!?()]+)/gi, (_, term) => {
      excludedRaw.push(term.toLowerCase());
      return ' ';
    });

    const excludedTokens = [...new Set(excludedRaw.flatMap(expandExcludedTerm))];

    // 2. Separate optional preference clause from mandatory query clause
    let mandatoryText = working;
    let preferenceText = '';

    const prefMarkers = [
      /,\s*(?:preferably|ideally|especially)\b([\s\S]*)$/i,
      /\b(?:preferably|ideally|especially)\b([\s\S]*)$/i,
      /,\s*([^,]*?\b(?:ho\s+toh\s+(?:behtar|achha|acha|pehle\s+dikhana)|wala\s+design\s+pasand\s+hai|pasand\s+hai)[\s\S]*)$/i
    ];
    for (const rx of prefMarkers) {
      const m = mandatoryText.match(rx);
      if (m) {
        const before = mandatoryText.slice(0, m.index).trim();
        const pref = (m[1] !== undefined ? m[1] : m[0]).trim();
        const hasExternalConstraint = Boolean(
          (options.state && String(options.state).trim())
          || (options.category && String(options.category).trim() && String(options.category).toLowerCase() !== 'all')
          || options.minPrice != null
          || options.maxPrice != null
        );
        if (before || hasExternalConstraint) {
          mandatoryText = before;
          preferenceText = pref;
          break;
        }
      }
    }

    // 3. Extract state (explicit state first, then well-known craft city -> state)
    let detectedState = null;
    for (const [alias, canonical] of STATE_EXTRACTION_MAP) {
      const isAscii = /^[a-zA-Z\s]+$/.test(alias);
      const rx = isAscii
        ? new RegExp('\\b' + escapeRegex(alias) + '\\b', 'i')
        : new RegExp('(?:^|[\\s,;.!?()])' + escapeRegex(alias) + '(?:च्या|ची|चा|चे|मध्ये|ದ|ನ|ದಲ್ಲಿ)?(?=$|[\\s,;.!?()])', 'i');
      if (rx.test(mandatoryText)) {
        detectedState = canonical;
        mandatoryText = mandatoryText.replace(new RegExp(rx.source, 'ig'), ' ');
        break;
      }
    }

    if (!detectedState) {
      for (const [city, canonicalState] of CITY_TO_STATE_MAP) {
        const isAscii = /^[a-zA-Z\s]+$/.test(city);
        const rx = isAscii
          ? new RegExp('\\b' + escapeRegex(city) + '\\b', 'i')
          : new RegExp('(?:^|[\\s,;.!?()])' + escapeRegex(city) + '(?:च्या|ची|चा|चे|मध्ये|ದ|ನ|ದಲ್ಲಿ)?(?=$|[\\s,;.!?()])', 'i');
        if (rx.test(mandatoryText)) {
          detectedState = canonicalState;
          break;
        }
      }
    }

    const tokenizeClause = (txt) => {
      const words = String(txt || '')
        .toLowerCase()
        .replace(/[\u2018\u2019']/g, '')
        .replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ')
        .replace(/-/g, ' ')
        .split(/\s+/)
        .map(t => t.trim())
        .filter(Boolean);
      const out = [];
      for (const w of words) {
        if (NEGATION_WORDS.has(w)) continue;
        if (STOP_WORDS.has(w)) continue;
        const stemmed = stemWord(w);
        if (stemmed && !STOP_WORDS.has(stemmed) && stemmed.length >= 2) {
          out.push(stemmed);
        }
      }
      return [...new Set(out)];
    };

    const tokens = tokenizeClause(mandatoryText);
    const preferenceTokens = tokenizeClause(preferenceText);

    return {
      detectedState,
      mandatoryText: mandatoryText.replace(/\s+/g, ' ').trim(),
      preferenceText: preferenceText.replace(/\s+/g, ' ').trim(),
      tokens,
      preferenceTokens,
      excludedTokens
    };
  }

  function expandTokenVariants(tok, vocab, idf) {
    const variants = [{ term: tok, weight: 1.0, isTypo: false }];
    const syns = BILINGUAL_SYNONYMS[tok] || [];
    for (const s of syns) {
      const stemmed = stemWord(s);
      if (stemmed && stemmed !== tok) {
        variants.push({ term: stemmed, weight: 0.85, isTypo: false });
      }
    }

    const hasExactOrSyn = (idf && idf.has(tok)) || syns.some(s => idf && idf.has(stemWord(s)));
    if (!hasExactOrSyn && tok.length >= 4 && Array.isArray(vocab)) {
      const maxDist = tok.length >= 7 ? 2 : 1;
      let bestTerm = null;
      let bestDist = Infinity;
      for (const v of vocab) {
        if (Math.abs(v.length - tok.length) > maxDist) continue;
        const d = damerauLevenshtein(tok, v);
        if (d > 0 && d <= maxDist && d < bestDist) {
          bestDist = d;
          bestTerm = v;
        }
      }
      if (bestTerm) {
        variants.push({ term: bestTerm, weight: 0.8, isTypo: true });
      }
    }

    return variants;
  }

  function itemMatchesExcludedTerms(item, excludedTokens) {
    if (!excludedTokens || excludedTokens.length === 0) return false;
    const identityWords = new Set([
      ...splitAndStemText(item.name),
      ...splitAndStemText(item.craft),
      ...splitAndStemText(item.category)
    ]);
    return excludedTokens.some(t => identityWords.has(t));
  }

  function compileHardConstraintPredicates(options, constraints, analysis) {
    const minMinor = constraints.minPrice !== null ? toMinorUnits(constraints.minPrice) : null;
    const maxMinor = constraints.maxPrice !== null ? toMinorUnits(constraints.maxPrice) : null;

    const effectiveState = (options.state && String(options.state).trim())
      ? String(options.state).trim()
      : (analysis && analysis.detectedState ? analysis.detectedState : '');
    let stateRegex = null;
    if (effectiveState && effectiveState.toLowerCase() !== 'all') {
      const statePattern = escapeRegex(effectiveState).replace(/\b(and|&)\b/gi, '(and|&)');
      stateRegex = new RegExp(statePattern, 'i');
    }

    const excludedTokens = (analysis && Array.isArray(analysis.excludedTokens) && analysis.excludedTokens.length > 0)
      ? analysis.excludedTokens
      : null;

    let regLower = null;
    let statesForRegionLower = null;
    if (options.region && String(options.region).trim() && String(options.region).toLowerCase() !== 'all regions') {
      const reg = String(options.region).trim();
      regLower = reg.toLowerCase();
      statesForRegionLower = (REGION_STATES[reg] || []).map(s => s.toLowerCase());
    }

    const hasCategory = Boolean(options.category && String(options.category).trim() && String(options.category).toLowerCase() !== 'all');
    const hasCert = Boolean(options.cert && normalizeCertParam(options.cert));

    return {
      impossibleRange: constraints.impossibleRange,
      minMinor,
      minInclusive: constraints.minInclusive,
      maxMinor,
      maxInclusive: constraints.maxInclusive,
      stateRegex,
      excludedTokens,
      regLower,
      statesForRegionLower,
      hasCategory,
      category: options.category,
      hasCert,
      cert: options.cert
    };
  }

  function matchesHardConstraintsFast(item, itemMeta, docEntry, pred) {
    if (!item || item.inStock === false) return false;
    if (pred.impossibleRange) return false;

    const priceMinor = itemMeta ? itemMeta.priceMinor : toMinorUnits(item.price);
    if (priceMinor === null) return false;
    if (pred.minMinor !== null) {
      if (pred.minInclusive ? priceMinor < pred.minMinor : priceMinor <= pred.minMinor) return false;
    }
    if (pred.maxMinor !== null) {
      if (pred.maxInclusive ? priceMinor > pred.maxMinor : priceMinor >= pred.maxMinor) return false;
    }

    if (pred.stateRegex && !pred.stateRegex.test(item.state || '')) return false;

    if (pred.excludedTokens) {
      if (docEntry && docEntry.identityTerms) {
        if (pred.excludedTokens.some(t => docEntry.identityTerms.has(t))) return false;
      } else if (itemMatchesExcludedTerms(item, pred.excludedTokens)) {
        return false;
      }
    }

    if (pred.regLower) {
      const itemRegLower = itemMeta ? itemMeta.regionLower : String(item.region || '').toLowerCase();
      const itemStateLower = itemMeta ? itemMeta.stateLower : String(item.state || '').toLowerCase();
      const matchesRegField = itemRegLower === pred.regLower || itemRegLower.includes(pred.regLower);
      const matchesStateList = pred.statesForRegionLower.some(s => itemStateLower.includes(s));
      if (!matchesRegField && !matchesStateList) return false;
    }

    if (pred.hasCategory && !matchesCategoryFilter(item.category, pred.category)) return false;
    if (pred.hasCert && !matchesCertFilter(item, pred.cert)) return false;

    return true;
  }

  function matchesHardConstraints(item, options, constraints, analysis) {
    const pred = compileHardConstraintPredicates(options, constraints, analysis);
    return matchesHardConstraintsFast(item, null, null, pred);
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
  function scoreProductMatch(item, queryStr, tokens, isTypoMatch = false, preferenceTokens = [], precompiled = null) {
    const qNorm = precompiled ? precompiled.qNorm : String(queryStr || '').toLowerCase().replace(/\s+/g, ' ').trim();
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

    const tokenRegexes = precompiled
      ? precompiled.tokenRegexes
      : (tokens || []).map(tok => new RegExp(tokenToPattern(tok), 'i'));

    for (let i = 0; i < tokenRegexes.length; i++) {
      const rx = tokenRegexes[i];
      let tokenMatched = false;

      if (rx.test(nameLower)) { score += 45; tokenMatched = true; matchedCraftOrNameToken = true; }
      if (rx.test(craftLower) || rx.test(giTagLower)) { score += 38; tokenMatched = true; matchedCraftOrNameToken = true; }
      if (rx.test(stateLower) || rx.test(districtLower)) { score += 28; tokenMatched = true; matchedGeoToken = true; }
      if (rx.test(categoryLower)) { score += 20; tokenMatched = true; matchedCraftOrNameToken = true; }
      if (rx.test(descLower)) { score += 8; tokenMatched = true; }

      if (tokenMatched) matchedTokenCount++;
    }

    // Tier 4: Craft + geographical origin match
    if (tokenRegexes.length >= 2 && matchedCraftOrNameToken && matchedGeoToken) {
      score += 300;
    }

    // Bonus for matching every query token
    if (tokenRegexes.length > 0 && matchedTokenCount === tokenRegexes.length) {
      score += 80;
    }

    // Tier 6: Controlled spelling penalty so exact matches always outrank fuzzy matches
    if (isTypoMatch) {
      score = Math.max(1, score - 30);
    }

    // Soft preference boost (never filters out mandatory matches)
    if (Array.isArray(preferenceTokens) && preferenceTokens.length > 0) {
      const itemTerms = new Set([
        ...splitAndStemText(item.name),
        ...splitAndStemText(item.craft),
        ...splitAndStemText(item.category),
        ...splitAndStemText(item.description)
      ]);
      const prefVariantLists = precompiled
        ? precompiled.prefVariantLists
        : preferenceTokens.map(pt => [pt, ...(BILINGUAL_SYNONYMS[pt] || []).map(stemWord)].filter(Boolean));
      for (const variants of prefVariantLists) {
        if (variants.some(v => itemTerms.has(v))) {
          score += 120;
        }
      }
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

  function rankCatalogItems(items, queryStr, tokens, sort = 'relevance', isTypoMatch = false, preferenceTokens = []) {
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

    const precompiled = {
      qNorm: String(queryStr || '').toLowerCase().replace(/\s+/g, ' ').trim(),
      tokenRegexes: (tokens || []).map(tok => new RegExp(tokenToPattern(tok), 'i')),
      prefVariantLists: (preferenceTokens || []).map(pt => [pt, ...(BILINGUAL_SYNONYMS[pt] || []).map(stemWord)].filter(Boolean))
    };

    // Default / 'relevance' deterministic scoring
    return list
      .map(item => ({ item, score: scoreProductMatch(item, queryStr, tokens, isTypoMatch, preferenceTokens, precompiled) }))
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
    const topCatLower = topDirect && topDirect.category ? topDirect.category.toLowerCase() : '';
    const topStateLower = topDirect && topDirect.state ? topDirect.state.toLowerCase() : '';
    const tokenRegexes = tokens.map(tok => new RegExp(tokenToPattern(tok), 'i'));
    const scored = [];

    for (const item of candidates) {
      const idStr = String(item._id || item.id || item.name);
      if (directIds.has(idStr)) continue;

      let relScore = 0;
      const textFields = `${item.name} ${item.craft} ${item.state} ${item.category}`;
      for (let i = 0; i < tokenRegexes.length; i++) {
        if (tokenRegexes[i].test(textFields)) {
          relScore += 25;
        }
      }
      if (topDirect) {
        if (topCatLower && item.category && item.category.toLowerCase() === topCatLower) {
          relScore += 20;
        }
        if (topStateLower && item.state && item.state.toLowerCase() === topStateLower) {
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

    const analysis = analyzeSearchQuery(constraints.cleanedQuery, options);
    const effectiveState = (options.state && String(options.state).trim())
      ? String(options.state).trim()
      : (analysis.detectedState || '');

    if (effectiveState && effectiveState.toLowerCase() !== 'all') {
      const stateKey = effectiveState.toLowerCase().trim();
      const canonicalVariants = CANONICAL_STATE_VARIANTS.get(stateKey);
      if (canonicalVariants && canonicalVariants.length === 1) {
        mongoQuery.state = canonicalVariants[0];
      } else if (canonicalVariants && canonicalVariants.length > 1) {
        mongoQuery.state = { $in: canonicalVariants };
      } else {
        const statePattern = escapeRegex(effectiveState).replace(/\b(and|&)\b/gi, '(and|&)');
        mongoQuery.state = { $regex: statePattern, $options: 'i' };
      }
    }

    if (analysis.excludedTokens.length > 0) {
      const exclPat = analysis.excludedTokens.map(escapeRegex).join('|');
      const exclRx = { $regex: '\\b(?:' + exclPat + ')', $options: 'i' };
      mongoQuery.$nor = [{ name: exclRx }, { craft: exclRx }, { category: exclRx }];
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
      : analysis.tokens;

    const matchMode = options.tokenMatchMode === 'any' ? 'any' : 'all';
    const buildBilingualPattern = (tok) => {
      const syns = (BILINGUAL_SYNONYMS[tok] || []).map(stemWord).filter(Boolean);
      const allTerms = [...new Set([tok, ...syns])];
      return allTerms.map(tokenToPattern).join('|');
    };

    if (tokens.length > 0) {
      if (matchMode === 'any') {
        const anyOr = [];
        for (const tok of tokens) {
          const pat = buildBilingualPattern(tok);
          const rx = { $regex: pat, $options: 'i' };
          anyOr.push({ name: rx }, { craft: rx }, { state: rx }, { category: rx }, { description: rx });
        }
        andOrClauses.push({ $or: anyOr });
      } else {
        for (const tok of tokens) {
          const pat = buildBilingualPattern(tok);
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

    const analysis = analyzeSearchQuery(constraints.cleanedQuery, options);
    const tokens = analysis.tokens;
    const state = getOrBuildCatalogState(items, tokens.length > 0);
    const normalized = state.normalized;
    const pred = compileHardConstraintPredicates(options, constraints, analysis);

    let directMatches = [];
    let activeQueryStr = analysis.mandatoryText || constraints.cleanedQuery;
    let activeTokens = tokens;
    let didYouMean = null;
    let isTypoFallback = false;

    if (tokens.length === 0) {
      for (let i = 0; i < normalized.length; i++) {
        const docEntry = state.index ? state.index.docList[i] : null;
        if (matchesHardConstraintsFast(normalized[i], state.meta[i], docEntry, pred)) {
          directMatches.push(normalized[i]);
        }
      }
    } else {
      const index = state.index;
      const expandedTokens = tokens.map(t => ({ orig: t, variants: expandTokenVariants(t, index.vocab, index.idf) }));

      const requiredIdentityTokens = expandedTokens.filter(et =>
        !et.variants.some(v => TYPE_NOUNS_SET.has(v.term))
        && et.variants.some(v => !v.isTypo && (index.idf.get(v.term) || 0) >= 3.15)
      );

      const unknownModifierCount = expandedTokens.filter(et =>
        et.variants.every(v => !index.idf.has(v.term))
      ).length;

      const requestedTypeGroup = PRODUCT_TYPE_GROUPS.find(grp =>
        expandedTokens.some(et => et.variants.some(v => grp.includes(v.term)))
      );

      // Build candidate index set via inverted posting lists (100% mathematically equivalent to full scan)
      let candidateIndices = null;
      if (requiredIdentityTokens.length > 0) {
        // Intersect required identity token posting sets starting from smallest
        let smallestSet = null;
        for (const et of requiredIdentityTokens) {
          const unionForToken = new Set();
          for (const v of et.variants) {
            const plist = index.postings.get(v.term);
            if (plist) {
              for (let j = 0; j < plist.length; j++) unionForToken.add(plist[j]);
            }
          }
          if (unionForToken.size === 0) {
            smallestSet = unionForToken;
            break;
          }
          if (!smallestSet || unionForToken.size < smallestSet.size) {
            smallestSet = unionForToken;
          }
        }
        candidateIndices = smallestSet || new Set();
      } else {
        candidateIndices = new Set();
        for (const et of expandedTokens) {
          for (const v of et.variants) {
            const plist = index.postings.get(v.term);
            if (plist) {
              for (let j = 0; j < plist.length; j++) candidateIndices.add(plist[j]);
            }
          }
        }
      }

      // Precompute token weights once per query
      const tokenWeights = expandedTokens.map(et =>
        Math.max(...et.variants.filter(v => !v.isTypo).map(v => index.idf.get(v.term) || 1.5), 1.5)
      );
      const tokenHasTypeNoun = expandedTokens.map(et => et.variants.some(v => TYPE_NOUNS_SET.has(v.term)));
      const totalWeight = tokenWeights.reduce((a, b) => a + b, 0);

      const matchedEntries = [];
      let usedTypoExpansion = false;

      for (const idx of candidateIndices) {
        const item = normalized[idx];
        const doc = index.docList[idx];
        if (!doc) continue;
        if (!matchesHardConstraintsFast(item, state.meta[idx], doc, pred)) continue;

        // 1. Named Craft/Origin Identity Gate
        if (requiredIdentityTokens.length > 1) {
          const matchesAllIdentities = requiredIdentityTokens.every(et =>
            et.variants.some(v => doc.tfMap.has(v.term))
          );
          if (!matchesAllIdentities) continue;
        }

        // 2. Weighted meaningful token coverage
        let matchedWeight = 0;
        let matchedCount = 0;
        let hasStrongIdentity = false;

        for (let tIdx = 0; tIdx < expandedTokens.length; tIdx++) {
          const et = expandedTokens[tIdx];
          const exactIdf = tokenWeights[tIdx];
          const exactHit = et.variants.some(v => !v.isTypo && doc.tfMap.has(v.term));
          const typoHit = !exactHit && et.variants.some(v => v.isTypo && doc.tfMap.has(v.term));
          if (exactHit || typoHit) {
            matchedCount++;
            matchedWeight += exactIdf;
            if (typoHit) usedTypoExpansion = true;
            if (!tokenHasTypeNoun[tIdx] && exactIdf >= 3.15) {
              hasStrongIdentity = true;
            }
          }
        }

        if (matchedCount === 0) continue;
        if (unknownModifierCount >= 2 && !hasStrongIdentity) continue;
        if (unknownModifierCount > 0 && !hasStrongIdentity && matchedCount / tokens.length < 0.67) continue;

        const weightedCov = totalWeight > 0 ? matchedWeight / totalWeight : 0;
        const passes = tokens.length === 1
          ? matchedCount === 1
          : (hasStrongIdentity || weightedCov >= 0.45);
        if (!passes) continue;

        // 3. Product-type consistency guard (reuses pre-stemmed identityTerms)
        if (requestedTypeGroup && tokens.length >= 2) {
          const hasType = requestedTypeGroup.some(t => doc.identityTerms.has(t));
          if (!hasType) continue;
        }

        matchedEntries.push({ item, weightedCov });
      }

      directMatches = matchedEntries.map(e => e.item);

      if (usedTypoExpansion && directMatches.length > 0) {
        isTypoFallback = true;
        const { vocab, entries } = getStateVocabulary(state);
        const spelling = suggestSpelling(activeQueryStr, vocab, entries);
        if (spelling.didYouMean) {
          didYouMean = spelling.didYouMean;
        }
      } else if (directMatches.length === 0) {
        const { vocab, entries } = getStateVocabulary(state);
        const spelling = suggestSpelling(activeQueryStr, vocab, entries);
        if (spelling.didYouMean) {
          // Use posting lists + regex verification for corrected tokens
          const corrCandidateIdx = new Set();
          for (const ct of spelling.correctedTokens) {
            const st = stemWord(ct);
            const pl = index.postings.get(st) || index.postings.get(ct);
            if (pl) {
              for (let j = 0; j < pl.length; j++) corrCandidateIdx.add(pl[j]);
            }
          }
          const corrRegexes = spelling.correctedTokens.map(tok => new RegExp(tokenToPattern(tok), 'i'));
          const typoMatches = [];
          const checkIdxList = corrCandidateIdx.size > 0 ? corrCandidateIdx : null;
          if (checkIdxList) {
            for (const idx of checkIdxList) {
              const item = normalized[idx];
              if (!matchesHardConstraintsFast(item, state.meta[idx], index.docList[idx], pred)) continue;
              const hay = `${item.name} ${item.title} ${item.craft} ${item.giTag} ${item.state} ${item.category} ${item.district} ${item.originHub} ${item.description}`;
              if (corrRegexes.every(rx => rx.test(hay))) typoMatches.push(item);
            }
          }
          if (typoMatches.length > 0) {
            directMatches = typoMatches;
            activeQueryStr = spelling.didYouMean;
            activeTokens = spelling.correctedTokens;
            didYouMean = spelling.didYouMean;
            isTypoFallback = true;
          } else {
            const corrRelCandidates = [];
            for (const idx of corrCandidateIdx) {
              if (matchesHardConstraintsFast(normalized[idx], state.meta[idx], index.docList[idx], pred)) {
                corrRelCandidates.push(normalized[idx]);
              }
            }
            const partialOnCorrected = selectRelatedProducts(corrRelCandidates, [], spelling.didYouMean, spelling.correctedTokens, 4);
            if (partialOnCorrected.length > 0) {
              didYouMean = spelling.didYouMean;
              activeQueryStr = spelling.didYouMean;
              activeTokens = spelling.correctedTokens;
            }
          }
        }
      }
    }

    const rankedDirect = rankCatalogItems(directMatches, activeQueryStr, activeTokens, sortMode, isTypoFallback, analysis.preferenceTokens);
    const total = rankedDirect.length;

    let paginated = rankedDirect;
    let totalPages = 1;
    if (limit !== null) {
      totalPages = Math.max(1, Math.ceil(total / limit));
      const offset = (page - 1) * limit;
      paginated = rankedDirect.slice(offset, offset + limit);
    }

    // Gather bounded related candidates via posting lists + topDirect category/state buckets
    let relatedProducts = [];
    if (activeTokens.length > 0 && state.index) {
      const relIdxSet = new Set();
      for (const tok of activeTokens) {
        const st = stemWord(tok);
        const pl1 = state.index.postings.get(st);
        if (pl1) for (let j = 0; j < pl1.length; j++) relIdxSet.add(pl1[j]);
        const pl2 = tok !== st ? state.index.postings.get(tok) : null;
        if (pl2) for (let j = 0; j < pl2.length; j++) relIdxSet.add(pl2[j]);
      }
      const topDirect = rankedDirect[0] || null;
      if (topDirect) {
        if (topDirect.category) {
          const cList = state.byCategory.get(topDirect.category.toLowerCase());
          if (cList) for (let j = 0; j < cList.length; j++) relIdxSet.add(cList[j]);
        }
        if (topDirect.state) {
          const sList = state.byState.get(topDirect.state.toLowerCase());
          if (sList) for (let j = 0; j < sList.length; j++) relIdxSet.add(sList[j]);
        }
      }
      const relCandidates = [];
      for (const idx of relIdxSet) {
        if (matchesHardConstraintsFast(normalized[idx], state.meta[idx], state.index.docList[idx], pred)) {
          relCandidates.push(normalized[idx]);
        }
      }
      relatedProducts = selectRelatedProducts(relCandidates, rankedDirect, activeQueryStr, activeTokens, 4);
    }

    if (!didYouMean && activeQueryStr) {
      const { vocab, entries } = getStateVocabulary(state);
      const rawSpelling = suggestSpelling(constraints.cleanedQuery, vocab, entries);
      if (rawSpelling.didYouMean && rawSpelling.didYouMean.toLowerCase() !== constraints.cleanedQuery.toLowerCase()) {
        didYouMean = rawSpelling.didYouMean;
      }
    }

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
    queryCatalogItems,
    detectQueryLanguage,
    normalizeIndicNumerals,
    analyzeSearchQuery,
    getCatalogCacheStats,
    resetCatalogCacheStats,
    clearCatalogCaches
  };
}));
