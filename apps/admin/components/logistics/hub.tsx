'use client';
import { useState } from 'react';
import { Button, Card, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle, EmptyState, Input, Label, toast } from '@yianen/ui';
import { ActionDialog, AsyncButton, errorMessage, Loaded, Section, useAuth, useResource } from '@yianen/web';
import type { PickupRow } from '@/lib/types';

/** Contrôle qualité article par article : conforme ou refusé (motif obligatoire). */
function QcDialog({ pickup, onDone }: { pickup: PickupRow; onDone: () => Promise<void> }) {
  const { api } = useAuth();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<Record<string, { status: 'PASSED' | 'FAILED'; note: string }>>(() => Object.fromEntries(pickup.items.map((i) => [i.id, { status: 'PASSED', note: '' }])));
  const submit = async () => {
    setPending(true);
    try {
      await api(`/admin/logistics/sub-orders/${pickup.subOrder.id}/qc`, { method: 'POST', body: { items: pickup.items.map((i) => ({ orderItemId: i.id, status: state[i.id]!.status, note: state[i.id]!.note.trim() || undefined })) } });
      toast.success('Contrôle enregistré');
      setOpen(false);
      await onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setPending(false);
    }
  };
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>Contrôler</Button>
      <Dialog open={open} onOpenChange={(o) => (!pending ? setOpen(o) : undefined)}>
        <DialogContent aria-describedby={undefined}>
          <DialogHeader><DialogTitle>Contrôle qualité — {pickup.subOrder.number}</DialogTitle></DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            {pickup.items.map((i) => (
              <fieldset key={i.id} className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-line p-3">
                <legend className="px-1 text-sm font-semibold">{i.quantity} × {i.title}</legend>
                <div className="flex gap-4 text-sm">
                  {(['PASSED', 'FAILED'] as const).map((s) => (
                    <label key={s} className="flex items-center gap-2"><input type="radio" name={`qc-${i.id}`} checked={state[i.id]!.status === s} onChange={() => setState((x) => ({ ...x, [i.id]: { ...x[i.id]!, status: s } }))} />{s === 'PASSED' ? 'Conforme' : 'Refusé'}</label>
                  ))}
                </div>
                {state[i.id]!.status === 'FAILED' ? (
                  <div className="flex flex-col gap-1"><Label htmlFor={`note-${i.id}`}>Motif du refus</Label><Input id={`note-${i.id}`} value={state[i.id]!.note} onChange={(e) => setState((x) => ({ ...x, [i.id]: { ...x[i.id]!, note: e.target.value } }))} /></div>
                ) : null}
              </fieldset>
            ))}
          </DialogBody>
          <DialogFooter><Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>Annuler</Button><Button onClick={submit} loading={pending}>Enregistrer le contrôle</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Queue({ title, description, subStatus, render }: { title: string; description: string; subStatus: string; render: (p: PickupRow, reload: () => Promise<void>) => React.ReactNode }) {
  const res = useResource<PickupRow[]>(`/admin/logistics/pickups?subOrderStatus=${subStatus}`);
  return (
    <Section title={title} description={description}>
      <Loaded resource={res}>
        {(rows) => rows.length === 0 ? <EmptyState title="Rien à traiter" className="py-6" /> : (
          <Card className="divide-y divide-line">
            {rows.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
                <span className="flex-1"><strong>{p.subOrder.number}</strong> · {p.address.store}<span className="block text-xs text-muted">{p.items.map((i) => `${i.quantity} × ${i.title}`).join(', ')}</span></span>
                {render(p, res.reload)}
              </div>
            ))}
          </Card>
        )}
      </Loaded>
    </Section>
  );
}

export function Hub() {
  const { api } = useAuth();
  return (
    <div className="flex flex-col gap-8">
      <Queue title="À réceptionner" description="Colis collectés en route vers le hub." subStatus="PICKED_UP"
        render={(p, reload) => <AsyncButton size="sm" success="Réception enregistrée" onAction={async () => { await api(`/admin/logistics/sub-orders/${p.subOrder.id}/receive`, { method: 'POST' }); await reload(); }}>Réceptionner</AsyncButton>} />
      <Queue title="À contrôler" description="Vérifiez chaque article avant emballage." subStatus="AT_HUB" render={(p, reload) => <QcDialog pickup={p} onDone={reload} />} />
      <Queue title="Contrôle refusé" description="Annule la sous-commande ; les articles sont rendus au vendeur et le client est remboursé de cette partie." subStatus="QC_FAILED"
        render={(p, reload) => (
          <ActionDialog label="Annuler et rendre au vendeur" variant="ghost" destructive title={`Contrôle refusé — ${p.subOrder.number}`} confirmLabel="Valider" success="Sous-commande annulée"
            fields={[{ name: 'reason', label: 'Motif', type: 'textarea', required: true, minLength: 5 }]}
            onSubmit={async (v) => { await api(`/admin/logistics/sub-orders/${p.subOrder.id}/qc-failure/resolve`, { method: 'POST', body: { reason: v.reason } }); await reload(); }} />
        )} />
    </div>
  );
}
