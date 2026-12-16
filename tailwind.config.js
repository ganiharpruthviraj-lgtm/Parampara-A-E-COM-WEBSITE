/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './*.html',
    './js/**/*.js'
  ],
  safelist: [
    {
      pattern: /^(bg|text|border)-(emerald|amber|red|green|sky|stone|gray|blue|purple|teal|pink|indigo|rose|yellow|cyan|slate|fuchsia|violet|lime|orange)-(50|100|200|300|400|500|600|700|800|900|950)$/
    },
    'hidden',
    'flex',
    'inline-flex',
    'grid',
    'block',
    'opacity-0',
    'opacity-50',
    'opacity-100',
    'cursor-not-allowed',
    'translate-x-0',
    'translate-x-full'
  ],
  theme: {
    extend: {
      fontFamily: {
        cinzel: ['"Cinzel"', 'serif'],
        headline: ['"Noto Serif"', '"Playfair Display"', 'Georgia', 'serif'],
        display: ['"Noto Serif"', '"Playfair Display"', 'Georgia', 'serif'],
        body: ['"Plus Jakarta Sans"', '"Inter"', 'sans-serif'],
        serif: ['"Playfair Display"', '"Noto Serif"', 'Georgia', 'serif'],
        sans: ['"Inter"', '"Plus Jakarta Sans"', 'sans-serif'],
        label: ['"Inter"', '"Plus Jakarta Sans"', 'sans-serif']
      },
      colors: {
        primary: '#785600',
        'primary-container': '#986D00',
        'primary-fixed': '#FFDEA6',
        secondary: '#7A1521',
        'secondary-dark': '#5C0E16',
        'gold-burnished': '#B8860B',
        'gold-muted': '#8F6A1E',
        surface: '#FCF9F8',
        'surface-variant': '#E5E2E1',
        'surface-container': '#F0EDED',
        'surface-container-low': '#F6F3F2',
        'surface-container-high': '#EAE7E7',
        'surface-container-lowest': '#FFFFFF',
        parchment: '#FAF7F2',
        'parchment-light': '#FDFBF7',
        'border-stone': '#E6DFD5',
        outline: '#817563',
        'on-surface': '#1C1B1B',
        'on-surface-variant': '#4F4535',
        'on-primary': '#FFFFFF',
        'on-tertiary': '#FFFFFF',
        'tertiary-fixed': '#FFDAD2',
        'tertiary-fixed-dim': '#FFB4A2',
        'on-tertiary-container': '#FFFBFF',
        'on-tertiary-fixed-variant': '#8A1D00',
        'on-secondary-fixed-variant': '#8F0F07',
        'inverse-primary': '#F7BD48',
        background: '#FCF9F8',
        brand: {
          bg: '#FAF9F6',
          gold: '#9A7B4F',
          goldLight: '#C5A880',
          goldHover: '#8A6A3F',
          red: '#A32A29',
          redDark: '#7A1C1B',
          dark: '#1C1C1C',
          charcoal: '#1E1D1B',
          cream: '#FAF9F6',
          warmGray: '#F3EFEA',
          border: '#E2DBD0',
          accentGold: '#D4AF37',
          gray: '#666666',
          lightGray: '#E5E5E5'
        }
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        float: 'float 3s ease-in-out infinite'
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-6px)' }
        }
      }
    }
  },
  plugins: []
};
