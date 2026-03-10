/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{js,ts,jsx,tsx}', './components/**/*.{js,ts,jsx,tsx}', './context/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        mono: ['JetBrains Mono', 'SF Mono', 'Monaco', 'Consolas', 'monospace'],
      },
      colors: {
        solana: { purple: '#9945FF', green: '#14F195' },
        card: '#0d0d0d',
        'bloomberg': {
          bg: '#0a0a0a',
          panel: '#0d0d0d',
          border: '#222222',
          green: '#00ff88',
          red: '#ff4444',
          amber: '#ffb000',
        },
      },
    },
  },
  plugins: [],
};
