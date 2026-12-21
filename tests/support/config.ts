import { homedir } from 'node:os';
import { join } from 'node:path';

export const SERVER = process.env.EXODON_URL ?? 'http://localhost:4700';
export const V8 = process.env.V8_DIR ?? join(homedir(), 'devel/v8-upstream/v8');
export const LAUNCH = { executablePath: process.env.CHROMIUM_PATH };

export const DESKTOP = { width: 1500, height: 900 };
export const PHONE = { width: 420, height: 800 };
