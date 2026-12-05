'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@yianen/ui';
import { Field } from '@/components/form';

export function TrackingForm({ defaultValue = '' }: { defaultValue?: string }) {
  const router = useRouter();
  const [n, setN] = useState(defaultValue);
  const clean = n.replace(/\s+/g, '').toUpperCase();
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); router.push(`/suivi/${encodeURIComponent(clean)}`); }}>
      <Field label="Numéro de suivi" value={n} onChange={(e) => setN(e.target.value)} placeholder="YN…" autoCapitalize="characters" />
      <Button type="submit" disabled={!/^YN.{11}$/.test(clean)}>Suivre</Button>
    </form>
  );
}
