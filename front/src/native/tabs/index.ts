/** Sets up one tab's logic; `active` tells whether it is on screen. */
export type TabSetup = (active: () => boolean) => void;

const none: TabSetup = () => {};

export const TABS: Record<string, TabSetup> = {
    battle: none, records: none, drops: none, chat: none, characters: none,
    items: none, equipment: none, overlay: none, settings: none, about: none,
};
