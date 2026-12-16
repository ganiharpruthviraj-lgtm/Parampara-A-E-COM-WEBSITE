const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const masterpieceHtml = fs.readFileSync(path.join(ROOT, 'masterpiece.html'), 'utf8');
const masterpieceCss = fs.readFileSync(path.join(ROOT, 'css/masterpiece.css'), 'utf8');
const jaipurPotteryCss = fs.readFileSync(path.join(ROOT, 'css/product-jaipur-pottery.css'), 'utf8');

describe('Step 07: Product Page Layout & Accessibility Invariants (T09 / T19)', () => {
  test('masterpiece.html fixes the unclosed hero div nesting and uses two-column mp-hero-section', () => {
    expect(masterpieceHtml).not.toContain('flex items-end space-x-6 mb-10');
    expect(masterpieceHtml).toContain('class="mp-hero-section');
    expect(masterpieceHtml).toContain('id="mp-media-stage"');
    expect(masterpieceHtml).toContain('id="purchase-controls"');
  });

  test('masterpiece.html renders product title cleanly without per-word block spans', () => {
    expect(masterpieceHtml).toContain('class="font-serif mp-fluid-title');
    expect(masterpieceHtml).not.toMatch(/nameParts\.map\([\s\S]*?<span class="block/);
  });

  test('masterpiece.html includes quantity selector, wishlist button, stock badge, and conditional gallery', () => {
    expect(masterpieceHtml).toContain('id="qty-decrease"');
    expect(masterpieceHtml).toContain('id="qty-value"');
    expect(masterpieceHtml).toContain('id="qty-increase"');
    expect(masterpieceHtml).toContain('id="desktop-masterpiece-bag-btn"');
    expect(masterpieceHtml).toContain('id="acquire-masterpiece-btn"');
    expect(masterpieceHtml).toContain('id="wishlist-masterpiece-btn"');
    expect(masterpieceHtml).toContain('id="stock-status-badge"');
    expect(masterpieceHtml).toContain('id="product-gallery-thumbs"');
    expect(masterpieceHtml).toContain('uniqueImages.length > 1');
  });

  test('masterpiece.html handles out-of-stock products, image error fallback, and shared shipping policy', () => {
    expect(masterpieceHtml).toContain('product.inStock === false');
    expect(masterpieceHtml).toContain('mainImg.onerror');
    expect(masterpieceHtml).toContain('backend/services/shippingPolicy.js');
    expect(masterpieceHtml).toContain('window.ParamparaShippingPolicy');
  });

  test('css/masterpiece.css and css/product-jaipur-pottery.css target #pm-fab and .pm-launcher on mobile', () => {
    expect(masterpieceCss).toContain('#pm-fab');
    expect(masterpieceCss).toContain('.pm-launcher');
    expect(jaipurPotteryCss).toContain('#pm-fab');
    expect(jaipurPotteryCss).toContain('.pm-launcher');
  });

  test('css/masterpiece.css provides fluid typography, focus-visible indicators, and reduced-motion support', () => {
    expect(masterpieceCss).toContain('clamp(');
    expect(masterpieceCss).toContain(':focus-visible');
    expect(masterpieceCss).toContain('prefers-reduced-motion: reduce');
    expect(masterpieceCss).toContain('object-fit: contain');
  });
});
