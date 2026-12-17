/**
 * Shared Region Directory & Classification Inventory for Parampara
 * 30 Regions: 28 States + 2 Union Territories (Jammu and Kashmir, Ladakh)
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ParamparaRegions = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const PARAMPARA_REGIONS = [
    // North
    { name: 'Himachal Pradesh', svgId: 'IN-HP', type: 'State', region: 'north', craft: 'Kullu Shawls & Chamba Rumal', badge: 'Himalayan', img: 'assets/kashmir_pashmina_artisan.webp' },
    { name: 'Jammu and Kashmir', svgId: 'IN-JK', type: 'Union Territory', region: 'north', craft: 'Pashmina & Walnut Wood', badge: 'Himalayan', img: 'assets/artisans/artisan-ml-bamboo.jpg' },
    { name: 'Ladakh', svgId: 'IN-JK', type: 'Union Territory', region: 'north', craft: 'Pashmina (Lena) & Woodcraft', badge: 'Himalayan', img: 'assets/hero/hero-patola.webp' },
    { name: 'Punjab', svgId: 'IN-PB', type: 'State', region: 'north', craft: 'Phulkari Silk Embroidery', badge: 'Traditional', img: 'assets/artisans/artisan-mh-paithani.jpg' },
    { name: 'Haryana', svgId: 'IN-HR', type: 'State', region: 'north', craft: 'Panipat Dhurries & Terracotta', badge: 'Heritage', img: 'assets/artisans/artisan-ka-channapatna.jpg' },
    { name: 'Uttarakhand', svgId: 'IN-UT', type: 'State', region: 'north', craft: 'Bhotiya Weaves & Ringal Craft', badge: 'Himalayan', img: 'assets/artisans/artisan-hp-bhuttico.jpg' },
    { name: 'Uttar Pradesh', svgId: 'IN-UP', type: 'State', region: 'north', craft: 'Banarasi Brocade & Chikankari', badge: 'Iconic', img: 'assets/products/banarasi_saree.webp' },

    // West
    { name: 'Rajasthan', svgId: 'IN-RJ', type: 'State', region: 'west', craft: 'Jaipur Blue Pottery & Meenakari', badge: 'Featured', img: 'assets/products/blue_pottery_vase.webp' },
    { name: 'Gujarat', svgId: 'IN-GJ', type: 'State', region: 'west', craft: 'Patan Patola & Bandhani Silk', badge: 'Vibrant', img: 'assets/kanchipuram_silk_artisan.webp' },
    { name: 'Maharashtra', svgId: 'IN-MH', type: 'State', region: 'west', craft: 'Paithani Silk & Warli Art', badge: 'Popular', img: 'assets/products/banarasi_saree.webp' },
    { name: 'Goa', svgId: 'IN-GA', type: 'State', region: 'west', craft: 'Goan Azulejos Tiles & Kunbi Weaves', badge: 'Coastal', img: 'assets/products/pattachitra_painting.webp' },

    // South
    { name: 'Karnataka', svgId: 'IN-KA', type: 'State', region: 'south', craft: 'Bidriware & Channapatna Toys', badge: 'Traditional', img: 'assets/artisans/artisan-ka-quadri.jpg' },
    { name: 'Kerala', svgId: 'IN-KL', type: 'State', region: 'south', craft: 'Aranmula Mirror & Kasavu Silk', badge: 'Organic', img: 'assets/products/dokra_figurine.webp' },
    { name: 'Tamil Nadu', svgId: 'IN-TN', type: 'State', region: 'south', craft: 'Kanchipuram Silk & Thanjavur Art', badge: 'Iconic', img: 'assets/products/pattachitra_painting.webp' },
    { name: 'Andhra Pradesh', svgId: 'IN-AP', type: 'State', region: 'south', craft: 'Kondapalli Toys & Kalamkari', badge: 'Artisan', img: 'assets/artisans/artisan-ka-channapatna.jpg' },
    { name: 'Telangana', svgId: 'IN-TG', type: 'State', region: 'south', craft: 'Pochampally Ikat & Silver Filigree', badge: 'Heritage', img: 'assets/kanchipuram_silk_artisan.webp' },

    // Central & East
    { name: 'Madhya Pradesh', svgId: 'IN-MP', type: 'State', region: 'central', craft: 'Chanderi Silk & Gond Folk Art', badge: 'Heritage', img: 'assets/products/banarasi_saree.webp' },
    { name: 'Chhattisgarh', svgId: 'IN-CT', type: 'State', region: 'central', craft: 'Bastar Dokra & Wild Kosa Silk', badge: 'Tribal', img: 'assets/products/dokra_figurine.webp' },
    { name: 'Odisha', svgId: 'IN-OR', type: 'State', region: 'central', craft: 'Pattachitra & Sambalpuri Ikat', badge: 'Handcrafted', img: 'assets/products/pattachitra_painting.webp' },
    { name: 'West Bengal', svgId: 'IN-WB', type: 'State', region: 'central', craft: 'Baluchari Silk & Darjeeling Tea', badge: 'Artistic', img: 'assets/artisans/artisan-up-kannauj.jpg' },
    { name: 'Bihar', svgId: 'IN-BR', type: 'State', region: 'central', craft: 'Madhubani Paintings & Tussar Silk', badge: 'Cultural', img: 'assets/products/pattachitra_painting.webp' },
    { name: 'Jharkhand', svgId: 'IN-JH', type: 'State', region: 'central', craft: 'Sohrai-Khovar & Tussar Silks', badge: 'Natural', img: 'assets/artisans/artisan-mh-paithani.jpg' },

    // Northeast
    { name: 'Sikkim', svgId: 'IN-SK', type: 'State', region: 'northeast', craft: 'Temi Orthodox Tea & Lepcha Weaves', badge: 'Pristine', img: 'assets/artisans/artisan-up-kannauj.jpg' },
    { name: 'Arunachal Pradesh', svgId: 'IN-AR', type: 'State', region: 'northeast', craft: 'Apatani Weaves & Wancho Woodcraft', badge: 'Dawn-Lit', img: 'assets/artisans/artisan-ml-bamboo.jpg' },
    { name: 'Assam', svgId: 'IN-AS', type: 'State', region: 'northeast', craft: 'Golden Muga Silk & Cane Crafts', badge: 'Golden', img: 'assets/products/banarasi_saree.webp' },
    { name: 'Meghalaya', svgId: 'IN-ML', type: 'State', region: 'northeast', craft: 'Eri Peace Silk & Bamboo Decor', badge: 'Cloud', img: 'assets/artisans/artisan-ml-bamboo.jpg' },
    { name: 'Nagaland', svgId: 'IN-NL', type: 'State', region: 'northeast', craft: 'Naga Beaded Necklaces & Shawls', badge: 'Festival', img: 'assets/products/meenakari_choker.webp' },
    { name: 'Manipur', svgId: 'IN-MN', type: 'State', region: 'northeast', craft: 'Kauna Reed Crafts & Moirang Phee', badge: 'Jewel', img: 'assets/artisans/artisan-mh-paithani.jpg' },
    { name: 'Mizoram', svgId: 'IN-MZ', type: 'State', region: 'northeast', craft: 'Puan Handloom Weaving', badge: 'Peaceful', img: 'assets/kanchipuram_silk_artisan.webp' },
    { name: 'Tripura', svgId: 'IN-TR', type: 'State', region: 'northeast', craft: 'Cane, Bamboo & Pachra Weaves', badge: 'Artisan', img: 'assets/artisans/artisan-ml-bamboo.jpg' }
  ];

  function getRegionUrl(name) {
    return 'state_categories.html?name=' + encodeURIComponent(name);
  }

  function getRegionInventory(regionsList) {
    const list = Array.isArray(regionsList) ? regionsList : PARAMPARA_REGIONS;
    const stateCount = list.filter(r => r.type === 'State').length;
    const utCount = list.filter(r => r.type === 'Union Territory').length;
    return {
      total: list.length,
      stateCount,
      utCount,
      summaryLabel: `${stateCount} States · ${utCount} Union Territories`,
      regionsLabel: `${list.length} Regions to Explore`
    };
  }

  function findRegionByNameOrSvg(identifier) {
    if (!identifier) return null;
    const norm = String(identifier).trim().toLowerCase();
    return PARAMPARA_REGIONS.find(
      r => r.name.toLowerCase() === norm || (r.svgId && r.svgId.toLowerCase() === norm)
    ) || null;
  }

  return {
    PARAMPARA_REGIONS,
    getRegionUrl,
    getRegionInventory,
    findRegionByNameOrSvg
  };
});
