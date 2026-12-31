// Types of the vendored normalize.js: every field may be missing, which means "not read".

/** A line of an item: only its numbers and booleans are kept. `any` lets the protocol's line types in. */
export type GearLine = Record<string, any>;

export interface GearItem {
    id: number;
    metadata?: string;
    attackMin?: number;
    attackMax?: number;
    balance?: number;
    defense?: number;
    protection?: number;
    prefixEffects?: GearLine[];
    suffixEffects?: GearLine[];
    blessEffects?: GearLine[];
    relicEffects?: GearLine[];
    metalware?: GearLine[];
    awakening?: GearLine[];
    special?: { type: number; level: number };
    artisanEffects?: GearLine[];
    upgradeEffects?: GearLine[];
    fireEffects?: GearLine[];
}

export interface GearEntry {
    pocket: number;
    item: GearItem;
}

/** Positions matter in these arrays, so an unread number stays as null. */
export type GearPart = (number | null)[];

export interface GearPanel {
    charType?: number;
    level?: number;
    lifeMax?: number;
    manaMax?: number;
    staminaMax?: number;
    magicAttackMod?: number;
    dualWield?: boolean;
    /** 0 = weapon set I, 1 = II. */
    weaponSet?: number;
    limits?: Record<string, number>;
    parts?: {
        str?: GearPart;
        int?: GearPart;
        dex?: GearPart;
        will?: GearPart;
        luck?: GearPart;
        attackMin?: GearPart;
        attackMax?: GearPart;
        balance?: GearPart;
        defense?: GearPart;
        protection?: GearPart;
        magicDefense?: GearPart;
        magicProtection?: GearPart;
        armorPierce?: GearPart;
        critRate?: GearPart;
        base?: Record<string, number>;
        weaponAttack?: Record<string, GearPart>;
    };
}

export interface GearProfile {
    titles?: { titleId?: number; optionTitleId?: number };
    talent?: { grandmasterTalentId?: number; ownedTitleIds?: number[] };
    multiClass?: {
        currentClassId?: number;
        classes?: { classId: number; exp?: number; arcanaLevel?: number; awakeningExp?: number }[];
    };
}

export interface Gear {
    v?: number;
    capturedAt?: string;
    /** The program that made the code; mogugi for one of version 1. */
    source?: { app: string; version: string };
    name?: string;
    panel?: GearPanel;
    profile?: GearProfile;
    items?: GearEntry[];
    totems?: GearEntry[];
    farm?: { facility: number; text: string }[];
    ogham?: { kind: number; level: number; slot: number; options: number[] }[];
    skillRanks?: Record<string, number>;
    egoWeapons?: { pocket: number; type: number; options: string; level?: number }[];
    /** The steps of the card in use; [] = none in use. */
    comboCard?: { skill: number; bonus: number }[];
    extraSets?: GearExtraSets;
    /** The formats of the two are in keys.js. */
    astrology?: { active?: number; charts?: (number[][] | null)[]; deck?: number[]; cardLevels?: number[] };
    pets?: { race: number; level?: number; cumulatedLevel?: number }[];
    dolls?: { owned: number[]; active?: number[] | null };
}

/** The extra equipment sets; the format is in keys.js. */
export interface GearExtraSets {
    /** -1 when they are off; absent when it was not read. */
    active?: number;
    sets: {
        index: number;
        items: { slot: number; item: GearItem }[];
        egoWeapons?: { slot: number; type: number; options: string; level?: number }[];
        /** Slots whose item could not be read. */
        unread?: number[];
    }[];
}

/** Takes a decoded code of any shape and drops the fields of the wrong type. */
export function normalizeGear(gear: object): Gear;
