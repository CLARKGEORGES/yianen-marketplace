'use client';
import { useState } from 'react';
import { Alert, Card, Input, Pagination, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsContent, TabsList, TabsTrigger } from '@yianen/ui';
import { dateShort, fcfa, Loaded, qs, useResource } from '@yianen/web';
import { RequirePermission } from '@/components/admin-shell';
import { pages, type JournalEntry, type Paged, type TrialBalance } from '@/lib/types';

function Journal() {
  const [eventType, setEventType] = useState('');
  const [page, setPage] = useState(1);
  const res = useResource<Paged<JournalEntry>>(`/admin/finance/journal${qs({ eventType: eventType.trim(), page, perPage: 25 })}`);
  return (
    <div className="flex flex-col gap-4">
      <Input className="max-w-xs" placeholder="Type d’événement (ex. payout.paid)" aria-label="Type d’événement" value={eventType} onChange={(e) => { setEventType(e.target.value); setPage(1); }} />
      <Loaded resource={res}>
        {(j) => (
          <div className="flex flex-col gap-3">
            {j.data.length === 0 ? <p className="text-sm text-muted">Aucune écriture.</p> : j.data.map((e) => (
              <Card key={e.id} className="overflow-x-auto p-4">
                <p className="mb-2 text-sm"><span className="text-muted">{dateShort(e.date)}</span> · <strong>{e.description}</strong> <span className="text-xs text-muted">({e.eventType})</span></p>
                <Table>
                  <caption className="sr-only">Lignes de l’écriture {e.description}</caption>
                  <TableHeader><tr><TableHead>Compte</TableHead><TableHead className="text-right">Débit</TableHead><TableHead className="text-right">Crédit</TableHead></tr></TableHeader>
                  <TableBody>{e.lines.map((l, i) => <TableRow key={i}><TableCell>{l.account} · {l.label}{l.seller ? <span className="text-xs text-muted"> · vendeur {l.seller}</span> : null}</TableCell><TableCell className="text-right">{l.debit !== '0' ? fcfa(l.debit) : ''}</TableCell><TableCell className="text-right">{l.credit !== '0' ? fcfa(l.credit) : ''}</TableCell></TableRow>)}</TableBody>
                </Table>
              </Card>
            ))}
            <Pagination page={page} totalPages={pages(j)} onPageChange={setPage} />
          </div>
        )}
      </Loaded>
    </div>
  );
}

function Balance() {
  const res = useResource<TrialBalance>('/admin/finance/trial-balance');
  const check = useResource<{ sellers: number; mismatches: { sellerId: string; bucket: string; wallet: string; ledger: string }[] }>('/admin/finance/wallets/verification');
  return (
    <div className="flex flex-col gap-4">
      <Loaded resource={res}>
        {(b) => (
          <>
            <Alert tone={b.totals.balanced ? 'success' : 'danger'} title={b.totals.balanced ? 'Balance équilibrée' : 'Balance déséquilibrée'}>Total débits {fcfa(b.totals.debit)} · total crédits {fcfa(b.totals.credit)}</Alert>
            <Card className="overflow-x-auto">
              <Table>
                <caption className="sr-only">Balance générale</caption>
                <TableHeader><tr><TableHead>Compte</TableHead><TableHead>Type</TableHead><TableHead className="text-right">Débits</TableHead><TableHead className="text-right">Crédits</TableHead><TableHead className="text-right">Solde</TableHead></tr></TableHeader>
                <TableBody>{b.accounts.map((a) => <TableRow key={a.code}><TableCell>{a.code} · {a.name}</TableCell><TableCell>{a.type}</TableCell><TableCell className="text-right">{fcfa(a.debit)}</TableCell><TableCell className="text-right">{fcfa(a.credit)}</TableCell><TableCell className="text-right font-semibold">{fcfa(a.balance)}</TableCell></TableRow>)}</TableBody>
              </Table>
            </Card>
          </>
        )}
      </Loaded>
      <Loaded resource={check}>
        {(c) => c.mismatches.length === 0
          ? <Alert tone="success" title="Portefeuilles conformes">{c.sellers} portefeuille(s) vendeurs identiques au grand livre.</Alert>
          : <Alert tone="danger" title={`${c.mismatches.length} écart(s) portefeuille / grand livre`}>{c.mismatches.map((m) => `vendeur ${m.sellerId} ${m.bucket} : ${m.wallet} ≠ ${m.ledger}`).join(' ; ')}</Alert>}
      </Loaded>
    </div>
  );
}

function Accounting() {
  return (
    <Tabs defaultValue="balance">
      <TabsList><TabsTrigger value="balance">Balance et contrôles</TabsTrigger><TabsTrigger value="journal">Grand livre</TabsTrigger></TabsList>
      <TabsContent value="balance" className="pt-6"><Balance /></TabsContent>
      <TabsContent value="journal" className="pt-6"><Journal /></TabsContent>
    </Tabs>
  );
}

export default function Page() {
  return <RequirePermission perm="finance:read"><Accounting /></RequirePermission>;
}
