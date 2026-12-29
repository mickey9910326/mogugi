import { about } from './about';
import { battle } from './battle';
import { characters } from './characters';
import { chat } from './chat';
import { drops } from './drops';
import { equipment } from './equipment';
import { items } from './items';
import { overlay } from './overlay';
import { records } from './records';
import { settings } from './settings';

/**
 * Sets up one tab's logic. `active` tells whether it is on screen; `needed` also
 * holds while a chart window reads the fight.
 */
export type TabSetup = (active: () => boolean, needed: () => boolean) => void;

export const TABS: Record<string, TabSetup> = {
    battle, records, drops, chat, characters,
    items, equipment, overlay, settings, about,
};
