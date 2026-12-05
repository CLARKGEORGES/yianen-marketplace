import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import {
  CartLine, FilterPanel, HeroBanner, Price, ProductCard, ProductGrid, QuantityStepper, SearchBar, SiteFooter, SiteHeader,
  countActiveFilters, discountPercent, emptyFilters, type SearchSuggestion,
} from '../src';
import { product } from './fixtures';

describe('Prix', () => {
  it('réduction entière, jamais surévaluée', () => {
    expect(discountPercent('15000', '20000')).toBe(25);
    expect(discountPercent('14999', '20000')).toBe(25);
    expect(discountPercent('20000', '20000')).toBeNull();
    expect(discountPercent('20000', null)).toBeNull();
  });
  it('formulation pour lecteurs d’écran', () => {
    render(<Price amount="15000.00" compareAt="20000.00" />);
    expect(screen.getByText(/Prix promotionnel/)).toBeInTheDocument();
    expect(screen.getByText(/au lieu de/)).toBeInTheDocument();
  });
});

describe('QuantityStepper', () => {
  it('borne la quantité entre min et stock', async () => {
    const onChange = jest.fn();
    const { rerender } = render(<QuantityStepper value={1} max={3} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Diminuer la quantité' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Augmenter la quantité' }));
    expect(onChange).toHaveBeenLastCalledWith(2);
    rerender(<QuantityStepper value={3} max={3} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Augmenter la quantité' })).toBeDisabled();
  });
});

describe('ProductCard', () => {
  it('ajout au panier : un seul appel pendant le traitement', async () => {
    let resolve!: () => void;
    const onAdd = jest.fn(() => new Promise<void>((r) => { resolve = r; }));
    render(<ProductCard product={product()} onAddToCart={onAdd} />);
    const btn = screen.getByRole('button', { name: 'Ajouter « Pagne wax 6 yards » au panier' });
    await userEvent.click(btn);
    await userEvent.click(btn);
    expect(onAdd).toHaveBeenCalledTimes(1);
    await act(async () => resolve());
    await waitFor(() => expect(btn).toBeEnabled());
  });
  it('produit épuisé : bouton désactivé', () => {
    render(<ProductCard product={product({ inStock: false })} onAddToCart={jest.fn()} />);
    expect(screen.getByRole('button', { name: /est épuisé/ })).toBeDisabled();
  });
  it('favori optimiste annulé en cas d’échec', async () => {
    const onFav = jest.fn().mockRejectedValue(new Error('hors ligne'));
    render(<ProductCard product={product()} onAddToCart={jest.fn()} onToggleFavorite={onFav} />);
    const fav = screen.getByRole('button', { name: /aux favoris/ });
    await userEvent.click(fav);
    await waitFor(() => expect(screen.getByRole('button', { name: /aux favoris/ })).toHaveAttribute('aria-pressed', 'false'));
    expect(onFav).toHaveBeenCalledWith('p1', true);
  });
  it('grille : états chargement, vide, erreur', async () => {
    const onRetry = jest.fn();
    const { rerender } = render(<ProductGrid products={[]} status="loading" onAddToCart={jest.fn()} />);
    expect(screen.getByLabelText('Chargement des produits')).toHaveAttribute('aria-busy', 'true');
    rerender(<ProductGrid products={[]} onAddToCart={jest.fn()} />);
    expect(screen.getByText('Aucun produit trouvé')).toBeInTheDocument();
    rerender(<ProductGrid products={[]} status="error" onRetry={onRetry} onAddToCart={jest.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('SearchBar', () => {
  const suggestions: SearchSuggestion[] = [
    { id: '1', label: 'Pagne wax', kind: 'product', href: '/p/1' },
    { id: '2', label: 'Pagne kita', kind: 'product', href: '/p/2' },
    { id: 'b', label: 'Uniwax', kind: 'brand', href: '/m/uniwax' },
  ];

  it('suggestions après anti-rebond, navigation clavier, sélection', async () => {
    const fetchSuggestions = jest.fn().mockResolvedValue(suggestions);
    const onSelect = jest.fn();
    render(<SearchBar fetchSuggestions={fetchSuggestions} onSearch={jest.fn()} onSelect={onSelect} debounceMs={10} />);
    const input = screen.getByRole('combobox', { name: 'Rechercher' });
    await userEvent.type(input, 'pag');
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(3));
    expect(fetchSuggestions).toHaveBeenLastCalledWith('pag', expect.any(AbortSignal));
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(input).toHaveAttribute('aria-activedescendant', expect.stringContaining('-1'));
    await userEvent.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith(suggestions[1]);
  });

  it('Entrée sans sélection lance la recherche ; Échap ferme la liste', async () => {
    const onSearch = jest.fn();
    render(<SearchBar fetchSuggestions={jest.fn().mockResolvedValue(suggestions)} onSearch={onSearch} onSelect={jest.fn()} debounceMs={10} />);
    const input = screen.getByRole('combobox');
    await userEvent.type(input, 'pagne');
    await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'true'));
    await userEvent.keyboard('{Escape}');
    expect(input).toHaveAttribute('aria-expanded', 'false');
    await userEvent.keyboard('{Enter}');
    expect(onSearch).toHaveBeenCalledWith('pagne');
  });

  it('pas de requête sous 2 caractères', async () => {
    const fetchSuggestions = jest.fn().mockResolvedValue([]);
    render(<SearchBar fetchSuggestions={fetchSuggestions} onSearch={jest.fn()} onSelect={jest.fn()} debounceMs={5} />);
    await userEvent.type(screen.getByRole('combobox'), 'p');
    await new Promise((r) => setTimeout(r, 30));
    expect(fetchSuggestions).not.toHaveBeenCalled();
  });
});

describe('Filtres', () => {
  const options = { priceFloor: 0, priceCeiling: 100000, brands: [{ slug: 'uniwax', name: 'Uniwax', count: 4 }] };
  it('appliqués seulement à la validation', async () => {
    const onApply = jest.fn();
    render(<FilterPanel value={emptyFilters(options)} options={options} onApply={onApply} />);
    await userEvent.click(screen.getByLabelText('Disponible uniquement'));
    await userEvent.click(screen.getByLabelText('Uniwax'));
    expect(onApply).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Appliquer' }));
    const applied = onApply.mock.calls[0][0];
    expect(applied).toMatchObject({ inStockOnly: true, brands: ['uniwax'] });
    expect(countActiveFilters(applied, options)).toBe(2);
  });
  it('réinitialisation', async () => {
    const onApply = jest.fn();
    render(<FilterPanel value={{ ...emptyFilters(options), inStockOnly: true }} options={options} onApply={onApply} />);
    await userEvent.click(screen.getByRole('button', { name: 'Réinitialiser' }));
    expect(onApply).toHaveBeenCalledWith(emptyFilters(options));
  });
});

describe('HeroBanner', () => {
  const slides = [
    { id: 'a', title: 'Offre A', ctaLabel: 'Voir A', ctaHref: '/a' },
    { id: 'b', title: 'Offre B', ctaLabel: 'Voir B', ctaHref: '/b' },
  ];
  it('navigation et pause', async () => {
    render(<HeroBanner slides={slides} />);
    expect(screen.getByText('Offre A')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Offre suivante' }));
    expect(screen.getByText('Offre B')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Offre suivante' }));
    expect(screen.getByText('Offre A')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Mettre en pause le défilement' }));
    expect(screen.getByRole('button', { name: 'Reprendre le défilement' })).toBeInTheDocument();
  });
});

describe('CartLine', () => {
  it('total de ligne et retrait', async () => {
    const onRemove = jest.fn();
    render(<ul><CartLine line={{ id: 'l1', title: 'Sac', href: '/p', imageUrl: '/i', unitPrice: '7500.00', quantity: 3, maxQuantity: 3 }} onQuantityChange={jest.fn()} onRemove={onRemove} /></ul>);
    expect(screen.getByText(/^22.500.FCFA$/)).toBeInTheDocument();
    expect(screen.getByText('Stock maximum atteint')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retirer « Sac » du panier' }));
    expect(onRemove).toHaveBeenCalledWith('l1');
  });
});

describe('accessibilité (axe) — composants marchands', () => {
  it('en-tête, carte produit, filtres, pied de page', async () => {
    const options = { priceFloor: 0, priceCeiling: 50000, brands: [] };
    const { container } = render(
      <>
        <SiteHeader
          search={<SearchBar fetchSuggestions={async () => []} onSearch={() => {}} onSelect={() => {}} />}
          categories={[{ id: 'c', name: 'Mode', href: '/c/mode' }]} cartCount={2} user={null} onSignIn={() => {}} onSignOut={() => {}}
          accountLinks={{ orders: '/o', favorites: '/f', profile: '/p', cart: '/cart', home: '/' }} />
        <main>
          <h1>Accueil</h1>
          <ProductCard headingLevel={2} product={product()} onAddToCart={() => {}} onToggleFavorite={() => {}} />
          <FilterPanel value={emptyFilters(options)} options={options} onApply={() => {}} />
        </main>
        <SiteFooter columns={[{ title: 'Aide', links: [{ label: 'FAQ', href: '/faq' }] }]} contact={{ phone: '+225 07 00 00 00 00', email: 'contact@exemple.ci', hours: 'Lun–Sam 8 h–18 h' }} year={2026} />
      </>,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});
