/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // Oasis-Doc palette from the refreshed green and soft-white color system.
        oasis: {
          blue: '#07864A',
          'blue-dark': '#166534',
          'blue-light': '#E8F5EC',
          green: '#287653',
          'green-dark': '#166534',
          'green-light': '#E8F5EC',
          bg: '#F7F9F7',
          cream: '#F7F9F7',
          charcoal: '#202521',
          sage: '#E8F5EC',
          neutral: '#89918B'
        }
      }
    }
  },
  plugins: []
}
