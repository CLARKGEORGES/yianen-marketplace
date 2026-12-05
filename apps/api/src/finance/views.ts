import type { SellerPayout, SellerPayoutMethod, SellerWallet } from '@yianen/database';

export const walletView = (w: SellerWallet | null) => ({
  currency: 'XOF',
  pending: w?.pendingAmount.toFixed(0) ?? '0', available: w?.availableAmount.toFixed(0) ?? '0', blocked: w?.blockedAmount.toFixed(0) ?? '0',
  paidOutTotal: w?.paidOutTotal.toFixed(0) ?? '0', debt: w?.debtAmount.toFixed(0) ?? '0', updatedAt: w?.updatedAt.toISOString() ?? null,
});

/** Coordonnées masquées : seuls les 4 derniers caractères sont exposés. */
export const payoutMethodView = (m: SellerPayoutMethod) => ({
  id: m.publicId, method: m.method, accountHolder: m.accountHolder, accountMasked: `•••• ${m.accountLast4}`, bankName: m.bankName, status: m.status,
  verifiedAt: m.verifiedAt?.toISOString() ?? null, usableFrom: m.cooldownUntil?.toISOString() ?? null, isDefault: m.isDefault,
});

export const payoutView = (p: SellerPayout & { payoutMethod: SellerPayoutMethod }) => ({
  id: p.publicId, amount: p.amount.toFixed(0), fee: p.feeAmount.toFixed(0), currency: p.currency, status: p.status, method: payoutMethodView(p.payoutMethod),
  operatorReference: p.operatorReference, failureReason: p.failureReason, paidAt: p.paidAt?.toISOString() ?? null, createdAt: p.createdAt.toISOString(),
});
