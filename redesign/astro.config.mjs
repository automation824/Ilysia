// @ts-check
import { defineConfig } from 'astro/config';

// the address the site is served from: link previews and canonical links need it absolute. SITE_URL wins (set it when
// the site moves to its own domain); on Vercel the project's production address is used; otherwise the domain.
const env = process.env;
const site = env.SITE_URL || (env.VERCEL_PROJECT_PRODUCTION_URL && `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`) || (env.VERCEL_URL && `https://${env.VERCEL_URL}`) || 'https://ilysiapierce.com';

export default defineConfig({
  site,
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  devToolbar: { enabled: false },
  // old WordPress addresses keep working
  redirects: {
    '/about-ilysia': '/about/',
    '/blessed-the-album': '/album/',
    '/blessed': '/album/',
    '/the-blessed-series': '/blessed-series/',
    '/event': '/performances/',
    '/events': '/performances/',
    '/events/list': '/performances/',
    '/team': '/',
    '/services': '/',
    '/valley-opera-performing-arts-the-wizard-and-i': '/news/valley-opera-performing-arts-the-wizard-and-i/',
    '/valley-opera-performing-arts-ilysia-pierce-and-eden-kontesz-for-good-vopa': '/news/valley-opera-performing-arts-ilysia-pierce-and-eden-kontesz-for-good-vopa/',
    '/valley-opera-performing-arts-i-dreamed-a-dream': '/news/valley-opera-performing-arts-i-dreamed-a-dream/',
    '/gay-mens-chorus-of-los-angeles-when-you-believe': '/news/gay-mens-chorus-of-los-angeles-when-you-believe/',
    '/gay-mens-chorus-of-los-angeles-theres-something-about-those-candles': '/news/gay-mens-chorus-of-los-angeles-theres-something-about-those-candles/',
    '/standwithus-festival-of-lights-hineni-a-night-to-honor-heroes': '/news/standwithus-festival-of-lights-hineni-a-night-to-honor-heroes/',
    '/theres-something-about-those-candles': '/news/theres-something-about-those-candles/',
    '/hanukkah-celebration-kick-off-party': '/news/hanukkah-celebration-kick-off-party/',
    '/new-blessed-album-launching-dec-2021': '/news/new-blessed-album-launching-dec-2021/',
    '/event/theres-something-about-those-candles-ft-ilysia-pierce-gay-mens-chorus-of-los-angeles-dec-2023': '/performances/theres-something-about-those-candles-ft-ilysia-pierce-gay-mens-chorus-of-los-angeles-dec-2023/',
    '/event/standwithus-hineni-a-night-to-honor-heroes': '/performances/standwithus-hineni-a-night-to-honor-heroes/',
    '/event/hanukkah-celebration': '/performances/hanukkah-celebration/',
  },
});
