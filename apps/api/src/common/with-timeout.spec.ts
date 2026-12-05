import { withTimeout } from './with-timeout';

describe('withTimeout', () => {
  it('renvoie le résultat', async () => expect(await withTimeout(100, async () => 42)).toBe(42));
  it('échoue et annule après le délai', async () => {
    let aborted = false;
    await expect(withTimeout(20, (signal) => new Promise((r) => { signal.addEventListener('abort', () => { aborted = true; }); setTimeout(r, 200); })))
      .rejects.toThrow('Délai dépassé (20 ms)');
    expect(aborted).toBe(true);
  });
});
