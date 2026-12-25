/**
 * The things in the house you can click for a closer look (homepage tour). The order is shared by the 3D room
 * (scripts/room3d.ts places the camera for each id), the recorded tour (tools/export_tour.mjs) and the cards
 * in components/Scene.astro — re-record the tour after changing it. The text describes the furnishings of this
 * room only; nothing here speaks for Ilysia.
 */
export type RoomObject = { id: string; name: string; text: string; link?: { href: string; label: string }; play?: { track: string; label: string } };

export const roomObjects: RoomObject[] = [
  { id: 'table', name: 'The tea table', text: 'Roses in a glass vase, two cloth-bound books, a cup of tea and a pillar candle on a turned oak table.' },
  { id: 'rose-chair', name: 'The rose wingback', text: 'Velvet with a buttoned back, a piped cushion and a row of brass nailheads, turned to the fire.' },
  { id: 'plum-chair', name: 'The plum wingback', text: 'Its twin in plum velvet, with a linen cushion, between the fire and the piano.' },
  { id: 'sideboard', name: 'The record player', text: 'An oak sideboard with a turntable playing Blessed, a candle under glass and records leaning on the doors.', play: { track: 'something-about-those-candles', label: 'Play “Those Candles”' } },
  { id: 'bookcase', name: 'The bookcase', text: 'Three shelves of cloth-bound books with gilt bands, and a pillar candle on a brass dish.', link: { href: '/news/', label: 'Read her stories' } },
  { id: 'fireplace', name: 'The fireplace', text: 'Dressed stone, a brick firebox with iron andirons and the menorah on the mantel shelf.' },
  { id: 'chandelier', name: 'The chandelier', text: 'Eight candles on scrolled brass arms, hung on a chain, with a crystal drop under each arm.' },
  { id: 'microphone', name: 'The microphone', text: 'A vintage stand microphone beside the piano, its cable trailing over the floor.', link: { href: '/performances/', label: 'See her performances' } },
  { id: 'floor-lamp', name: 'The floor lamp', text: 'Brass, with a linen shade, lighting the reading corner by the window.' },
  { id: 'side-table', name: 'The side table', text: 'A turned table in the window corner, with a porcelain lamp and a book.' },
];
