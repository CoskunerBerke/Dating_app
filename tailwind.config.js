/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        paper: 'var(--paper)',
        surface: 'var(--surface)',
        elevated: 'var(--elevated)',
        ink: 'var(--ink)',
        stone: 'var(--stone)',
        hairline: 'var(--hairline)',
        cherry: {
          DEFAULT: 'var(--cherry)',
          hover: 'var(--cherry-hover)',
          soft: 'var(--cherry-soft)',
        },
        forest: {
          DEFAULT: 'var(--forest)',
          soft: 'var(--forest-soft)',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['Lora', 'Georgia', 'serif'],
        serif: ['Lora', 'Georgia', 'serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      borderRadius: {
        md: '6px',
        lg: '8px',
      },
    },
  },
  plugins: [],
}
