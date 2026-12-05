import { parseEnv, workerEnvSchema, type WorkerEnv } from '@yianen/validation';

export const WORKER_ENV = Symbol('WORKER_ENV');
export type { WorkerEnv };
export const loadWorkerEnv = (env: NodeJS.ProcessEnv = process.env): WorkerEnv => parseEnv(workerEnvSchema, env);
