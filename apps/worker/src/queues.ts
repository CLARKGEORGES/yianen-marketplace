/** Noms des files BullMQ (centralisés pour éviter les fautes de frappe). */
export const QUEUES = {
  domainEvents: 'domain-events',
  maintenance: 'maintenance',
  finance: 'finance',
} as const;

/** Préfixe des clés Redis : isole les environnements partageant une instance. */
export const queuePrefix = (appEnv: string) => `yianen:${appEnv.toLowerCase()}`;
