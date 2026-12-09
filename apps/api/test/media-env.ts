import { useMinioEnv } from './integration-env';
useMinioEnv();
process.env.MEDIA_MAX_BYTES = String(1024 * 1024); // 1 MB for tests; must be set before the controller is imported
