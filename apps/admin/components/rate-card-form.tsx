'use client';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Alert, Button, Card, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle, Input, Label, toast } from '@yianen/ui';
import { errorMessage, Field, fieldErrors, SelectField, useAuth } from '@yianen/web';
import type { Zone } from '@/lib/types';

interface Range { minKg: string; maxKg: string; basePrice: string; pricePerExtraKg: string }
interface Surcharge { code: string; label: string; lineType: string; calcType: string; value: string; perSeller: boolean; fragile: boolean; oversize: boolean }
const LINE_TYPES = [{ value: 'PICKUP', label: 'Collecte' }, { value: 'PREPARATION', label: 'Préparation' }, { value: 'TRANSPORT', label: 'Transport' }, { value: 'SURCHARGE', label: 'Supplément' }];
const CALC_TYPES = [{ value: 'FIXED', label: 'Montant fixe' }, { value: 'PERCENT', label: '% du transport' }, { value: 'PER_KG', label: 'Par kg' }, { value: 'PER_PARCEL', label: 'Par colis' }];

/** Proposition de grille tarifaire (tranches de poids continues dès 0 kg, suppléments) — approuvée ensuite par une autre personne. */
export function RateCardForm({ zones, onDone }: { zones: Zone[]; onDone: () => Promise<void> }) {
  const { api } = useAuth();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [zoneCode, setZoneCode] = useState(zones[0]?.code ?? '');
  const [kind, setKind] = useState('CUSTOMER_PRICE');
  const [name, setName] = useState('');
  const [validFrom, setValidFrom] = useState(() => new Date(Date.now() + 3_600_000).toISOString().slice(0, 16));
  const [ranges, setRanges] = useState<Range[]>([{ minKg: '0', maxKg: '', basePrice: '', pricePerExtraKg: '' }]);
  const [surcharges, setSurcharges] = useState<Surcharge[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const setRange = (i: number, p: Partial<Range>) => setRanges((l) => l.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const setSur = (i: number, p: Partial<Surcharge>) => setSurcharges((l) => l.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const submit = async () => {
    setPending(true); setError(null); setErrors({});
    try {
      await api('/admin/delivery/rate-cards', { method: 'POST', body: {
        zoneCode, kind, name, validFrom: `${validFrom}:00Z`,
        weightRanges: ranges.map((r) => ({ minKg: r.minKg, maxKg: r.maxKg.trim() || null, basePrice: r.basePrice, pricePerExtraKg: r.pricePerExtraKg.trim() || undefined })),
        surcharges: surcharges.map((s) => ({ code: s.code, label: s.label, lineType: s.lineType, calcType: s.calcType, value: s.value, appliesWhen: { perSeller: s.perSeller || undefined, fragile: s.fragile || undefined, oversize: s.oversize || undefined } })),
      } });
      toast.success('Grille proposée : approbation par une autre personne requise');
      setOpen(false);
      await onDone();
    } catch (e) {
      setErrors(fieldErrors(e));
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  };
  return (
    <>
      <Button onClick={() => setOpen(true)}>Proposer une grille</Button>
      <Dialog open={open} onOpenChange={(o) => (!pending ? setOpen(o) : undefined)}>
        <DialogContent className="max-w-3xl" aria-describedby={undefined}>
          <DialogHeader><DialogTitle>Nouvelle grille tarifaire</DialogTitle></DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField label="Zone" value={zoneCode} onChange={(e) => setZoneCode(e.target.value)} options={zones.map((z) => ({ value: z.code, label: `${z.code} — ${z.name}` }))} />
              <SelectField label="Nature" value={kind} onChange={(e) => setKind(e.target.value)} options={[{ value: 'CUSTOMER_PRICE', label: 'Prix facturé au client' }, { value: 'INTERNAL_COST', label: 'Coût interne estimé' }]} />
              <Field label="Nom" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} />
              <Field label="En vigueur à partir du (heure d’Abidjan)" type="datetime-local" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} error={errors.validFrom} />
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-bold">Tranches de poids (FCFA)</legend>
              {ranges.map((r, i) => (
                <Card key={i} className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-5">
                  <div className="flex flex-col gap-1"><Label htmlFor={`min-${i}`}>De (kg)</Label><Input id={`min-${i}`} value={r.minKg} onChange={(e) => setRange(i, { minKg: e.target.value })} /></div>
                  <div className="flex flex-col gap-1"><Label htmlFor={`max-${i}`}>À (kg, vide = sans limite)</Label><Input id={`max-${i}`} value={r.maxKg} onChange={(e) => setRange(i, { maxKg: e.target.value })} /></div>
                  <div className="flex flex-col gap-1"><Label htmlFor={`base-${i}`}>Prix de base</Label><Input id={`base-${i}`} inputMode="numeric" value={r.basePrice} onChange={(e) => setRange(i, { basePrice: e.target.value })} /></div>
                  <div className="flex flex-col gap-1"><Label htmlFor={`extra-${i}`}>Par kg au-delà</Label><Input id={`extra-${i}`} inputMode="numeric" value={r.pricePerExtraKg} onChange={(e) => setRange(i, { pricePerExtraKg: e.target.value })} /></div>
                  <div className="flex items-end">{ranges.length > 1 ? <Button variant="ghost" size="sm" aria-label={`Retirer la tranche ${i + 1}`} onClick={() => setRanges((l) => l.filter((_, j) => j !== i))}><Trash2 aria-hidden /></Button> : null}</div>
                </Card>
              ))}
              {errors.weightRanges ? <p className="text-sm text-danger">{errors.weightRanges}</p> : null}
              <div><Button variant="secondary" size="sm" onClick={() => setRanges((l) => [...l, { minKg: l.at(-1)?.maxKg ?? '', maxKg: '', basePrice: '', pricePerExtraKg: '' }])}><Plus aria-hidden />Tranche</Button></div>
            </fieldset>
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-bold">Suppléments (facultatif)</legend>
              {surcharges.map((s, i) => (
                <Card key={i} className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-5">
                  <div className="flex flex-col gap-1"><Label htmlFor={`code-${i}`}>Code</Label><Input id={`code-${i}`} value={s.code} onChange={(e) => setSur(i, { code: e.target.value.toUpperCase() })} /></div>
                  <div className="flex flex-col gap-1"><Label htmlFor={`label-${i}`}>Libellé client</Label><Input id={`label-${i}`} value={s.label} onChange={(e) => setSur(i, { label: e.target.value })} /></div>
                  <SelectField label="Ligne" value={s.lineType} onChange={(e) => setSur(i, { lineType: e.target.value })} options={LINE_TYPES} />
                  <SelectField label="Calcul" value={s.calcType} onChange={(e) => setSur(i, { calcType: e.target.value })} options={CALC_TYPES} />
                  <div className="flex flex-col gap-1"><Label htmlFor={`val-${i}`}>Valeur</Label><Input id={`val-${i}`} inputMode="decimal" value={s.value} onChange={(e) => setSur(i, { value: e.target.value })} /></div>
                  <div className="col-span-2 flex flex-wrap items-center gap-4 text-sm sm:col-span-5">
                    <label className="flex items-center gap-1"><input type="checkbox" checked={s.perSeller} onChange={(e) => setSur(i, { perSeller: e.target.checked })} />Par boutique</label>
                    <label className="flex items-center gap-1"><input type="checkbox" checked={s.fragile} onChange={(e) => setSur(i, { fragile: e.target.checked })} />Si fragile</label>
                    <label className="flex items-center gap-1"><input type="checkbox" checked={s.oversize} onChange={(e) => setSur(i, { oversize: e.target.checked })} />Si hors gabarit</label>
                    <Button variant="ghost" size="sm" onClick={() => setSurcharges((l) => l.filter((_, j) => j !== i))}><Trash2 aria-hidden />Retirer</Button>
                  </div>
                </Card>
              ))}
              <div><Button variant="secondary" size="sm" onClick={() => setSurcharges((l) => [...l, { code: '', label: '', lineType: 'SURCHARGE', calcType: 'FIXED', value: '', perSeller: false, fragile: false, oversize: false }])}><Plus aria-hidden />Supplément</Button></div>
            </fieldset>
            {error ? <Alert tone="danger">{error}</Alert> : null}
          </DialogBody>
          <DialogFooter><Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>Annuler</Button><Button onClick={submit} loading={pending}>Proposer la grille</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
