'use client';
import { useState } from 'react';
import { Badge, Button, Card, DataTable, Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, Switch, Tabs, TabsContent, TabsList, TabsTrigger, toast } from '@yianen/ui';
import { ActionDialog, CONFIG_STATUS, dateShort, errorMessage, fcfa, Loaded, Section, StatusPill, useAuth, useResource } from '@yianen/web';
import { RequirePermission } from '@/components/admin-shell';
import { RateCardForm } from '@/components/rate-card-form';
import { tableStatus, type Brand, type CategoryNode, type Coupon, type RateCard, type Zone } from '@/lib/types';

function RateCardView({ id, onChanged }: { id: string; onChanged: () => Promise<void> }) {
  const { api, can } = useAuth();
  const res = useResource<RateCard>(`/admin/delivery/rate-cards/${id}`);
  return (
    <Loaded resource={res}>
      {(c) => (
        <div className="flex flex-col gap-3 text-sm">
          <p>{c.kind === 'CUSTOMER_PRICE' ? 'Prix client' : 'Coût interne'} · zone {c.zone} · du {dateShort(c.validFrom)}{c.validTo ? ` au ${dateShort(c.validTo)}` : ''} · <StatusPill map={CONFIG_STATUS} status={c.status} /></p>
          <ul className="list-inside list-disc">{c.weightRanges.map((r, i) => <li key={i}>{r.minKg} → {r.maxKg ?? '∞'} kg : {fcfa(r.basePrice)}{r.pricePerExtraKg && r.pricePerExtraKg !== '0' ? ` + ${fcfa(r.pricePerExtraKg)}/kg au-delà` : ''}</li>)}</ul>
          {c.surcharges.length ? <ul className="list-inside list-disc">{c.surcharges.map((s) => <li key={s.code}>{s.label} ({s.calcType} {s.value})</li>)}</ul> : null}
          {c.status === 'PENDING_APPROVAL' && can('delivery_config:approve') ? (
            <div><Button onClick={async () => { try { await api(`/admin/delivery/rate-cards/${id}/approve`, { method: 'POST' }); toast.success('Grille approuvée'); await res.reload(); await onChanged(); } catch (e) { toast.error(errorMessage(e)); } }}>Approuver la grille</Button></div>
          ) : null}
        </div>
      )}
    </Loaded>
  );
}

function Delivery() {
  const { api, can } = useAuth();
  const res = useResource<Zone[]>('/admin/delivery/zones');
  const [card, setCard] = useState<string | null>(null);
  const patch = (id: string, body: Record<string, unknown>) => async () => { try { await api(`/admin/delivery/locations/${id}`, { method: 'PATCH', body }); await res.reload(); } catch (e) { toast.error(errorMessage(e)); } };
  return (
    <Loaded resource={res}>
      {(zones) => (
        <div className="flex flex-col gap-6">
          {can('delivery_config:write') ? <div><RateCardForm zones={zones} onDone={res.reload} /></div> : null}
          {zones.map((z) => (
            <Section key={z.code} title={`${z.code} — ${z.name}`}>
              <Card className="flex flex-col gap-2 p-4 text-sm">
                <h3 className="font-semibold">Grilles tarifaires</h3>
                {z.rateCards.length === 0 ? <p className="text-danger">Aucune grille : la livraison n’est pas tarifable dans cette zone.</p> : z.rateCards.map((c) => (
                  <p key={c.id} className="flex flex-wrap items-center gap-2">
                    <Button variant="link" onClick={() => setCard(c.id)}>{c.name}</Button>
                    <Badge tone="neutral">{c.kind === 'CUSTOMER_PRICE' ? 'Prix client' : 'Coût interne'}</Badge>
                    <StatusPill map={CONFIG_STATUS} status={c.status} /><span className="text-muted">{dateShort(c.validFrom)} → {c.validTo ? dateShort(c.validTo) : '…'}</span>
                  </p>
                ))}
              </Card>
              <DataTable caption={`Communes de la zone ${z.code}`} rows={z.locations} rowKey={(l) => l.id}
                columns={[
                  { key: 'n', header: 'Commune / ville', cell: (l) => l.name },
                  { key: 's', header: 'Desservie', cell: (l) => <Switch aria-label={`${l.name} desservie`} checked={l.isServiceable} disabled={!can('delivery_config:write')} onCheckedChange={patch(l.id, { isServiceable: !l.isServiceable })} /> },
                  { key: 'c', header: 'Paiement à la livraison', cell: (l) => <Switch aria-label={`Paiement à la livraison à ${l.name}`} checked={l.codAllowed} disabled={!can('delivery_config:write')} onCheckedChange={patch(l.id, { codAllowed: !l.codAllowed })} /> },
                  { key: 'z', header: 'Zone', cell: (l) => (can('delivery_config:write') ? (
                    <ActionDialog label="Changer de zone" title={`Zone de ${l.name}`} confirmLabel="Enregistrer" success="Commune rattachée"
                      fields={[{ name: 'zoneCode', label: 'Zone', type: 'select', required: true, defaultValue: z.code, options: zones.map((x) => ({ value: x.code, label: `${x.code} — ${x.name}` })) }]}
                      onSubmit={async (v) => { await api(`/admin/delivery/locations/${l.id}`, { method: 'PATCH', body: v }); await res.reload(); }} />
                  ) : z.code) },
                ]} />
            </Section>
          ))}
          <Dialog open={!!card} onOpenChange={(o) => (!o ? setCard(null) : undefined)}>
            <DialogContent aria-describedby={undefined}><DialogHeader><DialogTitle>Grille tarifaire</DialogTitle></DialogHeader><DialogBody>{card ? <RateCardView id={card} onChanged={res.reload} /> : null}</DialogBody></DialogContent>
          </Dialog>
        </div>
      )}
    </Loaded>
  );
}

function Coupons() {
  const { api, can } = useAuth();
  const res = useResource<Coupon[]>('/admin/coupons');
  const local = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 16);
  return (
    <Section title="Coupons de réduction" description="Remise financée par YIANEN, appliquée au sous-total articles."
      actions={can('promotions:write') ? (
        <ActionDialog label="Créer un coupon" variant="primary" title="Nouveau coupon" confirmLabel="Créer" success="Coupon créé"
          fields={[
            { name: 'code', label: 'Code', required: true, placeholder: 'TABASKI2026' },
            { name: 'type', label: 'Type', type: 'select', required: true, options: [{ value: 'PERCENT', label: 'Pourcentage' }, { value: 'FIXED', label: 'Montant fixe (FCFA)' }] },
            { name: 'value', label: 'Valeur', required: true, inputMode: 'decimal' },
            { name: 'minOrderAmount', label: 'Commande minimum (FCFA, facultatif)', inputMode: 'numeric' },
            { name: 'maxDiscount', label: 'Remise maximum (FCFA, facultatif)', inputMode: 'numeric' },
            { name: 'usageLimit', label: 'Utilisations au total (facultatif)', type: 'number' },
            { name: 'perUserLimit', label: 'Utilisations par client', type: 'number', defaultValue: '1' },
            { name: 'startsAt', label: 'Début', type: 'datetime-local', required: true, defaultValue: local(0) },
            { name: 'endsAt', label: 'Fin', type: 'datetime-local', required: true, defaultValue: local(7) },
          ]}
          onSubmit={async (v) => {
            await api('/admin/coupons', { method: 'POST', body: { ...v, usageLimit: v.usageLimit ? Number(v.usageLimit) : undefined, perUserLimit: v.perUserLimit ? Number(v.perUserLimit) : undefined, startsAt: `${v.startsAt}:00Z`, endsAt: `${v.endsAt}:00Z` } });
            await res.reload();
          }} />
      ) : null}>
      <DataTable caption="Coupons" status={tableStatus(res)} onRetry={() => void res.reload()} rows={res.data ?? []} rowKey={(c) => c.code} emptyTitle="Aucun coupon"
        columns={[
          { key: 'c', header: 'Code', cell: (c) => <strong>{c.code}</strong> },
          { key: 'v', header: 'Remise', cell: (c) => (c.type === 'PERCENT' ? `${c.value} %` : fcfa(c.value)) },
          { key: 'u', header: 'Utilisations', align: 'right', cell: (c) => `${c.usedCount}${c.usageLimit ? ` / ${c.usageLimit}` : ''}` },
          { key: 'p', header: 'Période', cell: (c) => `${dateShort(c.startsAt)} → ${dateShort(c.endsAt)}` },
          { key: 's', header: 'Statut', cell: (c) => c.status },
        ]} />
    </Section>
  );
}

function CategoryList({ nodes, depth, onEdit }: { nodes: CategoryNode[]; depth: number; onEdit: (c: CategoryNode) => React.ReactNode }) {
  return (
    <ul className={depth ? 'ml-5 border-l border-line pl-3' : ''}>
      {nodes.map((c) => <li key={c.id} className="py-1"><span className="flex items-center gap-2 text-sm">{c.name}<span className="text-xs text-muted">/{c.slug}</span>{onEdit(c)}</span>{c.children.length ? <CategoryList nodes={c.children} depth={depth + 1} onEdit={onEdit} /> : null}</li>)}
    </ul>
  );
}

function Catalog() {
  const { api } = useAuth();
  const cats = useResource<CategoryNode[]>('/public/categories');
  const brands = useResource<Brand[]>('/public/brands');
  const flat = (n: CategoryNode[], d = 0): { value: string; label: string }[] => n.flatMap((c) => [{ value: c.id, label: `${'— '.repeat(d)}${c.name}` }, ...flat(c.children, d + 1)]);
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <Section title="Catégories" actions={
        <ActionDialog label="Nouvelle catégorie" variant="primary" title="Nouvelle catégorie" confirmLabel="Créer" success="Catégorie créée"
          fields={[{ name: 'name', label: 'Nom', required: true, minLength: 2 }, { name: 'parentId', label: 'Parente', type: 'select', options: [{ value: '', label: 'Aucune (racine)' }, ...flat(cats.data ?? [])] }]}
          onSubmit={async (v) => { await api('/admin/categories', { method: 'POST', body: { name: v.name, parentId: v.parentId ?? null } }); await cats.reload(); }} />
      }>
        <Card className="p-4">
          <Loaded resource={cats}>
            {(nodes) => <CategoryList nodes={nodes} depth={0} onEdit={(c) => (
              <ActionDialog label="Modifier" variant="ghost" title={`Catégorie ${c.name}`} confirmLabel="Enregistrer" success="Catégorie modifiée"
                fields={[{ name: 'name', label: 'Nom', required: true, defaultValue: c.name }, { name: 'parentId', label: 'Parente', type: 'select', options: [{ value: '', label: 'Aucune (racine)' }, ...flat(nodes).filter((o) => o.value !== c.id)] }]}
                onSubmit={async (v) => { await api(`/admin/categories/${c.id}`, { method: 'PATCH', body: { name: v.name, parentId: v.parentId ?? null } }); await cats.reload(); }} />
            )} />}
          </Loaded>
        </Card>
      </Section>
      <Section title="Marques" actions={
        <ActionDialog label="Nouvelle marque" variant="primary" title="Nouvelle marque" confirmLabel="Créer" success="Marque créée"
          fields={[{ name: 'name', label: 'Nom', required: true, minLength: 2 }]} onSubmit={async (v) => { await api('/admin/brands', { method: 'POST', body: v }); await brands.reload(); }} />
      }>
        <DataTable caption="Marques" status={tableStatus(brands)} onRetry={() => void brands.reload()} rows={brands.data ?? []} rowKey={(b) => b.id} emptyTitle="Aucune marque"
          columns={[{ key: 'n', header: 'Marque', cell: (b) => b.name }, { key: 's', header: 'Adresse', cell: (b) => `/marque/${b.slug}` }]} />
      </Section>
    </div>
  );
}

function Settings() {
  const { can } = useAuth();
  return (
    <Tabs defaultValue="livraison">
      <TabsList>
        <TabsTrigger value="livraison">Livraison</TabsTrigger>
        {can('promotions:write') ? <TabsTrigger value="coupons">Coupons</TabsTrigger> : null}
        {can('categories:write') ? <TabsTrigger value="catalogue">Catalogue</TabsTrigger> : null}
      </TabsList>
      <TabsContent value="livraison" className="pt-6"><Delivery /></TabsContent>
      {can('promotions:write') ? <TabsContent value="coupons" className="pt-6"><Coupons /></TabsContent> : null}
      {can('categories:write') ? <TabsContent value="catalogue" className="pt-6"><Catalog /></TabsContent> : null}
    </Tabs>
  );
}

export default function Page() {
  return <RequirePermission perm="delivery_config:read"><Settings /></RequirePermission>;
}
