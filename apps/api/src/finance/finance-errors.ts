import { HttpException, UnprocessableEntityException } from '@nestjs/common';
import { FinanceError } from '@yianen/commerce';
import { DomainError } from '@yianen/domain';

/** Traduit les erreurs métier financières en réponses HTTP au format commun. */
export async function financeCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof FinanceError) throw new HttpException({ code: e.code, message: e.message }, e.status);
    if (e instanceof DomainError) throw new UnprocessableEntityException({ code: e.code, message: e.message });
    throw e;
  }
}
