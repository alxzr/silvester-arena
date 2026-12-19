// Handy-Ansichten aller Spiele, nach View-Namen ("<spiel>.<ansicht>").
// Eine Ansicht: (rootEl, data, api) → { update?(data), event?(msg), destroy?() }
import { views as draw } from './draw/phone.js';
import { views as golf } from './golf/phone.js';
import { views as confess } from './confess/phone.js';
import { views as timing } from './timing/phone.js';
import { views as blei } from './blei/phone.js';
import { views as tiel } from './tiel/phone.js';
import { views as kork } from './kork/phone.js';
import { views as fib } from './fib/phone.js';
import { views as slk } from './slk/phone.js';
import { views as kit } from '../phone/kit.js';

export const PHONE_VIEWS = { ...kit, ...draw, ...golf, ...confess, ...timing, ...blei, ...tiel, ...kork, ...fib, ...slk };
