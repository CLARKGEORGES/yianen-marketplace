// Données d'illustration pour Storybook uniquement (jamais utilisées par les applications).
import type { BannerSlide, CategoryTile, NavCategory, ProductCardData, SearchSuggestion } from '../src';

/** Visuel produit généré (SVG) : aucune image externe, aucun droit tiers. */
export function placeholder(label: string, hue: number, shape: 'bag' | 'phone' | 'bottle' | 'shirt' | 'pot' | 'shoe' = 'bag'): string {
  const shapes = {
    bag: '<rect x="70" y="95" width="160" height="140" rx="18" fill="white" fill-opacity=".9"/><path d="M110 95v-15a40 40 0 0 1 80 0v15" stroke="white" stroke-width="12" fill="none"/>',
    phone: '<rect x="100" y="55" width="100" height="190" rx="18" fill="white" fill-opacity=".92"/><rect x="112" y="75" width="76" height="140" rx="6" fill="currentColor" opacity=".35"/>',
    bottle: '<rect x="125" y="50" width="50" height="35" rx="6" fill="white"/><rect x="100" y="85" width="100" height="160" rx="30" fill="white" fill-opacity=".9"/>',
    shirt: '<path d="M95 70l35-15h40l35 15 30 40-30 20-10-10v115H105V120l-10 10-30-20z" fill="white" fill-opacity=".92"/>',
    pot: '<ellipse cx="150" cy="105" rx="80" ry="18" fill="white"/><path d="M75 105h150l-15 120a20 20 0 0 1-20 18H110a20 20 0 0 1-20-18z" fill="white" fill-opacity=".9"/>',
    shoe: '<path d="M60 200c0-30 20-60 45-70l40-15 30 35c25 10 60 15 70 35v25H60z" fill="white" fill-opacity=".92"/>',
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300" style="color:hsl(${hue} 55% 35%)"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 60% 62%)"/><stop offset="1" stop-color="hsl(${hue} 55% 42%)"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/>${shapes[shape]}<text x="150" y="285" font-family="sans-serif" font-size="16" fill="white" text-anchor="middle" opacity=".85">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const products: ProductCardData[] = [
  { id: '1', href: '#', title: 'Pagne wax 6 yards — motif hirondelles', imageUrl: placeholder('Pagne wax', 28, 'shirt'), price: '15000.00', compareAtPrice: '20000.00', rating: 4.6, reviewCount: 128, storeName: 'Maison Adjoua', inStock: true },
  { id: '2', href: '#', title: 'Smartphone 128 Go double SIM, écran 6,7"', imageUrl: placeholder('Smartphone', 210, 'phone'), price: '119000.00', rating: 4.2, reviewCount: 54, storeName: 'Tech Plateau', inStock: true, isNew: true },
  { id: '3', href: '#', title: 'Beurre de karité pur — 500 g', imageUrl: placeholder('Karité', 45, 'pot'), price: '3500.00', compareAtPrice: '4500.00', rating: 4.9, reviewCount: 312, storeName: 'Karité de Korhogo', inStock: true },
  { id: '4', href: '#', title: 'Sac à main en cuir tressé', imageUrl: placeholder('Sac', 15, 'bag'), price: '27500.00', rating: 4.4, reviewCount: 19, storeName: 'Atelier Treichville', inStock: false },
  { id: '5', href: '#', title: 'Jus de bissap artisanal — pack de 6', imageUrl: placeholder('Bissap', 340, 'bottle'), price: '6000.00', rating: 4.7, reviewCount: 87, storeName: 'Saveurs d’Abidjan', inStock: true },
  { id: '6', href: '#', title: 'Baskets en toile — fabrication locale', imageUrl: placeholder('Baskets', 160, 'shoe'), price: '18500.00', compareAtPrice: '22000.00', rating: 4.1, reviewCount: 33, storeName: 'Pas d’Ivoire', inStock: true },
  { id: '7', href: '#', title: 'Écouteurs sans fil, autonomie 30 h', imageUrl: placeholder('Écouteurs', 250, 'phone'), price: '14900.00', rating: 3.9, reviewCount: 41, storeName: 'Tech Plateau', inStock: true },
  { id: '8', href: '#', title: 'Savon noir au karité — lot de 3', imageUrl: placeholder('Savon noir', 30, 'pot'), price: '2500.00', rating: 4.5, reviewCount: 206, storeName: 'Karité de Korhogo', inStock: true, isNew: true },
  { id: '9', href: '#', title: 'Chemise en bogolan, coupe ajustée', imageUrl: placeholder('Bogolan', 22, 'shirt'), price: '21000.00', rating: 4.3, reviewCount: 12, storeName: 'Maison Adjoua', inStock: true },
  { id: '10', href: '#', title: 'Huile de palme rouge — 1 L', imageUrl: placeholder('Huile rouge', 8, 'bottle'), price: '2000.00', rating: 4.0, reviewCount: 64, storeName: 'Saveurs d’Abidjan', inStock: true },
];

export const categories: NavCategory[] = [
  { id: 'mode', name: 'Mode & pagnes', href: '#', children: [{ id: 'f', name: 'Femme', href: '#' }, { id: 'h', name: 'Homme', href: '#' }, { id: 'e', name: 'Enfant', href: '#' }] },
  { id: 'tel', name: 'Téléphones & tablettes', href: '#' },
  { id: 'elec', name: 'Électronique', href: '#' },
  { id: 'beaute', name: 'Beauté & karité', href: '#' },
  { id: 'maison', name: 'Maison & cuisine', href: '#' },
  { id: 'epicerie', name: 'Épicerie locale', href: '#' },
  { id: 'bebe', name: 'Bébé', href: '#' },
  { id: 'sport', name: 'Sport', href: '#' },
];

export const tiles: CategoryTile[] = [
  { id: 'mode', name: 'Mode & pagnes', href: '#', imageUrl: placeholder('', 28, 'shirt') },
  { id: 'tel', name: 'Téléphones', href: '#', imageUrl: placeholder('', 210, 'phone') },
  { id: 'beaute', name: 'Beauté & karité', href: '#', imageUrl: placeholder('', 45, 'pot') },
  { id: 'epicerie', name: 'Épicerie locale', href: '#', imageUrl: placeholder('', 340, 'bottle') },
  { id: 'chaussures', name: 'Chaussures', href: '#', imageUrl: placeholder('', 160, 'shoe') },
  { id: 'maroquinerie', name: 'Maroquinerie', href: '#', imageUrl: placeholder('', 15, 'bag') },
  { id: 'audio', name: 'Audio', href: '#', imageUrl: placeholder('', 250, 'phone') },
  { id: 'maison', name: 'Maison', href: '#', imageUrl: placeholder('', 100, 'pot') },
];

export const slides: BannerSlide[] = [
  { id: 'a', eyebrow: 'Vendeurs ivoiriens', title: 'Le meilleur du made in Côte d’Ivoire', subtitle: 'Pagnes, karité, artisanat : achetez directement aux créateurs, livré par YIANEN.', ctaLabel: 'Découvrir', ctaHref: '#', tone: 'primary' },
  { id: 'b', eyebrow: 'Jusqu’à -30 %', title: 'Semaine du smartphone', subtitle: 'Paiement Orange Money, MTN MoMo, Wave ou à la livraison.', ctaLabel: 'Voir les offres', ctaHref: '#', tone: 'accent' },
  { id: 'c', eyebrow: 'Vendre sur YIANEN', title: 'Ouvrez votre boutique en ligne', subtitle: 'Inscription libre, collecte chez vous, reversement 48 h après livraison.', ctaLabel: 'Devenir vendeur', ctaHref: '#', tone: 'dark' },
];

export const suggestionPool: SearchSuggestion[] = [
  { id: '1', label: 'Pagne wax 6 yards', kind: 'product', href: '#' },
  { id: '9', label: 'Pagne bogolan', kind: 'product', href: '#' },
  { id: '3', label: 'Beurre de karité pur', kind: 'product', href: '#' },
  { id: 'm1', label: 'Maison Adjoua', kind: 'store', href: '#' },
  { id: 'c1', label: 'Mode & pagnes', kind: 'category', href: '#' },
];

export const fakeSuggestions = async (q: string) => {
  await new Promise((r) => setTimeout(r, 250));
  const n = q.toLowerCase();
  return suggestionPool.filter((s) => s.label.toLowerCase().includes(n));
};

export const footerColumns = [
  { title: 'Aide', links: [{ label: 'Centre d’aide', href: '#aide' }, { label: 'Suivre ma commande', href: '#suivi' }, { label: 'Retours et remboursements', href: '#retours' }, { label: 'Contact', href: '#contact' }] },
  { title: 'YIANEN', links: [{ label: 'À propos', href: '#apropos' }, { label: 'Devenir vendeur', href: '#vendeur' }, { label: 'Livraison', href: '#livraison' }] },
  { title: 'Légal', links: [{ label: 'Conditions générales', href: '#cgv' }, { label: 'Confidentialité', href: '#confidentialite' }, { label: 'Mentions légales', href: '#mentions' }] },
];
export const contact = { phone: '+225 07 00 00 00 00', email: 'contact@yianen.ci', hours: 'Lundi–samedi, 8 h–19 h' };
