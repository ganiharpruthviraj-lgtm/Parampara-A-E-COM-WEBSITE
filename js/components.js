/**
 * ============================================================================
 * FILE: js/components.js
 * MODULE: Reusable UI Component Engine
 * PROJECT: Parampara — Sovereign Indian Heritage & GI Craft Marketplace
 * ============================================================================
 * 
 * PURPOSE:
 * Renders dynamic reusable UI components such as sovereign header banners, footer seals, craft cards, and royal modals.
 * 
 * KEY RESPONSIBILITIES & CAPABILITIES:
 * - Generates shared header and footer markup dynamically for lightweight pages
 * - Renders standardized product heirloom cards with verified GI badges
 * - Provides helper utilities for currency formatting (formatINR) and toast dispatch
 * 
 * HOW TO EXPLAIN THIS FILE IN AN INTERVIEW / VIVA:
 * "This utility script provides reusable component rendering functions like headers, footers, and craft cards across pages."
 * ============================================================================
 */

/**
 * Parampara — Shared Component Loader (components.js)
 * =====================================================
 * Dynamically injects the shared navigation header and footer
 * into every page that includes this script.
 *
 * Usage: Add at the very end of <body>, BEFORE nav.js & auth.js:
 *   <script src="js/components.js"></script>
 *
 * Components are pulled from the /components/ directory.
 * Active nav link highlighting happens automatically based on current path.
 */

(function () {
  const NAV_LINKS = [
    { href: 'states.html',   label: 'All Regions' },
    { href: 'artisans.html', label: 'Our Artisans' },
    { href: 'about.html',    label: 'About' },
    { href: 'search.html',   label: 'Shop' },
  ];

  const currentPage = window.location.pathname.split('/').pop() || 'index.html';

  function makeLink(href, label, extraClass = '') {
    const isActive = href === currentPage;
    return `<a href="${href}" class="text-[var(--dark-text-color)] hover:text-[var(--primary-color)] font-medium transition-colors duration-200${isActive ? ' text-[var(--primary-color)]' : ''}${extraClass ? ' ' + extraClass : ''}">${label}</a>`;
  }

  // ─── NAV TEMPLATE ────────────────────────────────────────────────────────────
  const navHTML = /* html */`
<header class="code-section" id="global-header">
  <nav aria-label="Primary navigation" class="bg-[var(--light-background-color)] border-b border-[var(--light-border-color)] sticky top-0 z-50">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div class="flex justify-between items-center h-20">
        <!-- Logo -->
        <a class="flex items-center" href="index.html" aria-label="Parampara Home">
          <img alt="Parampara Logo" class="h-12 w-auto object-contain" src="assets/parampara_logo_nav.webp" width="211" height="48" decoding="async" onerror="this.src='assets/parampara_logo.webp'"/>
        </a>
        <!-- Desktop Navigation -->
        <div class="hidden lg:flex items-center space-x-8" id="nav-desktop-links">
          ${NAV_LINKS.map(l => makeLink(l.href, l.label)).join('\n          ')}
          <a href="search.html" class="bg-[var(--primary-color)] text-[var(--primary-button-text-color)] px-6 py-3 rounded-[var(--button-rounded-radius)] font-semibold hover:bg-[var(--primary-button-hover-bg-color)] transition-all duration-200 shadow-md hover:shadow-lg flex items-center gap-2">
            <i aria-hidden="true" class="fa-solid fa-magnifying-glass text-sm"></i>
            Search
          </a>
          <!-- Shopping Bag Link -->
          <a href="cart.html" class="relative text-[var(--dark-text-color)] hover:text-[var(--primary-color)] p-2.5 rounded-full hover:bg-black/5 transition-colors flex items-center justify-center" title="Shopping Bag" aria-label="Shopping Bag" id="nav-cart-link">
            <i aria-hidden="true" class="fa-solid fa-bag-shopping text-lg"></i>
            <span id="nav-cart-badge" class="hidden absolute -top-0.5 -right-0.5 bg-[#8A6200] text-white text-[10px] font-bold min-w-[18px] h-[18px] rounded-full flex items-center justify-center px-1 shadow">0</span>
          </a>
          <!-- Login / Sign Up Collector Portal Button (Replaced Mitra AI in navbar) -->
          <a href="login.html" id="nav-signin-btn" class="nav-signin-btn flex items-center gap-2 px-4 py-2 rounded-full border border-[var(--primary-color)] text-[var(--primary-color)] hover:bg-[var(--primary-color)] hover:text-white font-semibold text-sm transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer group" title="Sign In or Sign Up — Collector Portal">
            <i aria-hidden="true" class="fa-regular fa-circle-user text-base group-hover:scale-110 transition-transform"></i>
            <span>Sign In / Sign Up</span>
          </a>
        </div>
        <!-- Mobile Menu Toggle -->
        <button type="button" aria-label="Toggle navigation menu" aria-expanded="false" aria-controls="mobile-menu" class="lg:hidden p-2 rounded-md text-[var(--dark-text-color)] hover:bg-[var(--medium-background-color)] transition-colors" data-landingsite-mobile-menu-toggle="" id="mobile-menu-toggle">
          <svg aria-hidden="true" class="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path d="M4 6h16M4 12h16M4 18h16" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"></path>
          </svg>
        </button>
      </div>
      <!-- Mobile Navigation -->
      <div class="hidden lg:hidden pb-6" data-landingsite-mobile-menu="" id="mobile-menu">
        <div class="flex flex-col space-y-4">
          ${NAV_LINKS.map(l => makeLink(l.href, l.label, 'py-2')).join('\n          ')}
          <a href="cart.html" class="flex items-center justify-between text-[var(--dark-text-color)] hover:text-[var(--primary-color)] font-medium py-2 transition-colors">
            <span class="flex items-center gap-2">
              <i aria-hidden="true" class="fa-solid fa-bag-shopping text-sm text-[var(--primary-color)]"></i>
              Shopping Bag
            </span>
            <span id="nav-cart-badge-mobile" class="bg-[#8A6200] text-white text-[10px] font-bold px-2 py-0.5 rounded-full">0</span>
          </a>
          <a href="profile.html" class="flex items-center justify-between text-[var(--dark-text-color)] hover:text-[var(--primary-color)] font-medium py-2 transition-colors" id="mobile-nav-profile-link" style="display:none">
            <span class="flex items-center gap-2">
              <i aria-hidden="true" class="fa-regular fa-circle-user text-base text-[var(--primary-color)]"></i>
              <span>My Profile</span>
            </span>
            <i aria-hidden="true" class="fa-solid fa-arrow-right text-xs text-[var(--primary-color)]"></i>
          </a>
          <a href="login.html" id="mobile-nav-signin-btn" class="flex items-center justify-between text-[var(--dark-text-color)] hover:text-[var(--primary-color)] font-medium py-2 transition-colors w-full text-left cursor-pointer">
            <span class="flex items-center gap-2">
              <i aria-hidden="true" class="fa-regular fa-circle-user text-base text-[var(--primary-color)]"></i>
              <span>Sign In / Sign Up</span>
            </span>
            <i aria-hidden="true" class="fa-solid fa-arrow-right text-xs text-[var(--primary-color)]"></i>
          </a>
          <a href="search.html" class="bg-[var(--primary-color)] text-[var(--primary-button-text-color)] px-6 py-3 rounded-[var(--button-rounded-radius)] font-semibold text-center hover:bg-[var(--primary-button-hover-bg-color)] transition-all flex items-center justify-center gap-2">
            <i aria-hidden="true" class="fa-solid fa-magnifying-glass text-sm"></i>
            Search
          </a>
        </div>
      </div>
    </div>
  </nav>
</header>`;

  // ─── FOOTER TEMPLATE ─────────────────────────────────────────────────────────
  const footerHTML = /* html */`
<footer class="bg-[#1A1A1A] text-white py-12 text-center border-t border-white/10" id="global-footer">
  <div class="max-w-7xl mx-auto px-4">
    <a href="index.html" class="inline-block mb-6" aria-label="Parampara Home">
      <img alt="Parampara" class="h-10 w-auto mx-auto object-contain brightness-0 invert opacity-90 hover:opacity-100 transition-opacity" src="assets/parampara_logo_nav.webp" width="176" height="40" decoding="async" onerror="this.src='assets/parampara_logo.webp'" loading="lazy"/>
    </a>
    <p class="text-gray-300 text-sm mb-4">© 2026 Parampara. Preserving India's Craft Heritage.</p>
    <div class="flex justify-center flex-wrap gap-6 text-sm text-gray-300">
      <a class="hover:text-[#E5B84B] transition-colors" href="about.html">About Us</a>
      <a class="hover:text-[#E5B84B] transition-colors" href="states.html">All Regions</a>
      <a class="hover:text-[#E5B84B] transition-colors" href="artisans.html">Our Artisans</a>
      <a class="hover:text-[#E5B84B] transition-colors" href="search.html">Shop</a>
      <a class="hover:text-[#E5B84B] transition-colors" href="cart.html">Shopping Bag</a>
      <a class="hover:text-[#E5B84B] transition-colors" href="saathi.html">Saathi AI</a>
      <a class="hover:text-[#E5B84B] transition-colors" href="profile.html">Collector Profile</a>
      <a class="hover:text-[#E5B84B] transition-colors" href="support.html">Help &amp; Policies</a>
      <a class="hover:text-[#E5B84B] transition-colors" href="roadmap.html">Project Info &amp; Roadmap</a>
    </div>
    <p class="text-gray-300 text-xs mt-6 flex items-center justify-center gap-3">
      <a href="/api/health" target="_blank" rel="noopener noreferrer" class="hover:text-[#E5B84B] transition-colors" id="footer-status">🟢 Server Status</a>
      <span aria-hidden="true" class="text-gray-400">•</span>
      <a href="roadmap.html" class="hover:text-[#E5B84B] transition-colors">📊 Platform Roadmap &amp; System Health</a>
    </p>
  </div>
</footer>`;

  // ─── INJECTION ────────────────────────────────────────────────────────────────
  function inject() {
    // Inject nav: skip unnecessary outerHTML rebuild when page already ships matching static header
    const existingHeader = document.getElementById('global-header');
    if (existingHeader) {
      if (existingHeader.dataset.staticRendered !== 'true') {
        existingHeader.outerHTML = navHTML;
      }
    } else if (!document.querySelector('header#global-header')) {
      document.body.insertAdjacentHTML('afterbegin', navHTML);
    }

    // Refresh auth state in the navigation
    if (typeof updateGlobalNav === 'function') {
      updateGlobalNav();
    }

    // Inject footer: skip unnecessary outerHTML rebuild when page already ships matching static footer
    const existingFooter = document.getElementById('global-footer') || document.querySelector('footer');
    if (existingFooter) {
      if (existingFooter.dataset.staticRendered !== 'true') {
        existingFooter.outerHTML = footerHTML;
      }
    } else if (!document.querySelector('footer#global-footer')) {
      document.body.insertAdjacentHTML('beforeend', footerHTML);
    }

    // Live server status badge in footer (deferred until after load so it never competes with LCP)
    const fetchFooterHealth = () => {
      fetch('/api/health')
        .then(r => r.json())
        .then(d => {
          const el = document.getElementById('footer-status');
          if (!el) return;
          const icon = d.status === 'ok' ? '🟢' : '🟡';
          const db = d.database?.status === 'connected' ? ' · DB ✓' : '';
          el.textContent = `${icon} Server ${d.status}${db}`;
        })
        .catch(() => {
          const el = document.getElementById('footer-status');
          if (el) el.textContent = '🔴 Server offline';
        });
    };
    if (document.readyState === 'complete') {
      fetchFooterHealth();
    } else {
      window.addEventListener('load', fetchFooterHealth, { once: true });
    }

    // Synchronize Cart Badge
    function updateCartBadge() {
      try {
        const cart = JSON.parse(localStorage.getItem('parampara_cart') || '[]');
        const count = Array.isArray(cart) ? cart.length : (cart ? 1 : 0);
        
        const badgeDesktop = document.getElementById('nav-cart-badge');
        if (badgeDesktop) {
          if (count > 0) {
            badgeDesktop.textContent = count > 9 ? '9+' : count;
            badgeDesktop.classList.remove('hidden');
            badgeDesktop.classList.add('flex');
          } else {
            badgeDesktop.classList.add('hidden');
            badgeDesktop.classList.remove('flex');
          }
        }

        const badgeMobile = document.getElementById('nav-cart-badge-mobile');
        if (badgeMobile) {
          badgeMobile.textContent = count;
        }
      } catch (e) {}
    }

    updateCartBadge();
    window.addEventListener('cart-updated', updateCartBadge);
    window.addEventListener('storage', updateCartBadge);

    // Auto-inject Parampara Mitra Widget assets if not present
    if (!document.querySelector('link[href*="widget.css"]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'css/widget.css';
      document.head.appendChild(link);
    }
    if (!document.querySelector('script[src*="widget.js"]')) {
      const script = document.createElement('script');
      script.src = 'js/widget.js';
      script.defer = true;
      document.body.appendChild(script);
    }

    // Auto-inject PWA Manifest & Mobile App Shell Meta
    if (!document.querySelector('link[rel="manifest"]')) {
      const manifestLink = document.createElement('link');
      manifestLink.rel = 'manifest';
      manifestLink.href = 'manifest.json';
      document.head.appendChild(manifestLink);
    }
    if (!document.querySelector('meta[name="theme-color"]')) {
      const metaTheme = document.createElement('meta');
      metaTheme.name = 'theme-color';
      metaTheme.content = '#B8860B';
      document.head.appendChild(metaTheme);
    }

    // Register Service Worker for PWA Offline Caching
    if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js')
          .then((reg) => {
            // PWA Service Worker active
          })
          .catch((err) => {
            console.debug('[PWA] Service worker registration notice:', err.message);
          });
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', inject);
  } else {
    inject();
  }
})();
