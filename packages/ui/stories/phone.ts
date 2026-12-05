import { parseCiPhone } from '@yianen/utils';
export const ciPhoneLike = (v: string) => parseCiPhone(v) !== null;
