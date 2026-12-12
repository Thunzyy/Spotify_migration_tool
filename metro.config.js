const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const { handleSettings } = require('./scripts/settings-env.cjs');
const { handleSpotify } = require('./scripts/spotify-proxy.cjs');

const config = getDefaultConfig(__dirname);

// /api/settings: the Client ID saved in .env, shared by every browser. /api/spotify: Web API relay.
// Both are also served by scripts/launch.mjs.
const previous = config.server?.enhanceMiddleware;
config.server = {
  ...config.server,
  enhanceMiddleware: (middleware, server) => {
    const inner = previous ? previous(middleware, server) : middleware;
    return (req, res, next) => (handleSettings(req, res) || handleSpotify(req, res) ? undefined : inner(req, res, next));
  },
};

module.exports = withNativeWind(config, { input: './global.css', inlineRem: 16 });
