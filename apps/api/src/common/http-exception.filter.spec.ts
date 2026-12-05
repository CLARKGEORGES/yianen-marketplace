import { ArgumentsHost, BadRequestException, HttpException, NotFoundException } from '@nestjs/common';
import { DomainError } from '@yianen/domain';
import { HttpExceptionFilter } from './http-exception.filter';

function run(exception: unknown) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const host = { switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ id: 'REQ123456' }) }) } as unknown as ArgumentsHost;
  new HttpExceptionFilter().catch(exception, host);
  return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
}

describe('HttpExceptionFilter', () => {
  it('erreur métier → 409 avec code métier', () => {
    expect(run(new DomainError('STOCK_INSUFFICIENT', 'Stock insuffisant'))).toEqual({
      status: 409, body: { error: { code: 'STOCK_INSUFFICIENT', message: 'Stock insuffisant', requestId: 'REQ123456' } },
    });
  });
  it('HttpException standard', () => {
    expect(run(new NotFoundException('Produit introuvable')).body.error).toMatchObject({ code: 'NOT_FOUND', message: 'Produit introuvable' });
  });
  it('détails et code personnalisés conservés', () => {
    const r = run(new BadRequestException({ code: 'PRICE_CHANGED', message: 'Prix modifié', details: { sku: 'A1' } }));
    expect(r.body.error).toEqual({ code: 'PRICE_CHANGED', message: 'Prix modifié', details: { sku: 'A1' }, requestId: 'REQ123456' });
  });
  it('statut inconnu et réponse texte', () => {
    expect(run(new HttpException('Teapot', 418)).body.error.code).toBe('HTTP_418');
  });
  it('erreurs du parseur de corps (4xx exposables)', () => {
    expect(run(Object.assign(new Error('request entity too large'), { status: 413, expose: true }))).toMatchObject({
      status: 413, body: { error: { code: 'PAYLOAD_TOO_LARGE', message: 'Corps de requête trop volumineux' } },
    });
    expect(run(Object.assign(new Error('x'), { status: 400, expose: true })).body.error.code).toBe('BAD_REQUEST');
    expect(run(Object.assign(new Error('x'), { status: 499, expose: true })).body.error).toMatchObject({ code: 'HTTP_499', message: 'Requête invalide' });
    expect(run(Object.assign(new Error('x'), { status: 500, expose: true })).status).toBe(500);
  });
  it('erreur inattendue : 500 sans fuite du message interne', () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = run(new Error('mot de passe SQL dans la trace'));
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain('mot de passe');
    run('chaîne brute');
    run(null);
  });
});
