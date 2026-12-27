import type { DemoPart } from '../answer';
import { business } from './business';
import { me } from './me';
import { tips } from './tips';

/** Every area's part. The first that knows a path answers it. */
export const PARTS: readonly DemoPart[] = [tips, business, me];
