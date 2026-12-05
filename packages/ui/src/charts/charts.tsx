'use client';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatXof } from '@yianen/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../primitives/card';
import { Skeleton } from '../primitives/skeleton';

export interface SeriesPoint { label: string; value: number }

/** 1 250 000 → « 1,25 M » ; 45 000 → « 45 k » (axes compacts, lisibles sur mobile). */
export function compactXof(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} M`;
  if (abs >= 1_000) return `${(v / 1_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} k`;
  return v.toLocaleString('fr-FR');
}

function ChartFrame({ title, description, data, money, loading, children }: {
  title: string; description?: string; data: SeriesPoint[]; money: boolean; loading?: boolean; children: React.ReactElement;
}) {
  const fmt = (v: number) => (money ? formatXof(v) : v.toLocaleString('fr-FR'));
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle>{description ? <CardDescription>{description}</CardDescription> : null}</CardHeader>
      <CardContent>
        {loading ? <Skeleton className="h-64 w-full" /> : (
          <>
            <div className="h-64 w-full" aria-hidden><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>
            {/* Équivalent textuel du graphique pour les lecteurs d'écran */}
            <table className="sr-only">
              <caption>{title}</caption>
              <thead><tr><th scope="col">Période</th><th scope="col">Valeur</th></tr></thead>
              <tbody>{data.map((d) => <tr key={d.label}><th scope="row">{d.label}</th><td>{fmt(d.value)}</td></tr>)}</tbody>
            </table>
          </>
        )}
      </CardContent>
    </Card>
  );
}

const axis = { fontSize: 12, fill: 'var(--color-muted)' };

export function TrendChart({ title, description, data, money = true, loading }: { title: string; description?: string; data: SeriesPoint[]; money?: boolean; loading?: boolean }) {
  return (
    <ChartFrame title={title} description={description} data={data} money={money} loading={loading}>
      <AreaChart accessibilityLayer={false} data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="yianen-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-primary-500)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--color-primary-500)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--color-line)" />
        <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={false} />
        <YAxis tick={axis} tickLine={false} axisLine={false} width={48} tickFormatter={money ? compactXof : undefined} />
        <Tooltip formatter={(v) => [money ? formatXof(Number(v)) : Number(v).toLocaleString('fr-FR'), title]} contentStyle={{ borderRadius: 10, borderColor: 'var(--color-line)' }} />
        <Area type="monotone" dataKey="value" stroke="var(--color-primary-700)" strokeWidth={2} fill="url(#yianen-area)" />
      </AreaChart>
    </ChartFrame>
  );
}

export function BarsChart({ title, description, data, money = false, loading }: { title: string; description?: string; data: SeriesPoint[]; money?: boolean; loading?: boolean }) {
  return (
    <ChartFrame title={title} description={description} data={data} money={money} loading={loading}>
      <BarChart accessibilityLayer={false} data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--color-line)" />
        <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={false} />
        <YAxis tick={axis} tickLine={false} axisLine={false} width={48} tickFormatter={money ? compactXof : undefined} allowDecimals={false} />
        <Tooltip cursor={{ fill: 'var(--color-subtle)' }} formatter={(v) => [money ? formatXof(Number(v)) : Number(v).toLocaleString('fr-FR'), title]} contentStyle={{ borderRadius: 10, borderColor: 'var(--color-line)' }} />
        <Bar dataKey="value" fill="var(--color-accent-500)" radius={[6, 6, 0, 0]} maxBarSize={40} />
      </BarChart>
    </ChartFrame>
  );
}
