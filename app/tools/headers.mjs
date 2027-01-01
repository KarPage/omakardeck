// Single source of truth for security headers (dev server + tools/gen-vercel.mjs).
export const CSP = [
  "default-src 'self'",
  "script-src 'self' https://platform.twitter.com",
  "style-src 'self'",
  "img-src 'self' data: https://pbs.twimg.com https://abs.twimg.com",
  "font-src 'self'",
  "connect-src 'self' https://api.kraken.com wss://ws.kraken.com https://*.api.radio-browser.info http://127.0.0.1:5180 http://localhost:5180 https://finnhub.io https://mempool.space https://api.blockchain.info https://api.alternative.me https://api.coingecko.com https://api.open-meteo.com https://geocoding-api.open-meteo.com",
  "media-src 'self' https: blob:",
  "frame-src 'self' https://karpage.app https://www.karpage.app https://platform.twitter.com https://syndication.twitter.com",
  "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'self'",
].join('; ');
export const HEADERS = {
  'content-security-policy': CSP,
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-content-type-options': 'nosniff',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), screen-wake-lock=(self), fullscreen=(self)',
  'cross-origin-opener-policy': 'same-origin-allow-popups',
};
