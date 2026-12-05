# YIANEN — DESIGN SYSTEM (Phase 4)

Package : `packages/ui` — Tailwind CSS 4, composants style shadcn/ui (Radix UI + class-variance-authority), icônes Lucide, graphiques Recharts.
Catalogue interactif : `pnpm --filter @yianen/ui storybook` (http://localhost:6006).

## Identité

| Élément | Choix | Intention |
|---|---|---|
| Logo | Trois chemins qui convergent en « Y » + point orange | Plusieurs vendeurs, un client, une livraison qui arrive |
| Couleur principale | **Vert Banco** (`primary-50 → 950`) | Confiance, sérieux (actions, liens, navigation) |
| Accent | **Orange Soleil** (`accent-50 → 900`) | Promotions, badges, énergie commerciale |
| Neutres | Chauds (`canvas`, `surface`, `line`, `ink`, `muted`) | Lisibilité, chaleur |
| Typographie | Plus Jakarta Sans (variable, auto-hébergée) | Moderne ; aucun appel à un service externe |
| Rayons / ombres | `radius-sm → xl`, `shadow-card/raised/overlay` | Cohérence des surfaces |

Identité proposée par défaut (aucune charte fournie) : tout se change dans `src/styles.css` et `src/brand/logo.tsx`.
Logo SVG autonome : `src/assets/logo-mark.svg`.

## Principes
1. **Mobile d'abord** : cibles tactiles ≥ 44 px, champs en 16 px (pas de zoom iOS), tiroirs plutôt que barres latérales sur mobile.
2. **Accessibilité WCAG 2.1 AA** : vérifiée automatiquement (axe, contraste compris) sur chaque story, desktop et mobile.
3. **Aucun bouton inactif** : chaque action reçoit un gestionnaire ; les actions asynchrones affichent un chargement et bloquent le double clic.
4. **Quatre états partout** : chargement (squelettes), erreur (avec « Réessayer »), vide (avec action), succès.
5. **Montants** : toujours via `formatXof` (`12 500 FCFA`), jamais de flottants pour calculer.
6. **Données serveur** : tri et pagination pilotés par l'API (`DataTable`) — jamais tout le catalogue dans le navigateur.
7. **Pas de marques tierces** dans les visuels (moyens de paiement affichés en texte).

## Inventaire

| Famille | Composants |
|---|---|
| Fondations | `Logo`, `LogoMark`, jetons CSS, `cn`, `LinkProvider` (navigation Next.js) |
| Primitives | `Button`, `Input`, `Textarea`, `Select`, `Label`, `Checkbox`, `RadioGroup`, `Switch`, `Slider`, `Badge`, `Card`, `Alert`, `Skeleton`, `Spinner`, `Tabs`, `Tooltip`, `Breadcrumb`, `Pagination`, `Table` |
| Fenêtres et menus | `Dialog` (centre / gauche / droite / bas), `DropdownMenu`, `ConfirmDialog`, `Toaster` + `toast` |
| États | `EmptyState`, `ErrorState` |
| Formulaires (`@yianen/ui/forms`) | `useZodForm` (schémas partagés avec l'API), `Form`, `FormField` (libellé, aide, erreur reliés) |
| Commerce | `SiteHeader`, `SearchBar` (suggestions, clavier), `SiteFooter`, `HeroBanner`, `CategoryTiles`, `ProductCard`, `ProductGrid`, `Price`, `Rating`, `QuantityStepper`, `FilterPanel`, `FilterSheet`, `SortSelect`, `CartLine`, `CartSellerGroup`, `CartSummary`, `OrderStatusBadge` |
| Espaces vendeur / admin | `AppShell`, `StatCard`, `DataTable` |
| Graphiques (`@yianen/ui/charts`) | `TrendChart`, `BarsChart` (axes FCFA compacts, tableau équivalent pour lecteurs d'écran) |

## Maquettes des parcours (Storybook › Parcours)
Accueil · Résultats de recherche (filtres, tri, pagination) · Fiche produit · Panier multivendeur · Tableau de bord vendeur · Validation des vendeurs (administration).
Ces maquettes utilisent des données d'illustration propres à Storybook et des visuels SVG générés ; elles servent de référence aux Phases 11 et 12.

## Utilisation dans une application
`app/globals.css` importe `tailwindcss` puis `@yianen/ui/styles.css` ; `app/providers.tsx` installe `LinkProvider` (Next Link), `TooltipProvider` et `Toaster`. Déjà en place dans storefront, seller et admin.
