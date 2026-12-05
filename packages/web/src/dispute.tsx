'use client';
import { useState, type FormEvent } from 'react';
import { Button, Card, cn, Textarea, toast } from '@yianen/ui';
import { errorMessage } from './client-api';
import { dateShort, fcfa } from './format';
import { DISPUTE_STATUS } from './labels';
import { StatusPill } from './display';

export interface DisputeData {
  id: string; status: string; reasonLabel: string; amountInDispute: string; order: string; subOrder: string | null; store: string | null;
  items: { title: string; quantity: number; lineTotal: string }[]; resolution: string | null; createdAt: string; closedAt: string | null; fundsHeld?: boolean;
  messages: { from: 'CUSTOMER' | 'SELLER' | 'AGENT'; author: string | null; body: string; at: string }[];
}
const OPEN = ['OPEN', 'AWAITING_SELLER', 'AWAITING_CUSTOMER', 'UNDER_REVIEW'];
const WHO = { CUSTOMER: 'Client', SELLER: 'Vendeur', AGENT: 'Support YIANEN' } as const;

/** Litige : résumé, fil des échanges (client, vendeur, support) et réponse tant que le litige est ouvert. */
export function DisputeThread({ dispute: d, me, onSend }: { dispute: DisputeData; me: 'CUSTOMER' | 'SELLER' | 'AGENT'; onSend: (body: string) => Promise<void> }) {
  const [body, setBody] = useState('');
  const [pending, setPending] = useState(false);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setPending(true);
    try {
      await onSend(body.trim());
      setBody('');
      toast.success('Message envoyé');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPending(false);
    }
  };
  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-2 p-5 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="flex-1 text-base font-bold">{d.reasonLabel} — {d.subOrder ?? d.order}</h2>
          <StatusPill map={DISPUTE_STATUS} status={d.status} />
        </div>
        <p className="text-muted">Ouvert le {dateShort(d.createdAt)}{d.store ? ` · boutique ${d.store}` : ''} · montant concerné {fcfa(d.amountInDispute)}{d.fundsHeld !== undefined ? ` · fonds du vendeur ${d.fundsHeld ? 'bloqués' : 'non bloqués'}` : ''}</p>
        <ul className="list-inside list-disc text-ink-soft">{d.items.map((i) => <li key={i.title}>{i.quantity} × {i.title} ({fcfa(i.lineTotal)})</li>)}</ul>
        {d.resolution ? <p className="rounded-[var(--radius-md)] bg-subtle p-3"><strong>Décision :</strong> {d.resolution}</p> : null}
      </Card>
      <ol className="flex flex-col gap-3" aria-label="Échanges">
        {d.messages.map((m, i) => (
          <li key={i} className={cn('max-w-[85%] rounded-[var(--radius-lg)] p-4 text-sm', m.from === me ? 'self-end bg-primary-50' : m.from === 'AGENT' ? 'bg-info-soft' : 'bg-surface border border-line')}>
            <p className="mb-1 text-xs font-semibold text-muted">{WHO[m.from]}{m.author && m.from !== 'AGENT' ? ` · ${m.author}` : ''} · {dateShort(m.at)}</p>
            <p className="whitespace-pre-line">{m.body}</p>
          </li>
        ))}
      </ol>
      {OPEN.includes(d.status) ? (
        <form onSubmit={send} className="flex flex-col gap-2">
          <label htmlFor="dispute-reply" className="text-sm font-semibold">Votre réponse</label>
          <Textarea id="dispute-reply" rows={3} value={body} onChange={(e) => setBody(e.target.value)} minLength={2} maxLength={2000} required />
          <div><Button type="submit" loading={pending} disabled={body.trim().length < 2}>Envoyer</Button></div>
        </form>
      ) : <p className="text-sm text-muted">Litige clos{d.closedAt ? ` le ${dateShort(d.closedAt)}` : ''}.</p>}
    </div>
  );
}
