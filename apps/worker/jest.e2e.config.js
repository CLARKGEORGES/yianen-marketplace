/** Tests e2e : nécessitent MySQL, Redis et Meilisearch (docker compose ou services CI). */
module.exports = {
  preset: 'ts-jest', testEnvironment: 'node', rootDir: '.', testMatch: ['<rootDir>/test/**/*.e2e-spec.ts'], testTimeout: 30000,
  // Les connexions bloquantes de BullMQ (ioredis) retardent parfois la sortie du processus après des tests tous terminés
  // (non reproductible avec --detectOpenHandles) : sortie forcée pour ne pas bloquer la CI. Suivi : PROJECT_STATUS, limites.
  forceExit: true,
};
