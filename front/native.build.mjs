// Bundles the shared logic for the native UI: node native.build.mjs → ../native/gen/<entry>.js
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const at = p => fileURLToPath(new URL(p, import.meta.url));
// Modules that need a browser have a stand-in under src/native/.
const STAND_INS = new Set(['sqliteDb', 'desktopBridge', 'deflateText', 'openExternal', 'gameData']);

const standIns = {
    name: 'stand-ins',
    setup(b) {
        b.onResolve({ filter: /^vue$/ }, () => ({ path: at('src/native/vue.ts') }));
        b.onResolve({ filter: /^(@\/lib|\.)\/\w+$/ }, a => {
            const name = a.path.split('/').at(-1);
            const inLib = a.path.startsWith('@') || /[\\/]src[\\/]lib$/.test(a.resolveDir);
            return inLib && STAND_INS.has(name) ? { path: at(`src/native/${name}.ts`) } : undefined;
        });
    },
};

await build({
    entryPoints: ['main', 'overlay', 'parity'].map(n => at(`src/native/${n}.ts`)),
    outdir: at('../native/gen'),
    bundle: true,
    minify: true,
    keepNames: false,
    format: 'iife',
    target: 'es2023',
    alias: { '@': at('src') },
    define: { 'process.env.NODE_ENV': '"production"', __VUE_PROD_DEVTOOLS__: 'false' },
    plugins: [standIns],
    logLevel: 'info',
});
