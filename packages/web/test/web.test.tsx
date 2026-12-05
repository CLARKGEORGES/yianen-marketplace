import { render, screen } from '@testing-library/react';
import { ApiError, parse } from '../src/client-api';
import { fieldErrors, formValues, safeReturn } from '../src/form';
import { fcfa, optionsLabel } from '../src/format';
import { qs } from '../src/use-resource';

// jsdom ne fournit pas Response : réponse minimale suffisante pour parse()
const resp = (body: string, status: number) => ({ ok: status < 300, status, text: async () => body }) as unknown as Response;

describe('socle client', () => {
  it('erreurs API au format commun, détail des champs', async () => {
    const res = resp(JSON.stringify({ error: { code: 'VALIDATION_FAILED', message: 'Données invalides', details: [{ path: 'title', message: 'Trop court' }] } }), 422);
    const e = await parse(res).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).code).toBe('VALIDATION_FAILED');
    expect(fieldErrors(e)).toEqual({ title: 'Trop court' });
    expect(fieldErrors(new Error('x'))).toEqual({});
    await expect(parse(resp('', 500))).rejects.toMatchObject({ code: 'ERROR' });
    expect(await parse(resp(JSON.stringify({ ok: 1 }), 200))).toEqual({ ok: 1 });
  });

  it('redirections internes uniquement', () => {
    expect(safeReturn('/vendeur/produits')).toBe('/vendeur/produits');
    expect(safeReturn('//evil.example', '/x')).toBe('/x');
    expect(safeReturn('https://evil.example', '/x')).toBe('/x');
    expect(safeReturn(null, '/y')).toBe('/y');
  });

  it('requêtes et formats', () => {
    expect(qs({ status: 'PENDING', page: 2, q: '', x: undefined })).toBe('?status=PENDING&page=2');
    expect(qs({})).toBe('');
    expect(fcfa(null)).toBe('—');
    expect(fcfa('12500')).toMatch(/12\s?500/);
    expect(optionsLabel({ taille: 'M', couleur: 'Bleu' })).toBe('M · Bleu');
  });

  it('valeurs de formulaire nettoyées', () => {
    render(<form data-testid="f"><input name="a" defaultValue=" x " /><input name="b" defaultValue="  " /></form>);
    expect(formValues(screen.getByTestId('f') as HTMLFormElement)).toEqual({ a: 'x' });
  });
});
