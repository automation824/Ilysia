// Single source of truth for site content. Everything here is taken from the
// original ilysiapierce.com (see ../original-clone), only re-organised.
import waveforms from './waveforms.json';

export const site = {
  name: 'Ilysia Pierce',
  title: 'Ilysia Pierce — Singer, Cantor & Recording Artist',
  description:
    'Musician. Performer. Recording Artist. Cantor. BLESSED — a collection of interfaith spiritual songs about G-d, light, and gratitude — streaming everywhere.',
  email: 'IlysiaPierce@gmail.com',
};

export const nav = [
  { label: 'Music', href: '/album/' },
  { label: 'Blessed Series', href: '/blessed-series/' },
  { label: 'About', href: '/about/' },
  { label: 'Performances', href: '/performances/' },
  { label: 'Gallery', href: '/gallery/' },
  { label: 'News', href: '/news/' },
  { label: 'Contact', href: '/contact/' },
];

export const buyHref = '/buy/';

export const streaming = [
  { name: 'Spotify', icon: 'spotify', url: 'https://open.spotify.com/album/4Wc0SalspmBgrIwGbwJy9A' },
  { name: 'Apple Music', icon: 'applemusic', url: 'https://music.apple.com/us/album/blessed/1607879427' },
  { name: 'Pandora', icon: 'pandora', url: 'https://www.pandora.com/artist/ilysia/blessed/ALXm2ml7p6r4mhq' },
  { name: 'YouTube', icon: 'youtube', url: 'https://www.youtube.com/user/ipierce4' },
  { name: 'Deezer', icon: 'deezer', url: 'https://www.deezer.com/us/album/292197592' },
  { name: 'Amazon Music', icon: null, url: 'https://music.amazon.com/search/Ilysia+Blessed?filter=IsLibrary%7Cfalse&sc=none' },
] as const;

export const socials = [
  { name: 'YouTube', icon: 'youtube', url: 'https://www.youtube.com/user/ipierce4' },
  { name: 'Instagram', icon: 'instagram', url: 'https://www.instagram.com/ilysiapierce/' },
  { name: 'Facebook', icon: 'facebook', url: 'https://www.facebook.com/IlysiaBlessed' },
  { name: 'SoundCloud', icon: 'soundcloud', url: 'https://soundcloud.com/user-522982730/theres-something-about-those-candles' },
] as const;

/** Songs on BLESSED with writing credits, as listed on the album page. */
export const songs = [
  { title: 'Blessed', credit: 'Hillary Lindsey, Brett James, Troy Verges' },
  { title: 'Show Me The Way', credit: 'Dennis DeYoung' },
  { title: 'Od Yishama', credit: 'Sam Glaser' },
  { title: 'Believe In Me', credit: 'Sam Glaser' },
  { title: 'Elohai', credit: 'Sharon Farber & Maya Haddi-Zebley' },
  { title: 'When Dreams Come True', credit: 'Sight and Sound Theatres', track: 'when-dreams-come-true' },
  { title: 'God Is One', credit: 'Sharon Farber' },
  { title: 'There’s Something About Those Candles', credit: 'Sandy Sherman', track: 'something-about-those-candles' },
  { title: 'Shehecheyanu', credit: 'Sam Glaser' },
  { title: 'Alone Yet Not Alone', credit: 'Bruce Broughton & Dennis Spiegel' },
];

/** Tracks with audio hosted on the site (playable in the persistent player). */
export const tracks = [
  {
    id: 'something-about-those-candles',
    title: 'There’s Something About Those Candles',
    src: '/media/something-about-those-candles.mp3',
    duration: 235,
    peaks: waveforms['something-about-those-candles'],
    spotify: 'https://open.spotify.com/album/7sYQrUXMmdDikd8tzG4SlB',
  },
  {
    id: 'when-dreams-come-true',
    title: 'When Dreams Come True',
    src: '/media/when-dreams-come-true.mp3',
    duration: 220,
    peaks: waveforms['when-dreams-come-true'],
    spotify: 'https://open.spotify.com/album/4Wc0SalspmBgrIwGbwJy9A',
  },
];

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
