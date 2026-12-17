/**
 * ============================================================================
 * FILE: js/nav.js
 * MODULE: Navigation Bar & Mobile Drawer Controller
 * PROJECT: Parampara — Sovereign Indian Heritage & GI Craft Marketplace
 * ============================================================================
 * 
 * PURPOSE:
 * Controls responsive navigation bar behaviors, mobile drawer toggle animations, and sticky header scroll shadows.
 * 
 * KEY RESPONSIBILITIES & CAPABILITIES:
 * - Manages mobile hamburger menu toggle and accessibility aria attributes
 * - Adds dynamic backdrop blur and subtle shadow on page scroll
 * - Synchronizes cart badge counter across tabs using localStorage storage events
 * 
 * HOW TO EXPLAIN THIS FILE IN AN INTERVIEW / VIVA:
 * "This script manages responsive navigation, mobile menu drawer transitions, and the cart counter badge in the navbar."
 * ============================================================================
 */

/**
 * Parampara Unified Navigation, Mobile Menu & Responsive Interactive Button Logic
 */
document.addEventListener('DOMContentLoaded', () => {
    console.log('Parampara Interactive System Initialized');

    // 1. Inject responsive button styles if not already present
    if (!document.querySelector('link[href*="buttons.css"]')) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'css/buttons.css';
        document.head.appendChild(link);
    }

    // 2. Mobile Menu Toggle Logic
    const toggleBtn = document.querySelector('[data-landingsite-mobile-menu-toggle]') || document.getElementById('mobile-menu-toggle');
    const menu = document.querySelector('[data-landingsite-mobile-menu]') || document.getElementById('mobile-menu');

    if (toggleBtn && menu) {
        // Define the SVG paths for bars and X
        const barsPath = 'M4 6h16M4 12h16M4 18h16';
        const xPath = 'M6 18L18 6M6 6l12 12';

        const svg = toggleBtn.querySelector('svg');
        const path = svg ? svg.querySelector('path') : null;

        const setMenuOpen = (open) => {
            if (open) {
                menu.classList.remove('hidden');
                if (path) path.setAttribute('d', xPath);
                toggleBtn.setAttribute('aria-expanded', 'true');
            } else {
                menu.classList.add('hidden');
                if (path) path.setAttribute('d', barsPath);
                toggleBtn.setAttribute('aria-expanded', 'false');
            }
        };

        toggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            setMenuOpen(menu.classList.contains('hidden'));
        });

        // Close menu when clicking outside
        document.addEventListener('click', (e) => {
            if (!menu.contains(e.target) && !toggleBtn.contains(e.target)) {
                if (!menu.classList.contains('hidden')) {
                    setMenuOpen(false);
                }
            }
        });

        // Close menu on Escape
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !menu.classList.contains('hidden')) {
                setMenuOpen(false);
                toggleBtn.focus();
            }
        });

        // Close menu when clicking a link
        const menuLinks = menu.querySelectorAll('a');
        menuLinks.forEach(link => {
            link.addEventListener('click', () => {
                setMenuOpen(false);
            });
        });
    }

    // 3. Delegated Interactive Ripple & Tap Feedback (zero MutationObserver / DOM-scan overhead)
    const interactiveSelectors = 'button:not(.pm-launcher):not([id^="pm-"]), a[role="button"]:not(.pm-launcher):not(.skip-link), .btn, .btn-submit, .region-btn, a[class*="px-"][class*="py-"]:not(.skip-link), .explore-btn, [class*="btn-"]:not(.pm-launcher)';
    document.addEventListener('pointerdown', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest(interactiveSelectors) : null;
        if (!btn || btn.closest('#pm-root') || btn.classList.contains('pm-launcher') || btn.id === 'pm-fab') return;
        btn.classList.add('btn-ripple');

        const rect = btn.getBoundingClientRect();
        const circle = document.createElement('span');
        const diameter = Math.max(rect.width, rect.height);
        const radius = diameter / 2;

        circle.style.width = circle.style.height = `${diameter}px`;
        circle.style.left = `${(e.clientX || (rect.left + rect.width / 2)) - rect.left - radius}px`;
        circle.style.top = `${(e.clientY || (rect.top + rect.height / 2)) - rect.top - radius}px`;
        circle.classList.add('ripple-circle');

        const existingRipple = btn.querySelector('.ripple-circle');
        if (existingRipple) existingRipple.remove();

        btn.appendChild(circle);

        setTimeout(() => {
            if (circle && circle.parentNode) circle.remove();
        }, 600);
    }, { passive: true });

    // 4. Active Link Highlighting
    const currentPath = window.location.pathname.split('/').pop() || 'index.html';
    const navLinks = document.querySelectorAll('nav a');
    navLinks.forEach(link => {
        const href = link.getAttribute('href');
        if (href === currentPath) {
            link.classList.add('text-[var(--primary-color)]', 'font-bold');
        }
    });

    // 5. Smooth Scroll for Anchors
    if (window.location.hash) {
        const target = document.querySelector(window.location.hash);
        if (target) {
            setTimeout(() => {
                target.scrollIntoView({ behavior: 'smooth' });
            }, 800);
        }
    }
});
