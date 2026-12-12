// Extends app.json. EXPO_PUBLIC_BASE_URL serves the web build from a sub path (GitHub Pages).
module.exports = ({ config }) => ({
  ...config,
  experiments: {
    ...config.experiments,
    ...(process.env.EXPO_PUBLIC_BASE_URL ? { baseUrl: process.env.EXPO_PUBLIC_BASE_URL } : {}),
  },
});
