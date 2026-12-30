export const ITEM_KEYS: RegExp;
export const TOTEM_KEYS: RegExp;
export const FARM_KEYS: RegExp;
/** Item fields left out of the extra equipment sets. */
export const EXTRA_ITEM_UNUSED: string[];
/** The metadata rule of a code, its metaRule. */
export const META_RULE: number;
/** The metadata of an item or a totem as it goes into a code: numbers, and the listed texts. */
export function trimItemMeta(text: string): string;
/** The params of a condition as they go into a code: any key, but no long numbers and no texts. */
export function trimStateParams(text: string): string;
/** Only the listed keys, with values of the right form. */
export function trimMeta(text: string, keys: RegExp): string;
/** [skill, slots] of a star chart, in the order of the game. */
export const ASTROLOGY_SLOTS: [skill: number, slots: number][];
/** The most pets a code can have. */
export const PETS_MAX: number;
