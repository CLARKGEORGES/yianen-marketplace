import {
  missingDocuments, nextProductStatus, nextSellerStatus, productEditable, productSubmissionProblems, sellerApplicationEditable, sellerCanSell, slugify, unacceptedDocuments,
} from '../src';

describe('cycle de vie vendeur', () => {
  it('parcours nominal et compléments', () => {
    expect(nextSellerStatus('DRAFT', 'SUBMIT')).toBe('PENDING');
    expect(nextSellerStatus('PENDING', 'REQUEST_COMPLETION', 'RCCM illisible, renvoyez une copie')).toBe('NEEDS_COMPLETION');
    expect(nextSellerStatus('NEEDS_COMPLETION', 'SUBMIT')).toBe('PENDING');
    expect(nextSellerStatus('PENDING', 'APPROVE')).toBe('APPROVED');
    expect(nextSellerStatus('APPROVED', 'SUSPEND', 'Fraude suspectée sur 3 commandes')).toBe('SUSPENDED');
    expect(nextSellerStatus('SUSPENDED', 'REACTIVATE')).toBe('APPROVED');
    expect(nextSellerStatus('SUSPENDED', 'CLOSE', 'Fermeture demandée par le vendeur')).toBe('CLOSED');
    expect(nextSellerStatus('NEEDS_COMPLETION', 'REJECT', 'Pièces non conformes après relance')).toBe('REJECTED');
    expect(nextSellerStatus('REJECTED', 'REOPEN')).toBe('DRAFT');
  });
  it('transitions interdites et motif obligatoire', () => {
    expect(() => nextSellerStatus('DRAFT', 'APPROVE')).toThrow(expect.objectContaining({ code: 'INVALID_TRANSITION' }));
    expect(() => nextSellerStatus('REJECTED', 'SUBMIT')).toThrow(/INVALID|impossible/);
    expect(() => nextSellerStatus('CLOSED', 'REACTIVATE')).toThrow(/impossible/);
    expect(() => nextSellerStatus('PENDING', 'REJECT')).toThrow(expect.objectContaining({ code: 'REASON_REQUIRED' }));
    expect(() => nextSellerStatus('APPROVED', 'SUSPEND', 'court')).toThrow(/motif/);
  });
  it('droits selon le statut', () => {
    expect(sellerCanSell('APPROVED')).toBe(true);
    expect(sellerCanSell('SUSPENDED')).toBe(false);
    expect(sellerApplicationEditable('DRAFT')).toBe(true);
    expect(sellerApplicationEditable('NEEDS_COMPLETION')).toBe(true);
    expect(sellerApplicationEditable('PENDING')).toBe(false);
  });
  it('pièces manquantes et non acceptées', () => {
    const docs = [
      { documentType: 'ID_CARD', reviewStatus: 'PENDING', scanStatus: 'CLEAN' },
      { documentType: 'PROOF_OF_ADDRESS', reviewStatus: 'REJECTED', scanStatus: 'CLEAN' },
      { documentType: 'RCCM', reviewStatus: 'PENDING', scanStatus: 'INFECTED' },
    ];
    expect(missingDocuments(['ID_CARD', 'PROOF_OF_ADDRESS', 'RCCM'], docs)).toEqual(['PROOF_OF_ADDRESS', 'RCCM']);
    expect(unacceptedDocuments(['ID_CARD'], docs)).toEqual(['ID_CARD']);
    expect(unacceptedDocuments(['ID_CARD'], [{ documentType: 'ID_CARD', reviewStatus: 'ACCEPTED' }])).toEqual([]);
  });
});

describe('cycle de vie produit', () => {
  it('soumission, modération, publication', () => {
    expect(nextProductStatus('DRAFT', 'SUBMIT')).toBe('PENDING_REVIEW');
    expect(nextProductStatus('PENDING_REVIEW', 'APPROVE')).toBe('PUBLISHED');
    expect(nextProductStatus('PENDING_REVIEW', 'REJECT', 'Photos floues, merci de les remplacer')).toBe('REJECTED');
    expect(nextProductStatus('REJECTED', 'SUBMIT')).toBe('PENDING_REVIEW');
    expect(nextProductStatus('PUBLISHED', 'UNPUBLISH')).toBe('UNPUBLISHED');
    expect(nextProductStatus('UNPUBLISHED', 'REPUBLISH')).toBe('PUBLISHED');
    expect(nextProductStatus('PUBLISHED', 'ARCHIVE')).toBe('ARCHIVED');
  });
  it('modification sensible d’un produit en ligne : retour en modération', () => {
    expect(nextProductStatus('PUBLISHED', 'EDIT_SENSITIVE')).toBe('PENDING_REVIEW');
    expect(nextProductStatus('DRAFT', 'EDIT_SENSITIVE')).toBe('DRAFT');
  });
  it('interdits', () => {
    expect(() => nextProductStatus('DRAFT', 'APPROVE')).toThrow(/impossible/);
    expect(() => nextProductStatus('ARCHIVED', 'REPUBLISH')).toThrow(/impossible/);
    expect(() => nextProductStatus('PENDING_REVIEW', 'REJECT', '')).toThrow(/motif/);
    expect(productEditable('PENDING_REVIEW')).toBe(false);
    expect(productEditable('PUBLISHED')).toBe(true);
  });
  it('contrôles avant soumission', () => {
    const ok = { price: '15000', weightKg: '0.5', lengthCm: '30', widthCm: '20', heightCm: '5', isActive: true };
    expect(productSubmissionProblems({ title: 'Pagne wax 6 yards', description: '<p>Pagne 100 % coton, impression double face.</p>', imagesCount: 2, variants: [ok] })).toEqual([]);
    const p = productSubmissionProblems({ title: 'Sac', description: '<b>court</b>', imagesCount: 0, variants: [{ ...ok, price: '0', weightKg: '0' }] });
    expect(p).toHaveLength(5);
    expect(productSubmissionProblems({ title: 'Produit valide', description: null, imagesCount: 1, variants: [{ ...ok, isActive: false }] })).toEqual([
      'Description trop courte (30 caractères minimum)', 'Au moins une variante active est obligatoire',
    ]);
  });
  it('slug', () => {
    expect(slugify('Pagne wax 6 yards — motif « hirondelles »')).toBe('pagne-wax-6-yards-motif-hirondelles');
    expect(slugify('Beurre de karité d’Odienné')).toBe('beurre-de-karite-dodienne');
    expect(slugify('!!!')).toBe('produit');
    expect(slugify('a'.repeat(250)).length).toBe(200);
  });
});
