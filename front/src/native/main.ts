// The script behind the main window: the whole app without its views.
import './prelude';
import { flushSettings, hydrateSettings } from '@/lib/settingsStorage';
import { onHost } from './prelude';

onHost('leaving', () => { void flushSettings().then(() => __host.emit('host:left', '')); });

// The app's modules read their settings when first imported, so load them first.
void (async () => {
    await hydrateSettings();
    (await import('./app')).start();
})();
