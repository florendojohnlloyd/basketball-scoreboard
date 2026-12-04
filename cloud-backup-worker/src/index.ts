// Workers requires every export of the entry module to be a handler, so the logic lives in handler.ts.
import type { Env } from './types';
import { handle } from './handler';

export default { fetch: (request: Request, env: Env): Promise<Response> => handle(request, env) };
