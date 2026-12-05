import type { Meta, StoryObj } from '@storybook/react-vite';
import { Logo, LogoMark } from '../src';

const meta: Meta = { title: 'Fondations/Identité' };
export default meta;

const scale = (name: string, steps: number[]) => (
  <div>
    <h3 className="mb-2 text-sm font-bold">{name}</h3>
    <div className="grid grid-cols-5 gap-2 sm:grid-cols-11">
      {steps.map((s) => (
        <div key={s} className="flex flex-col gap-1">
          <div className="h-14 rounded-[var(--radius-md)] ring-1 ring-line" style={{ background: `var(--color-${name}-${s})` }} />
          <span className="text-xs text-muted">{s}</span>
        </div>
      ))}
    </div>
  </div>
);

export const Identite: StoryObj = {
  name: 'Logo, couleurs, typographie',
  render: () => (
    <main className="flex max-w-5xl flex-col gap-10">
      <section className="flex flex-col gap-4">
        <h1 className="text-3xl font-extrabold text-primary-900">Identité YIANEN</h1>
        <p className="max-w-2xl text-ink-soft">
          Trois chemins — les vendeurs — convergent vers un point commun, le client, en dessinant un « Y ». Le point orange figure la livraison qui arrive.
          Le vert Banco inspire confiance ; l’orange Soleil signale les bonnes affaires.
        </p>
        <div className="flex flex-wrap items-center gap-6">
          <Logo />
          <div className="rounded-[var(--radius-lg)] bg-primary-950 p-4"><Logo variant="inverse" /></div>
          <LogoMark className="size-16" />
          <LogoMark className="size-8" />
        </div>
      </section>
      <section className="flex flex-col gap-6">
        <h2 className="text-xl font-bold">Couleurs</h2>
        {scale('primary', [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950])}
        {scale('accent', [50, 100, 200, 300, 400, 500, 600, 700, 800, 900])}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {['success', 'warning', 'danger', 'info'].map((t) => (
            <div key={t} className="flex items-center gap-3 rounded-[var(--radius-md)] p-3" style={{ background: `var(--color-${t}-soft)` }}>
              <span className="size-8 rounded-full" style={{ background: `var(--color-${t})` }} /><span className="text-sm font-semibold">{t}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold">Typographie — Plus Jakarta Sans</h2>
        <p className="text-4xl font-extrabold">Titre 4xl extra-gras</p>
        <p className="text-2xl font-bold">Titre 2xl gras</p>
        <p className="text-base">Texte courant 16 px : lisible sur mobile, sans zoom automatique dans les champs.</p>
        <p className="text-sm text-muted">Texte secondaire — contraste conforme WCAG AA.</p>
        <p className="text-2xl font-extrabold">125 000 FCFA</p>
      </section>
    </main>
  ),
};
