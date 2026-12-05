import type { PublicUser } from '@yianen/web';

/** Personnel YIANEN : au moins une permission plateforme (l'API contrôle chaque action). */
export const isStaff = (u: PublicUser) => !!u.permissions?.length;
