import type { MadeUpPart } from '../answer';
import { business } from './business';
import { developers } from './developers';
import { giving } from './giving';
import { growth } from './growth';
import { me } from './me';
import { settings } from './settings';
import { studioPart } from './studio';
import { tips } from './tips';
import { withdraw } from './withdraw';
import { work } from './work';

/** Every area's part. The first that knows a path answers it. */
export const PARTS: readonly MadeUpPart[] = [
  tips,
  withdraw,
  business,
  work,
  giving,
  growth,
  settings,
  studioPart,
  developers,
  me,
];
