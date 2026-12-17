const mongoose = require('mongoose');
const Product = require('../models/Product');
const { normalizeProduct } = require('./catalogService');
const { getGiCatalog, findGiItemById } = require('../utils/giCatalogCache');
const { BoundedTtlMap } = require('../utils/boundedTtlMap');

const SIMULATOR_ITEMS = {
  'demo-sambalpuri': {
    id: 'demo-sambalpuri',
    name: 'Sambalpuri Bandha Double Ikat Saree',
    state: 'Odisha',
    district: 'Bargarh & Sambalpur',
    craft: 'Sambalpuri Bandha (Double Ikat)',
    category: 'Handloom',
    price: 14500,
    artisan: 'Meenakshi Meher',
    giNumber: 'GI-22',
    description: 'Hand-woven double warp & weft tie-dye silk saree featuring traditional Sankha and Chakra motifs.',
    imageUrl: 'assets/products/sambalpuri_saree.webp',
    isDemo: true,
    sourceType: 'simulator_demo'
  },
  'demo-jaipur': {
    id: 'demo-jaipur',
    name: 'Jaipur Cobalt Quartz Blue Pottery Vase',
    state: 'Rajasthan',
    district: 'Kot Jewar, Jaipur',
    craft: 'Jaipur Blue Pottery',
    category: 'Pottery & Ceramics',
    price: 24800,
    artisan: 'Shri Gopal Saini',
    giNumber: 'GI-34',
    description: 'Zero-clay quartz stone powder vessel glazed with cobalt and copper oxides (Saathi simulator showcase item; distinct from the ₹3,400 catalog vase rj-blue-pottery-01).',
    imageUrl: 'assets/products/blue_pottery_vase.webp',
    isDemo: true,
    sourceType: 'simulator_demo'
  },
  'demo-banarasi': {
    id: 'demo-banarasi',
    name: 'Banarasi Kadwa Katan Silk Zari Saree',
    state: 'Uttar Pradesh',
    district: 'Madanpura, Varanasi',
    craft: 'Banarasi Brocade',
    category: 'Handloom',
    price: 38000,
    artisan: 'Mustafa Ahmed',
    giNumber: 'GI-99',
    description: 'Pure Katan mulberry silk saree woven on a hand-operated pit loom with Kadwa lock-weave zari.',
    imageUrl: 'assets/products/banarasi_saree.webp',
    isDemo: true,
    sourceType: 'simulator_demo'
  },
  'demo-dokra': {
    id: 'demo-dokra',
    name: 'Bastar Dokra Lost-Wax Tribal Sculpture',
    state: 'Chhattisgarh',
    district: 'Kondagaon, Bastar',
    craft: 'Bastar Dokra Metal Casting',
    category: 'Metal Craft',
    price: 15500,
    artisan: 'Budhilal Dewangan',
    giNumber: 'GI-83',
    description: 'One-of-a-kind non-ferrous brass casting created via the lost-wax (cire perdue) technique.',
    imageUrl: 'assets/products/dokra_sculpture.webp',
    isDemo: true,
    sourceType: 'simulator_demo'
  },
  'demo-kashmir': {
    id: 'demo-kashmir',
    name: 'Kashmiri Walnut Wood Carved Heirloom Tray',
    state: 'Jammu and Kashmir',
    district: 'Zaina Kadal, Srinagar',
    craft: 'Kashmiri Walnut Wood Carving',
    category: 'Woodcraft',
    price: 28500,
    artisan: 'Tariq Ahmad',
    giNumber: 'GI-182',
    description: 'Deep-relief walnut heartwood carving finished with river agate stone and natural beeswax.',
    imageUrl: 'assets/products/walnut_tray.webp',
    isDemo: true,
    sourceType: 'simulator_demo'
  },
  'demo-patola': {
    id: 'demo-patola',
    name: 'Patan Royal Double Ikat Patola Silk',
    state: 'Gujarat',
    district: 'Patan',
    craft: 'Patan Double Ikat Patola',
    category: 'Handloom',
    price: 210000,
    artisan: 'Salvi Bharatbhai',
    giNumber: 'GI-232',
    description: 'Geometric double-ikat silk heirloom woven by the Salvi custodian lineage.',
    imageUrl: 'assets/products/patola_saree.webp',
    isDemo: true,
    sourceType: 'simulator_demo'
  }
};

const KNOWLEDGE_BASE = {
  giRegistries: {
    'sambalpuri-ikat': {
      id: 'sambalpuri-ikat',
      name: 'Sambalpuri Bandha Saree & Fabrics',
      giTagNumber: 'GI-22',
      class: 'Class 24 (Textiles & Weaves)',
      region: 'Bargarh, Sonepur, Sambalpur (Odisha)',
      historicalEra: '12th Century AD lineage',
      craftType: 'Double Warp & Weft Tie-Dye (Bandha)',
      materials: ['Mulberry Silk / Organic Cotton', 'Plant Extracts & Mineral Pigments'],
      motifs: ['Sankha (Sacred Conch Shell)', 'Chakra (Wheel of Dharma)', 'Padma (Lotus)', 'Pasapalli (Royal Chessboard)'],
      authenticityTests: [
        'Warp-Weft Bleed: Both front and reverse sides of authentic Sambalpuri Bandha show matching color saturation.',
        'Feathered Edges: Genuine tie-dye features delicate, slightly soft motif edges from manual thread ties rather than sharp digital screen prints.',
        'Silk Purity Burn Test: A natural silk thread yields crisp ash with a singed-hair aroma.'
      ],
      counterfeitComparison: 'Machine screen prints use polyester yarns and surface ink, whereas handloom Bandha involves manual thread calculation and tying prior to weaving.'
    },
    'jaipur-blue-pottery': {
      id: 'jaipur-blue-pottery',
      name: 'Jaipur Blue Pottery',
      giTagNumber: 'GI-34',
      class: 'Class 21 (Non-Clay Ceramics)',
      region: 'Jaipur, Kot Jewar (Rajasthan)',
      historicalEra: '14th Century Turko-Persian migration; Royal revival under Maharaja Sawai Ram Singh II (1835–1880)',
      craftType: 'Quartz Vitreous Alchemy (Zero-Clay Low-Fire)',
      materials: ['Quartz Stone Powder', 'Multani Mitti (Fuller Earth)', 'Katira Gond (Gum)', 'Borax & Powdered Glass', 'Cobalt & Copper Oxide Glazes'],
      motifs: ['Persian Arabesques', 'Gulab (Rose) Vines', 'Mayur (Peacock)', 'Geometric Jaali patterns'],
      authenticityTests: [
        'Clay-Free Body: Unlike conventional terracotta, the base matrix is ground quartz dough rather than red or yellow clay.',
        'Cool-to-Touch Matrix: Quartz mineral density stays noticeably cool to the touch.',
        'Vitreous Glaze: Low-fired glaze fuses mineral oxides into a glassy surface finish.'
      ],
      counterfeitComparison: 'Machine-molded clay pots sprayed with blue acrylic paint can peel and ring hollow compared to quartz-matrix Blue Pottery.'
    },
    'banarasi-brocade': {
      id: 'banarasi-brocade',
      name: 'Banarasi Brocade & Zari Weave',
      giTagNumber: 'GI-99',
      class: 'Class 24 (Silk & Metallic Weaves)',
      region: 'Varanasi / Kashi (Uttar Pradesh)',
      historicalEra: '16th Century Mughal Court ateliers and earlier Varanasi weaving traditions',
      craftType: 'Kadwa & Kadhwan Pit Loom Hand-Weaving',
      materials: ['Katan Mulberry Silk', 'Electroplated Silver-Core Zari'],
      motifs: ['Jall (Floral Mesh)', 'Shikargah (Hunting Forest)', 'Kalka / Paisley', 'Bel (Creeper) Borders'],
      authenticityTests: [
        'Kadwa Reverse Finish: Individual motifs are locked without long loose floats on the reverse side.',
        'Zari Core Inspection: Traditional silk-core zari differs from stiff plastic metallic Lurex.',
        'Drape & Handfeel: Pliable, balanced handloom silk texture.'
      ],
      counterfeitComparison: 'Power-loom replicas commonly use plastic Lurex threads with loose floats across the back.'
    },
    'bastar-dokra': {
      id: 'bastar-dokra',
      name: 'Bastar Dokra Metal Casting',
      giTagNumber: 'GI-83',
      class: 'Class 6 / Class 21 (Non-Ferrous Metallurgy)',
      region: 'Bastar, Kondagaon (Chhattisgarh)',
      historicalEra: 'Ancient lost-wax casting lineage (~2500 BCE)',
      craftType: 'Lost-Wax Casting (Cire Perdue)',
      materials: ['Beeswax (Mome)', 'River Clay Core', 'Brass / Bell Metal (Bronze)'],
      motifs: ['Tribal Sun & Moon Deities', 'Bison Horn Maria Dancers', 'Elephant & Horse Vahanas', 'Tree of Life'],
      authenticityTests: [
        'Single Unique Cast: The clay mould is broken to retrieve each piece, so no two pieces are identical.',
        'Wax Thread Striations: Visible organic spiral wax-cord texture and subtle hand asymmetries.',
        'Clay Core Traces: Interior cavities may retain traces of baked clay core.'
      ],
      counterfeitComparison: 'Factory die-cast duplicates show uniform mold seam lines and identical geometry.'
    },
    'kashmiri-walnut': {
      id: 'kashmiri-walnut',
      name: 'Kashmiri Walnut Wood Carving',
      giTagNumber: 'GI-182',
      class: 'Class 20 (Woodcraft & Fine Furniture)',
      region: 'Srinagar, Anantnag (Jammu & Kashmir)',
      historicalEra: '15th Century Kashmiri woodworking patronage',
      craftType: 'Deep Relief, Undercut & Open Carving',
      materials: ['Seasoned Juglans Regia (Kashmir Walnut Heartwood)', 'Natural Beeswax & River Agate Burnish'],
      motifs: ['Chinar Leaf', 'Rose & Lotus Vines', 'Badaam (Almond) Buta'],
      authenticityTests: [
        'Heartwood Grain Density: Rich dark brown natural walnut grain waves.',
        'Natural Wax Finish: Burnished with agate stone rather than glossy synthetic lacquer.',
        'Undercut Depth: Multi-layered carved relief.'
      ],
      counterfeitComparison: 'Stained softwood or MDF feels lighter and lacks continuous heartwood grain.'
    },
    'patan-patola': {
      id: 'patan-patola',
      name: 'Patan Double Ikat Patola',
      giTagNumber: 'GI-232',
      class: 'Class 24 (Luxury Heirlooms)',
      region: 'Patan (Gujarat)',
      historicalEra: '12th Century Solanki Dynasty (King Kumarpala patronage)',
      craftType: 'Double Ikat Resist Dyeing (Warp & Weft)',
      materials: ['Mulberry Silk', 'Natural Vegetable & Mineral Dyes'],
      motifs: ['Navratna (Nine Gems)', 'Pan Bhat (Pipal Leaf)', 'Fulwali Bhat (Floral)'],
      authenticityTests: [
        'Reversible Symmetry: Identical crisp pattern on both sides of the textile.',
        'Edge Feathering: Microscopic resist-dye alignment step marks.'
      ],
      counterfeitComparison: 'Single-ikat or printed imitations lack reversible warp-and-weft alignment.'
    },
    'thanjavur-temple-art': {
      id: 'thanjavur-temple-art',
      name: 'Thanjavur Gold Leaf & Temple Art',
      giTagNumber: 'GI-66',
      class: 'Class 16 / Class 14 (Fine Art & Jewellery)',
      region: 'Thanjavur (Tamil Nadu)',
      historicalEra: '16th Century Nayaka & Maratha Court traditions',
      craftType: '22k/24k Gold Leaf Embossing & Gem Inlay',
      materials: ['Jackfruit Wood Base', 'Limestone & Tamarind Seed Paste', 'Gold Foil & Uncut Gems'],
      motifs: ['Chola & Nayaka Deities', 'Temple Arch Mandapas'],
      authenticityTests: [
        'Raised Gesso Relief: Hand-sculpted chalk-and-tamarind embossing beneath gold foil.',
        'Gold Foil Warmth: Pure gold leaf retains warm lustre without flaking.'
      ],
      counterfeitComparison: 'Flat digital prints with metallic sticker foil lack sculptural gesso relief.'
    }
  },
  artisans: {
    'meenakshi-meher': {
      id: 'meenakshi-meher',
      name: 'Meenakshi Meher',
      title: 'Master Weaver',
      location: 'Bargarh, Odisha',
      craft: 'Sambalpuri Bandha Double Ikat',
      experience: '28 Years',
      familyCraftHistory: 'Third-generation weaver practicing manual warp-weft Bandha calculations.',
      laborDaysPerPiece: '20 to 30 Days per saree',
      directSharePercentage: 70
    },
    'gopal-saini': {
      id: 'gopal-saini',
      name: 'Shri Gopal Saini',
      title: 'Shilp Guru & National Awardee',
      location: 'Kot Jewar, Jaipur, Rajasthan',
      craft: 'Jaipur Blue Pottery',
      experience: '52 Years (4th Generation Master Potter)',
      familyCraftHistory: 'Trained in clay-free quartz glaze formulations for Jaipur Blue Pottery.',
      laborDaysPerPiece: '14 to 21 Days',
      directSharePercentage: 70
    },
    'mustafa-ahmed': {
      id: 'mustafa-ahmed',
      name: 'Mustafa Ahmed',
      title: 'Varanasi Master Brocade Weaver',
      location: 'Madanpura, Varanasi, Uttar Pradesh',
      craft: 'Banarasi Kadwa Silk Brocade',
      experience: '40 Years',
      familyCraftHistory: 'Specializes in handloom Kadwa pit-loom silk brocade.',
      laborDaysPerPiece: '30 to 45 Days',
      directSharePercentage: 70
    },
    'budhilal-dewangan': {
      id: 'budhilal-dewangan',
      name: 'Budhilal Dewangan',
      title: 'Master Metal Artisan',
      location: 'Kondagaon, Bastar, Chhattisgarh',
      craft: 'Bastar Lost-Wax Dokra Casting',
      experience: '36 Years',
      familyCraftHistory: 'Practices ancestral cire perdue brass casting in Bastar.',
      laborDaysPerPiece: '18 Days',
      directSharePercentage: 70
    },
    'tariq-ahmad': {
      id: 'tariq-ahmad',
      name: 'Tariq Ahmad',
      title: 'Master Wood Carver',
      location: 'Zaina Kadal, Srinagar, Jammu & Kashmir',
      craft: 'Kashmiri Walnut Wood Carving',
      experience: '35 Years',
      familyCraftHistory: 'Specializes in undercut relief work in seasoned walnut heartwood.',
      laborDaysPerPiece: '25 Days',
      directSharePercentage: 70
    },
    'salvi-bharatbhai': {
      id: 'salvi-bharatbhai',
      name: 'Salvi Bharatbhai',
      title: 'Patola Master Custodian',
      location: 'Patan, Gujarat',
      craft: 'Patan Double Ikat Patola',
      experience: '45 Years',
      familyCraftHistory: 'Custodian family preserving double-ikat Patola weaving.',
      laborDaysPerPiece: '120 to 180 Days',
      directSharePercentage: 70
    }
  }
};

// Bounded + TTL per-session isolated context store (prevents unbounded growth)
const SAATHI_MAX_SESSIONS = 500;
const SAATHI_SESSION_TTL_MS = 30 * 60 * 1000;
const sessionStore = new BoundedTtlMap({
  maxEntries: SAATHI_MAX_SESSIONS,
  ttlMs: SAATHI_SESSION_TTL_MS,
  sweepIntervalMs: 5 * 60 * 1000
});

let cachedDefaultCatalogSummary = null;

function defaultProductsLoader() {
  return getGiCatalog();
}

function getAllCatalogSummary(options = {}) {
  const isDefault = !options.productsLoader;
  if (isDefault && cachedDefaultCatalogSummary) {
    return cachedDefaultCatalogSummary;
  }
  const loader = options.productsLoader || defaultProductsLoader;
  const raw = loader();
  const catalogItems = (Array.isArray(raw) ? raw : []).map(item => {
    const norm = normalizeProduct(item);
    return {
      id: norm.id || item.id,
      name: norm.name,
      state: norm.state,
      craft: norm.craft,
      category: norm.category,
      price: norm.price,
      artisan: norm.artisan || null,
      giNumber: norm.giNumber || item.giNumber || null,
      description: norm.description,
      imageUrl: norm.imageUrl,
      isDemo: false,
      sourceType: 'catalog'
    };
  });
  const simulatorItems = Object.values(SIMULATOR_ITEMS);
  const result = { catalogItems, simulatorItems };
  if (isDefault) {
    cachedDefaultCatalogSummary = result;
  }
  return result;
}

async function resolveProductContext(input = {}, options = {}) {
  const { productId, state, craft, simulatorProduct } = input;
  const forceOffline = Boolean(options.forceOffline);
  const loader = options.productsLoader || defaultProductsLoader;

  // Explicit simulator selection
  if (simulatorProduct && SIMULATOR_ITEMS[simulatorProduct]) {
    return {
      found: true,
      product: { ...SIMULATOR_ITEMS[simulatorProduct] },
      isDemo: true,
      isOfflineFallback: false
    };
  }

  // Resolution by explicit productId
  if (productId) {
    const cleanId = String(productId).trim();

    if (SIMULATOR_ITEMS[cleanId]) {
      return {
        found: true,
        product: { ...SIMULATOR_ITEMS[cleanId] },
        isDemo: true,
        isOfflineFallback: false
      };
    }

    // 1. Live MongoDB lookup if connected (guard ObjectId before default findById + use lean)
    if (!forceOffline && mongoose.connection && mongoose.connection.readyState === 1) {
      const canQueryDb = Boolean(options.dbFinder) || mongoose.Types.ObjectId.isValid(cleanId);
      if (canQueryDb) {
        try {
          const dbFinder = options.dbFinder || (id => Product.findById(id).lean().maxTimeMS(2000));
          const dbDoc = await dbFinder(cleanId);
          if (dbDoc) {
            const norm = normalizeProduct(dbDoc.toObject ? dbDoc.toObject() : dbDoc);
            return {
              found: true,
              product: {
                ...norm,
                id: norm.id || String(norm._id || cleanId),
                isDemo: false,
                sourceType: 'database'
              },
              isDemo: false,
              isOfflineFallback: false
            };
          }
        } catch (err) {
          // Fall through to local catalog fallback
        }
      }
    }

    // 2. Local GI catalog fallback (O(1) cached lookup for default catalog, linear for custom loader)
    let match = null;
    if (!options.productsLoader) {
      match = findGiItemById(cleanId);
    } else {
      let catalog;
      try {
        catalog = loader();
      } catch (err) {
        return {
          found: false,
          errorCode: 'RETRIEVAL_UNAVAILABLE',
          message: 'Catalogue retrieval is temporarily unavailable. Please retry shortly.'
        };
      }
      match = (Array.isArray(catalog) ? catalog : []).find(
        item => item.id === cleanId || String(item._id || '') === cleanId || item.giNumber === cleanId
      );
    }
    if (match) {
      const norm = normalizeProduct(match);
      return {
        found: true,
        product: {
          ...norm,
          id: norm.id || match.id,
          giNumber: norm.giNumber || match.giNumber || null,
          isDemo: false,
          sourceType: 'catalog_fallback'
        },
        isDemo: false,
        isOfflineFallback: true
      };
    }

    return {
      found: false,
      errorCode: 'PRODUCT_NOT_FOUND',
      requestedId: cleanId,
      message: `No product record was found for ID "${cleanId}". Please select a valid catalogue or simulator item.`
    };
  }

  // Fallback by state/craft only when no productId was supplied
  if (state || craft) {
    let catalog = [];
    try {
      catalog = loader();
    } catch (err) {
      return {
        found: false,
        errorCode: 'RETRIEVAL_UNAVAILABLE',
        message: 'Catalogue retrieval is temporarily unavailable.'
      };
    }
    const lowerState = (state || '').toLowerCase();
    const lowerCraft = (craft || '').toLowerCase();
    const matched = catalog.find(item => {
      const sMatch = lowerState && String(item.state || '').toLowerCase() === lowerState;
      const cMatch = lowerCraft && (
        String(item.craft || '').toLowerCase().includes(lowerCraft) ||
        String(item.name || '').toLowerCase().includes(lowerCraft)
      );
      return (lowerState && lowerCraft) ? (sMatch && cMatch) : (sMatch || cMatch);
    });
    if (matched) {
      const norm = normalizeProduct(matched);
      return {
        found: true,
        product: { ...norm, id: norm.id || matched.id, giNumber: norm.giNumber || matched.giNumber || null, isDemo: false, sourceType: 'catalog_fallback' },
        isDemo: false,
        isOfflineFallback: true
      };
    }
  }

  return {
    found: false,
    errorCode: 'NO_PRODUCT_SELECTED',
    message: 'Please select a product or simulator item so Saathi can answer from its verified record.'
  };
}

function retrieveKnowledgeRecord(product) {
  if (!product) return { giRecord: null, artisanRecord: null };
  const haystack = `${product.name || ''} ${product.craft || ''} ${product.state || ''} ${product.giNumber || ''}`.toLowerCase();

  let giRecord = null;
  if (haystack.includes('blue pottery') || haystack.includes('gi-34')) giRecord = KNOWLEDGE_BASE.giRegistries['jaipur-blue-pottery'];
  else if (haystack.includes('sambalpuri') || haystack.includes('bandha') || haystack.includes('gi-22')) giRecord = KNOWLEDGE_BASE.giRegistries['sambalpuri-ikat'];
  else if (haystack.includes('banarasi') || haystack.includes('gi-99')) giRecord = KNOWLEDGE_BASE.giRegistries['banarasi-brocade'];
  else if (haystack.includes('dokra') || haystack.includes('gi-83')) giRecord = KNOWLEDGE_BASE.giRegistries['bastar-dokra'];
  else if (haystack.includes('walnut') || haystack.includes('gi-182')) giRecord = KNOWLEDGE_BASE.giRegistries['kashmiri-walnut'];
  else if (haystack.includes('patola') || haystack.includes('gi-232')) giRecord = KNOWLEDGE_BASE.giRegistries['patan-patola'];
  else if (haystack.includes('thanjavur') || haystack.includes('tanjore') || haystack.includes('gi-66')) giRecord = KNOWLEDGE_BASE.giRegistries['thanjavur-temple-art'];

  const artisanLower = String(product.artisan || '').toLowerCase();
  let artisanRecord = null;
  if (artisanLower) {
    artisanRecord = Object.values(KNOWLEDGE_BASE.artisans).find(
      a => artisanLower.includes(a.name.toLowerCase()) || a.name.toLowerCase().includes(artisanLower)
    ) || null;
  }

  return { giRecord, artisanRecord };
}

function calculateIllustrativeArtisanEstimate(price, isDemo = false) {
  const numericPrice = Number(price);
  if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
    return {
      totalPrice: null,
      amount: null,
      percentage: 70,
      isEstimate: true,
      isDemo: Boolean(isDemo),
      basis: 'pre_discount_gross_price',
      paymentStatus: 'UNVERIFIED_ESTIMATE',
      note: 'Product price is unavailable; illustrative artisan share cannot be calculated.'
    };
  }
  const amount = Math.round(numericPrice * 0.70);
  const rawMaterialsBudget = Math.round(numericPrice * 0.15);
  const giCertificationLogistics = Math.round(numericPrice * 0.10);
  const communityGuildFund = Math.round(numericPrice * 0.05);

  return {
    totalPrice: numericPrice,
    amount,
    artisanDirectPayment: amount,
    percentage: 70,
    rawMaterialsBudget,
    giCertificationLogistics,
    communityGuildFund,
    isEstimate: true,
    isDemo: Boolean(isDemo),
    basis: 'pre_discount_gross_price',
    paymentStatus: 'UNVERIFIED_ESTIMATE',
    note: 'Illustrative estimate at 70% of pre-discount gross item price (not a verified bank transfer receipt).'
  };
}

function buildSourceReferences(productContext, knowledge = {}) {
  const sources = [];
  if (productContext && productContext.found && productContext.product) {
    const p = productContext.product;
    if (productContext.isDemo) {
      sources.push({ type: 'simulator_demo', id: p.id, label: `Saathi Simulator Demo Record (${p.id})` });
    } else if (productContext.isOfflineFallback) {
      sources.push({ type: 'catalog_fallback', id: p.id, label: `Local GI Catalog Fallback (${p.id})` });
    } else {
      sources.push({ type: 'database', id: p.id, label: `Live Catalogue Record (${p.id})` });
    }
  }
  if (knowledge.giRecord) {
    sources.push({
      type: 'gi_dossier',
      id: knowledge.giRecord.giTagNumber,
      label: `Curated GI Craft Dossier (${knowledge.giRecord.giTagNumber})`
    });
  }
  if (knowledge.artisanRecord) {
    sources.push({
      type: 'artisan_dossier',
      id: knowledge.artisanRecord.id,
      label: `Curated Artisan Profile (${knowledge.artisanRecord.name})`
    });
  }
  return sources;
}

function updateSessionContext(sessionId, productId) {
  const key = String(sessionId || 'default-session');
  const prev = sessionStore.get(key) || null;
  const previousProductId = prev ? prev.activeProductId : null;
  const previousContextCleared = Boolean(previousProductId && productId && previousProductId !== productId);
  sessionStore.set(key, {
    activeProductId: productId || null,
    updatedAt: Date.now()
  });
  return { previousContextCleared, previousProductId };
}

function generateSaathiAnswer({ message, productContext, knowledge = {} }) {
  const product = productContext.product;
  const isDemo = Boolean(productContext.isDemo);
  const { giRecord, artisanRecord } = knowledge;
  const lower = String(message || '').toLowerCase();
  const estimate = calculateIllustrativeArtisanEstimate(product.price, isDemo);
  const sources = buildSourceReferences(productContext, knowledge);
  const demoPrefix = isDemo ? '[Simulator Demo Item] ' : '';

  const priceStr = Number.isFinite(Number(product.price)) && Number(product.price) > 0
    ? `₹${Number(product.price).toLocaleString('en-IN')}`
    : 'Unavailable in current record';

  const artisanName = product.artisan && String(product.artisan).trim()
    ? product.artisan.trim()
    : null;

  const giTag = (product.giNumber && String(product.giNumber).trim())
    || (giRecord && giRecord.giTagNumber)
    || null;

  let response = '';
  let mode = 'source_grounded_docent';

  if (lower.includes('how much') || lower.includes('receive') || lower.includes('payout') || lower.includes('share') || lower.includes('70%') || lower.includes('contribution') || lower.includes('ledger')) {
    mode = 'artisan_estimate';
    response = `${demoPrefix}**${product.name}** is listed at **${priceStr}**.\n\n`;
    if (estimate.amount !== null) {
      response += `• **Illustrative artisan share (70% estimate):** **₹${estimate.amount.toLocaleString('en-IN')}** (calculated on pre-discount gross item price).\n`;
      response += `• **Notice:** This is an illustrative estimate under Parampara's 70% policy—not a verified transfer receipt for a completed order.`;
    } else {
      response += 'An illustrative artisan share cannot be calculated because a valid price is unavailable for this item.';
    }
  } else if (lower.includes('price') || lower.includes('cost') || lower.includes('worth') || lower.includes('2000') || lower.includes('2,000') || lower.includes('why')) {
    mode = 'pricing_context';
    response = `${demoPrefix}The recorded price for **${product.name}** is **${priceStr}**`;
    if (isDemo) response += ' (this is a Saathi simulator demonstration item, separate from live catalogue listings)';
    response += `.\n\n`;
    if (estimate.amount !== null) {
      response += `At Parampara's 70% pre-discount policy, the **illustrative artisan share estimate** would be **₹${estimate.amount.toLocaleString('en-IN')}** (not a verified payment). `;
    }
    if (giRecord && giRecord.counterfeitComparison) {
      response += `\n\n${giRecord.counterfeitComparison}`;
    } else if (product.description) {
      response += `\n\n**Recorded Description:** ${product.description}`;
    }
  } else if (lower.includes('who') || lower.includes('artisan') || lower.includes('maker') || lower.includes('created') || lower.includes('weaver') || lower.includes('potter')) {
    mode = 'artisan_attribution';
    if (artisanName) {
      response = `${demoPrefix}**${product.name}** is attributed in our records to **${artisanName}**`;
      if (product.district || product.state) response += ` (${[product.district, product.state].filter(Boolean).join(', ')})`;
      response += '.';
      if (artisanRecord && artisanRecord.familyCraftHistory) {
        response += `\n\n**Recorded Lineage:** ${artisanRecord.familyCraftHistory}`;
        if (artisanRecord.laborDaysPerPiece) response += ` (${artisanRecord.laborDaysPerPiece}).`;
      }
    } else {
      response = `${demoPrefix}Artisan attribution is **not recorded** in our current data for **${product.name}**. No artisan name or biography can be verified from available records.`;
    }
  } else if (lower.includes('where') || lower.includes('origin') || lower.includes('state') || lower.includes('district')) {
    mode = 'origin_record';
    const originParts = [product.district, product.state].filter(Boolean);
    if (originParts.length > 0) {
      response = `${demoPrefix}**${product.name}** originates from **${originParts.join(', ')}**`;
      if (giRecord && giRecord.region) response += ` (Craft cluster: ${giRecord.region})`;
      response += '.';
    } else {
      response = `${demoPrefix}Geographical origin details are currently unavailable for **${product.name}**.`;
    }
  } else if (lower.includes('gi') || lower.includes('registration') || lower.includes('cert')) {
    mode = 'gi_record';
    if (giTag) {
      response = `${demoPrefix}**${product.name}** is associated with GI reference **${giTag}**`;
      if (giRecord && giRecord.class) response += ` (${giRecord.class})`;
      response += '.';
    } else {
      response = `${demoPrefix}An official GI registration number is **not recorded** or unverified in our current data for **${product.name}**.`;
    }
  } else if (lower.includes('material') || lower.includes('made of') || lower.includes('verify') || lower.includes('real') || lower.includes('fake') || lower.includes('authentic') || lower.includes('unique')) {
    mode = 'material_authenticity';
    if (giRecord && Array.isArray(giRecord.materials) && giRecord.materials.length > 0) {
      response = `${demoPrefix}**Recorded Materials & Craft Technique (${giRecord.name}):**\n• **Technique:** ${giRecord.craftType}\n• **Materials:** ${giRecord.materials.join(', ')}`;
      if (Array.isArray(giRecord.authenticityTests) && giRecord.authenticityTests.length > 0) {
        response += `\n\n**Authenticity Indicators:**\n${giRecord.authenticityTests.map((t, idx) => `${idx + 1}. ${t}`).join('\n')}`;
      }
    } else if (product.description) {
      response = `${demoPrefix}**Recorded Craft Details:** ${product.description}\n\nDetailed lab-style material composition records are currently unavailable for this specific item.`;
    } else {
      response = `${demoPrefix}Detailed material and authenticity verification records are currently unavailable for **${product.name}**.`;
    }
  } else if (lower.includes('cultural') || lower.includes('significance') || lower.includes('history') || lower.includes('lore') || lower.includes('motif')) {
    mode = 'cultural_context';
    if (giRecord) {
      response = `${demoPrefix}**Cultural Context — ${giRecord.name}:**\n• **Historical Lineage:** ${giRecord.historicalEra}\n• **Motifs:** ${giRecord.motifs.join(', ')}`;
      if (artisanName) response += `\n• **Attributed Artisan:** ${artisanName}`;
    } else if (product.description) {
      response = `${demoPrefix}**Recorded Context for ${product.name}:** ${product.description}\n\nAdditional historical or motif dossiers are unavailable in our current records.`;
    } else {
      response = `${demoPrefix}Detailed historical and cultural motif records are currently unavailable for **${product.name}**.`;
    }
  } else {
    response = `${demoPrefix}Currently inspecting **${product.name}** (${[product.state, product.craft].filter(Boolean).join(' · ') || 'Heritage Craft'}) — Listed Price: **${priceStr}**.`;
    if (artisanName) response += `\n• **Artisan:** ${artisanName}`;
    if (giTag) response += `\n• **GI Reference:** ${giTag}`;
    if (estimate.amount !== null) response += `\n• **Illustrative 70% Artisan Share Estimate:** ₹${estimate.amount.toLocaleString('en-IN')} (estimate, not a verified transfer)`;
    if (productContext.isOfflineFallback) response += `\n\n*Note: Showing local catalog fallback data while live database verification is offline.*`;
  }

  const chips = [
    { label: 'What is the product price?', query: 'What is the product price?' },
    { label: 'Who created this product?', query: 'Who created this product?' },
    { label: 'Illustrative 70% artisan share', query: 'How much could the artisan receive?' },
    { label: 'Materials & authenticity', query: 'What materials are used and how do I verify authenticity?' }
  ];

  return {
    mode,
    craft: product.craft || product.name,
    giTag: giTag || 'Unverified / Not Recorded',
    artisan: artisanName || 'Not Recorded',
    response,
    chips,
    sources,
    artisanEstimate: estimate
  };
}

function getSessionStoreStats() {
  return sessionStore.getStats();
}

function _resetSessionsForTests() {
  sessionStore.clear();
}

module.exports = {
  SIMULATOR_ITEMS,
  KNOWLEDGE_BASE,
  getAllCatalogSummary,
  resolveProductContext,
  retrieveKnowledgeRecord,
  calculateIllustrativeArtisanEstimate,
  buildSourceReferences,
  updateSessionContext,
  generateSaathiAnswer,
  getSessionStoreStats,
  _resetSessionsForTests,
  _sessionStore: sessionStore
};
