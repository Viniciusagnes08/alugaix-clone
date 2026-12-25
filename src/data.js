export const stays = [
  { id: 1, name: 'Loft iluminado perto do lago', city: 'Toledo', area: 'Região do Lago', guests: 3, rooms: 1, beds: 2, baths: 1, price: 162, rating: 4.9, reviews: 21, image: '/images/stay-1.jpg', lat: -24.7247, lng: -53.7432 },
  { id: 2, name: 'Apartamento claro e confortável', city: 'Toledo', area: 'Centro', guests: 3, rooms: 1, beds: 2, baths: 1, price: 166, rating: 4.9, reviews: 18, image: '/images/stay-2.jpg', lat: -24.7295, lng: -53.7405 },
  { id: 3, name: 'Espaço moderno para a família', city: 'Toledo', area: 'Jardim Coopagro', guests: 6, rooms: 3, beds: 4, baths: 2, price: 179, rating: 4.8, reviews: 16, image: '/images/stay-3.jpg', lat: -24.722, lng: -53.755 },
  { id: 4, name: 'Refúgio urbano com sala integrada', city: 'Toledo', area: 'Biopark', guests: 5, rooms: 2, beds: 3, baths: 1, price: 100, rating: 4.9, reviews: 12, image: '/images/stay-4.jpg', lat: -24.760, lng: -53.706 },
  { id: 5, name: 'Studio aconchegante no centro', city: 'Toledo', area: 'Centro', guests: 2, rooms: 1, beds: 1, baths: 1, price: 98, rating: 4.9, reviews: 22, image: '/images/stay-5.jpg', lat: -24.730, lng: -53.746 },
  { id: 6, name: 'Apartamento funcional e tranquilo', city: 'Toledo', area: 'Vila Industrial', guests: 4, rooms: 1, beds: 2, baths: 1, price: 118, rating: 4.9, reviews: 14, image: '/images/stay-6.jpg', lat: -24.736, lng: -53.754 },
  { id: 7, name: 'Casa leve para dias de descanso', city: 'Itaipulândia', area: 'Centro', guests: 4, rooms: 2, beds: 3, baths: 1, price: 111, rating: 5.0, reviews: 9, image: '/images/stay-7.jpg', lat: -25.136, lng: -54.300 },
  { id: 8, name: 'Estúdio contemporâneo com charme', city: 'Toledo', area: 'Centro', guests: 2, rooms: 1, beds: 1, baths: 1, price: 85, rating: 5.0, reviews: 11, image: '/images/stay-8.jpg', lat: -24.728, lng: -53.738 }
];

export const money = value => new Intl.NumberFormat(globalThis.__vemoraLocale || 'pt-BR', { style: 'currency', currency: 'BRL', currencyDisplay: 'narrowSymbol' }).format(value);
