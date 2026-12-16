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
    { name: 'Himachal Pradesh', svgId: 'IN-HP', type: 'State', region: 'north', craft: 'Kullu Shawls & Chamba Rumal', badge: 'Himalayan', img: 'https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?auto=format&fit=crop&w=800&q=80' },
    { name: 'Jammu and Kashmir', svgId: 'IN-JK', type: 'Union Territory', region: 'north', craft: 'Pashmina & Walnut Wood', badge: 'Himalayan', img: 'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=800&q=80' },
    { name: 'Ladakh', svgId: 'IN-JK', type: 'Union Territory', region: 'north', craft: 'Pashmina (Lena) & Woodcraft', badge: 'Himalayan', img: 'https://images.unsplash.com/photo-1518895949257-7621c3c786d7?auto=format&fit=crop&w=800&q=80' },
    { name: 'Punjab', svgId: 'IN-PB', type: 'State', region: 'north', craft: 'Phulkari Silk Embroidery', badge: 'Traditional', img: 'https://images.unsplash.com/photo-1582533561751-ef6f6ab93a2e?auto=format&fit=crop&w=800&q=80' },
    { name: 'Haryana', svgId: 'IN-HR', type: 'State', region: 'north', craft: 'Panipat Dhurries & Terracotta', badge: 'Heritage', img: 'https://images.unsplash.com/photo-1566576912321-d58ddd7a6088?auto=format&fit=crop&w=800&q=80' },
    { name: 'Uttarakhand', svgId: 'IN-UT', type: 'State', region: 'north', craft: 'Bhotiya Weaves & Ringal Craft', badge: 'Himalayan', img: 'https://images.unsplash.com/photo-1584100936595-c0654b55a2e2?auto=format&fit=crop&w=800&q=80' },
    { name: 'Uttar Pradesh', svgId: 'IN-UP', type: 'State', region: 'north', craft: 'Banarasi Brocade & Chikankari', badge: 'Iconic', img: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=800&q=80' },

    // West
    { name: 'Rajasthan', svgId: 'IN-RJ', type: 'State', region: 'west', craft: 'Jaipur Blue Pottery & Meenakari', badge: 'Featured', img: 'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=800&q=80' },
    { name: 'Gujarat', svgId: 'IN-GJ', type: 'State', region: 'west', craft: 'Patan Patola & Bandhani Silk', badge: 'Vibrant', img: 'https://images.unsplash.com/photo-1617627143750-d86bc21e42bb?auto=format&fit=crop&w=800&q=80' },
    { name: 'Maharashtra', svgId: 'IN-MH', type: 'State', region: 'west', craft: 'Paithani Silk & Warli Art', badge: 'Popular', img: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=800&q=80' },
    { name: 'Goa', svgId: 'IN-GA', type: 'State', region: 'west', craft: 'Goan Azulejos Tiles & Kunbi Weaves', badge: 'Coastal', img: 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=800&q=80' },

    // South
    { name: 'Karnataka', svgId: 'IN-KA', type: 'State', region: 'south', craft: 'Bidriware & Channapatna Toys', badge: 'Traditional', img: 'https://s7ap1.scene7.com/is/image/incredibleindia/bidriware-bidar-karnataka-craft-hero?qlt=82&ts=1726641338177' },
    { name: 'Kerala', svgId: 'IN-KL', type: 'State', region: 'south', craft: 'Aranmula Mirror & Kasavu Silk', badge: 'Organic', img: 'https://images.unsplash.com/photo-1567591414240-e17926fb966f?auto=format&fit=crop&w=800&q=80' },
    { name: 'Tamil Nadu', svgId: 'IN-TN', type: 'State', region: 'south', craft: 'Kanchipuram Silk & Thanjavur Art', badge: 'Iconic', img: 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=800&q=80' },
    { name: 'Andhra Pradesh', svgId: 'IN-AP', type: 'State', region: 'south', craft: 'Kondapalli Toys & Kalamkari', badge: 'Artisan', img: 'https://images.unsplash.com/photo-1566576912321-d58ddd7a6088?auto=format&fit=crop&w=800&q=80' },
    { name: 'Telangana', svgId: 'IN-TG', type: 'State', region: 'south', craft: 'Pochampally Ikat & Silver Filigree', badge: 'Heritage', img: 'https://images.unsplash.com/photo-1617627143750-d86bc21e42bb?auto=format&fit=crop&w=800&q=80' },

    // Central & East
    { name: 'Madhya Pradesh', svgId: 'IN-MP', type: 'State', region: 'central', craft: 'Chanderi Silk & Gond Folk Art', badge: 'Heritage', img: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=800&q=80' },
    { name: 'Chhattisgarh', svgId: 'IN-CT', type: 'State', region: 'central', craft: 'Bastar Dokra & Wild Kosa Silk', badge: 'Tribal', img: 'https://images.unsplash.com/photo-1567591414240-e17926fb966f?auto=format&fit=crop&w=800&q=80' },
    { name: 'Odisha', svgId: 'IN-OR', type: 'State', region: 'central', craft: 'Pattachitra & Sambalpuri Ikat', badge: 'Handcrafted', img: 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=800&q=80' },
    { name: 'West Bengal', svgId: 'IN-WB', type: 'State', region: 'central', craft: 'Baluchari Silk & Darjeeling Tea', badge: 'Artistic', img: 'https://images.unsplash.com/photo-1576092768241-dec231879fc3?auto=format&fit=crop&w=800&q=80' },
    { name: 'Bihar', svgId: 'IN-BR', type: 'State', region: 'central', craft: 'Madhubani Paintings & Tussar Silk', badge: 'Cultural', img: 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=800&q=80' },
    { name: 'Jharkhand', svgId: 'IN-JH', type: 'State', region: 'central', craft: 'Sohrai-Khovar & Tussar Silks', badge: 'Natural', img: 'https://images.unsplash.com/photo-1582533561751-ef6f6ab93a2e?auto=format&fit=crop&w=800&q=80' },

    // Northeast
    { name: 'Sikkim', svgId: 'IN-SK', type: 'State', region: 'northeast', craft: 'Temi Orthodox Tea & Lepcha Weaves', badge: 'Pristine', img: 'https://images.unsplash.com/photo-1576092768241-dec231879fc3?auto=format&fit=crop&w=800&q=80' },
    { name: 'Arunachal Pradesh', svgId: 'IN-AR', type: 'State', region: 'northeast', craft: 'Apatani Weaves & Wancho Woodcraft', badge: 'Dawn-Lit', img: 'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=800&q=80' },
    { name: 'Assam', svgId: 'IN-AS', type: 'State', region: 'northeast', craft: 'Golden Muga Silk & Cane Crafts', badge: 'Golden', img: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=800&q=80' },
    { name: 'Meghalaya', svgId: 'IN-ML', type: 'State', region: 'northeast', craft: 'Eri Peace Silk & Bamboo Decor', badge: 'Cloud', img: 'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=800&q=80' },
    { name: 'Nagaland', svgId: 'IN-NL', type: 'State', region: 'northeast', craft: 'Naga Beaded Necklaces & Shawls', badge: 'Festival', img: 'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?auto=format&fit=crop&w=800&q=80' },
    { name: 'Manipur', svgId: 'IN-MN', type: 'State', region: 'northeast', craft: 'Kauna Reed Crafts & Moirang Phee', badge: 'Jewel', img: 'https://images.unsplash.com/photo-1582533561751-ef6f6ab93a2e?auto=format&fit=crop&w=800&q=80' },
    { name: 'Mizoram', svgId: 'IN-MZ', type: 'State', region: 'northeast', craft: 'Puan Handloom Weaving', badge: 'Peaceful', img: 'https://images.unsplash.com/photo-1617627143750-d86bc21e42bb?auto=format&fit=crop&w=800&q=80' },
    { name: 'Tripura', svgId: 'IN-TR', type: 'State', region: 'northeast', craft: 'Cane, Bamboo & Pachra Weaves', badge: 'Artisan', img: 'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=800&q=80' }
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
