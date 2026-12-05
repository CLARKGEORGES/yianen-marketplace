import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Banknote, BarChart3, Boxes, CheckCircle2, ClipboardList, FileSearch, Home, LayoutDashboard, MoreHorizontal, Package, Percent, Settings,
  ShieldAlert, ShoppingBag, Store, Truck, Users, Wallet, XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDateTimeAbidjan, formatXof } from '@yianen/utils';
import {
  Alert, AppShell, Badge, Button, ConfirmDialog, DataTable, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Label, OrderStatusBadge, StatCard, Tabs, TabsList,
  TabsContent, TabsTrigger, Textarea, toast, type Column, type ShellNavSection, type SortState,
} from '../../src';
import { BarsChart, TrendChart } from '../../src/charts';

const meta: Meta = { title: 'Parcours/Espaces vendeur et administration', parameters: { layout: 'fullscreen' } };
export default meta;

const sellerNav: ShellNavSection[] = [
  { items: [{ label: 'Tableau de bord', href: '/vendeur', icon: LayoutDashboard }, { label: 'Commandes', href: '/vendeur/commandes', icon: ShoppingBag, badge: 4 }, { label: 'Produits', href: '/vendeur/produits', icon: Package }, { label: 'Stocks', href: '/vendeur/stocks', icon: Boxes }] },
  { title: 'Finances', items: [{ label: 'Portefeuille', href: '/vendeur/portefeuille', icon: Wallet }, { label: 'Commissions', href: '/vendeur/commissions', icon: Percent }] },
  { title: 'Boutique', items: [{ label: 'Ma boutique', href: '/vendeur/boutique', icon: Store }, { label: 'Paramètres', href: '/vendeur/parametres', icon: Settings }] },
];

type OrderRow = { id: string; number: string; customer: string; items: number; net: number; status: string; date: Date };
const orders: OrderRow[] = [
  { id: '1', number: 'YN-2611-000123-A', customer: 'Aya K.', items: 2, net: 27000, status: 'PENDING_SELLER', date: new Date('2026-11-25T09:12:00Z') },
  { id: '2', number: 'YN-2611-000119-B', customer: 'Moussa T.', items: 1, net: 18900, status: 'PREPARING', date: new Date('2026-11-25T08:03:00Z') },
  { id: '3', number: 'YN-2611-000101-A', customer: 'Fatou D.', items: 3, net: 40500, status: 'READY_FOR_PICKUP', date: new Date('2026-11-24T16:40:00Z') },
  { id: '4', number: 'YN-2511-000987-C', customer: 'Kouadio B.', items: 1, net: 13500, status: 'OUT_FOR_DELIVERY', date: new Date('2026-11-24T10:22:00Z') },
  { id: '5', number: 'YN-2411-000845-A', customer: 'Awa S.', items: 4, net: 61200, status: 'DELIVERED', date: new Date('2026-11-23T14:05:00Z') },
];

export const TableauDeBordVendeur: StoryObj = {
  name: 'Vendeur — tableau de bord',
  render: () => {
    const [sort, setSort] = useState<SortState>({ key: 'date', direction: 'desc' });
    const [rows, setRows] = useState(orders);
    const sorted = useMemo(() => [...rows].sort((a, b) => {
      const d = sort.key === 'net' ? a.net - b.net : a.date.getTime() - b.date.getTime();
      return sort.direction === 'asc' ? d : -d;
    }), [rows, sort]);
    const columns: Column<OrderRow>[] = [
      { key: 'number', header: 'Sous-commande', cell: (r) => <span className="font-semibold">{r.number}</span> },
      { key: 'customer', header: 'Client', cell: (r) => r.customer },
      { key: 'date', header: 'Date', cell: (r) => formatDateTimeAbidjan(r.date), sortable: true },
      { key: 'net', header: 'Net vendeur', cell: (r) => formatXof(r.net), sortable: true, align: 'right' },
      { key: 'status', header: 'Statut', cell: (r) => <OrderStatusBadge status={r.status} /> },
      { key: 'actions', header: 'Actions', align: 'right', cell: (r) => r.status === 'PENDING_SELLER' ? (
        <Button size="sm" onClick={() => { setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, status: 'ACCEPTED' } : x))); toast.success(`${r.number} acceptée`); }}>Accepter</Button>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" aria-label={`Actions pour ${r.number}`}><MoreHorizontal aria-hidden /></Button></DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={() => toast(`Détail de ${r.number}`)}><ClipboardList aria-hidden />Voir le détail</DropdownMenuItem>
            {r.status === 'PREPARING' ? <DropdownMenuItem onSelect={() => { setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, status: 'READY_FOR_PICKUP' } : x))); toast.success('Collecte demandée'); }}><Truck aria-hidden />Déclarer prête pour collecte</DropdownMenuItem> : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) },
    ];
    return (
      <AppShell product="Espace vendeur" sections={sellerNav} activeHref="/vendeur" title="Tableau de bord" user={{ name: 'Adjoua Koffi', role: 'Maison Adjoua' }} onSignOut={() => toast('Déconnexion')}
        actions={<Button size="sm" className="hidden sm:inline-flex" onClick={() => toast('Nouveau produit')}><Package aria-hidden />Ajouter un produit</Button>}>
        <div className="flex flex-col gap-6">
          <Alert tone="warning" title="12 500 FCFA bloqués">Un retour est en cours sur YN-2411-000845-A. Le reste de vos fonds reste disponible.</Alert>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Chiffre d’affaires (30 j)" value={formatXof(1845000)} deltaPercent={12.4} icon={BarChart3} />
            <StatCard label="Commandes (30 j)" value="86" deltaPercent={-3.2} icon={ShoppingBag} />
            <StatCard label="Solde en attente" value={formatXof(214500)} hint="Libéré 48 h après chaque livraison" icon={Wallet} />
            <StatCard label="Solde disponible" value={formatXof(392000)} hint="Reversement possible" icon={Banknote} />
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <TrendChart title="Ventes nettes" description="30 derniers jours, en FCFA" data={['1 nov.', '5 nov.', '9 nov.', '13 nov.', '17 nov.', '21 nov.', '25 nov.'].map((label, i) => ({ label, value: [42000, 61000, 55000, 88000, 74000, 102000, 95000][i]! }))} />
            <BarsChart title="Commandes par jour" description="7 derniers jours" data={['Mer', 'Jeu', 'Ven', 'Sam', 'Dim', 'Lun', 'Mar'].map((label, i) => ({ label, value: [9, 12, 15, 21, 6, 11, 12][i]! }))} />
          </div>
          <section aria-labelledby="orders" className="flex flex-col gap-3">
            <h2 id="orders" className="text-lg font-bold">Commandes récentes</h2>
            <DataTable caption="Commandes récentes" columns={columns} rows={sorted} rowKey={(r) => r.id} sort={sort} onSortChange={setSort} page={1} totalPages={5} onPageChange={(p) => toast(`Page ${p}`)} />
          </section>
        </div>
      </AppShell>
    );
  },
};

const adminNav: ShellNavSection[] = [
  { items: [{ label: 'Vue d’ensemble', href: '/admin', icon: Home }] },
  { title: 'Marketplace', items: [{ label: 'Vendeurs', href: '/admin/vendeurs', icon: Store, badge: 3 }, { label: 'Produits à valider', href: '/admin/produits', icon: FileSearch, badge: 17 }, { label: 'Clients', href: '/admin/clients', icon: Users }] },
  { title: 'Opérations', items: [{ label: 'Commandes', href: '/admin/commandes', icon: ShoppingBag }, { label: 'Logistique', href: '/admin/logistique', icon: Truck }, { label: 'Litiges', href: '/admin/litiges', icon: ShieldAlert }] },
  { title: 'Finance', items: [{ label: 'Reversements', href: '/admin/reversements', icon: Wallet }, { label: 'Commissions', href: '/admin/commissions', icon: Percent }] },
];

type SellerRow = { id: string; name: string; type: 'Particulier' | 'Entreprise'; city: string; docs: number; submitted: Date; status: 'PENDING' | 'NEEDS_COMPLETION' | 'APPROVED' | 'REJECTED' };
const STATUS: Record<SellerRow['status'], { label: string; tone: 'warning' | 'info' | 'success' | 'danger' }> = {
  PENDING: { label: 'À examiner', tone: 'warning' }, NEEDS_COMPLETION: { label: 'Compléments demandés', tone: 'info' }, APPROVED: { label: 'Approuvé', tone: 'success' }, REJECTED: { label: 'Refusé', tone: 'danger' },
};

export const ValidationVendeurs: StoryObj = {
  name: 'Administration — validation des vendeurs',
  render: () => {
    const [rows, setRows] = useState<SellerRow[]>([
      { id: '1', name: 'Tech Plateau SARL', type: 'Entreprise', city: 'Plateau', docs: 4, submitted: new Date('2026-11-25T08:15:00Z'), status: 'PENDING' },
      { id: '2', name: 'Saveurs d’Abidjan', type: 'Particulier', city: 'Yopougon', docs: 3, submitted: new Date('2026-11-24T17:42:00Z'), status: 'PENDING' },
      { id: '3', name: 'Pas d’Ivoire', type: 'Entreprise', city: 'Marcory', docs: 2, submitted: new Date('2026-11-24T11:02:00Z'), status: 'PENDING' },
      { id: '4', name: 'Atelier Treichville', type: 'Particulier', city: 'Treichville', docs: 3, submitted: new Date('2026-11-22T09:30:00Z'), status: 'NEEDS_COMPLETION' },
    ]);
    const [tab, setTab] = useState<'PENDING' | 'NEEDS_COMPLETION' | 'ALL'>('PENDING');
    const [approve, setApprove] = useState<SellerRow | null>(null);
    const [complete, setComplete] = useState<SellerRow | null>(null);
    const [reason, setReason] = useState('');
    const setStatus = (id: string, status: SellerRow['status']) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, status } : r)));
    const visible = rows.filter((r) => tab === 'ALL' || r.status === tab);
    const columns: Column<SellerRow>[] = [
      { key: 'name', header: 'Vendeur', cell: (r) => <span className="flex flex-col"><span className="font-semibold">{r.name}</span><span className="text-xs text-muted">{r.type} · {r.city}</span></span> },
      { key: 'docs', header: 'Pièces', cell: (r) => <Badge tone={r.docs >= 3 ? 'success' : 'warning'}>{r.docs} / 3 requises</Badge> },
      { key: 'submitted', header: 'Soumis le', cell: (r) => formatDateTimeAbidjan(r.submitted) },
      { key: 'status', header: 'Statut', cell: (r) => <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge> },
      { key: 'actions', header: 'Décision', align: 'right', cell: (r) => r.status === 'PENDING' || r.status === 'NEEDS_COMPLETION' ? (
        <span className="inline-flex gap-1">
          <Button size="sm" onClick={() => setApprove(r)} disabled={r.docs < 3}><CheckCircle2 aria-hidden />Approuver</Button>
          <Button size="sm" variant="secondary" onClick={() => { setReason(''); setComplete(r); }}>Compléments</Button>
          <Button size="sm" variant="ghost" aria-label={`Refuser ${r.name}`} onClick={() => { setStatus(r.id, 'REJECTED'); toast.error(`${r.name} refusé`); }}><XCircle aria-hidden /></Button>
        </span>
      ) : '—' },
    ];
    return (
      <AppShell product="Back-office" sections={adminNav} activeHref="/admin/vendeurs" title="Validation des vendeurs" user={{ name: 'Koné Ibrahim', role: 'Responsable commercial' }} onSignOut={() => toast('Déconnexion')}>
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard label="Dossiers à examiner" value={String(rows.filter((r) => r.status === 'PENDING').length)} icon={FileSearch} />
            <StatCard label="Délai moyen de validation" value="19 h" deltaPercent={-8} positiveIsGood={false} icon={ClipboardList} />
            <StatCard label="Vendeurs actifs" value="248" deltaPercent={4.1} icon={Store} />
          </div>
          <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
            <TabsList>
              <TabsTrigger value="PENDING">À examiner</TabsTrigger><TabsTrigger value="NEEDS_COMPLETION">Compléments demandés</TabsTrigger><TabsTrigger value="ALL">Tous</TabsTrigger>
            </TabsList>
            {(['PENDING', 'NEEDS_COMPLETION', 'ALL'] as const).map((t) => (
              <TabsContent key={t} value={t}>
                <DataTable caption="Dossiers vendeurs" columns={columns} rows={visible} rowKey={(r) => r.id} emptyTitle="Aucun dossier dans cette file" />
              </TabsContent>
            ))}
          </Tabs>
        </div>
        <ConfirmDialog open={approve !== null} onOpenChange={(o) => !o && setApprove(null)} title={`Approuver ${approve?.name ?? ''} ?`}
          description="Le vendeur pourra publier des produits (chacun restant soumis à la modération du catalogue). La décision est historisée."
          confirmLabel="Approuver" onConfirm={async () => { await new Promise((r) => setTimeout(r, 800)); setStatus(approve!.id, 'APPROVED'); toast.success(`${approve!.name} approuvé`); }} />
        <Dialog open={complete !== null} onOpenChange={(o) => !o && setComplete(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Demander des compléments</DialogTitle><DialogDescription>{complete?.name} recevra votre message par e-mail et SMS.</DialogDescription></DialogHeader>
            <DialogBody className="flex flex-col gap-1.5">
              <Label htmlFor="reason">Pièces ou informations manquantes</Label>
              <Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. : RCCM illisible, merci d’envoyer une copie plus nette." />
            </DialogBody>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setComplete(null)}>Annuler</Button>
              <Button disabled={reason.trim().length < 10} onClick={() => { setStatus(complete!.id, 'NEEDS_COMPLETION'); toast.success('Demande envoyée'); setComplete(null); }}>Envoyer la demande</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </AppShell>
    );
  },
};
