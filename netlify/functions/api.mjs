import { resolve } from 'node:path';
import { createRequestHandler } from 'expo-server/adapter/netlify';

export default createRequestHandler({ build: resolve('dist/server') });
export const config = { path: '/api/*' };
