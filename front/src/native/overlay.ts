// The script behind the overlay windows. The main script owns the settings; this one only reads them.
import './prelude';
import { hydrateSettings } from '@/lib/settingsStorage';

void (async () => {
    await hydrateSettings({ readOnly: true });
    void (await import('@/lib/gameData')).loadOverlayNames();
    (await import('./overlayApp')).start();
})();
