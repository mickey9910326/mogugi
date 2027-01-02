// Collects the licences of everything that ends up in mogugi.exe into internal/app/licenses.txt,
// which the 關於 tab opens. Run it from the repo root after changing a dependency:
//   node tools/third-party.mjs           # writes the file
//   node tools/third-party.mjs --check   # fails if the file is out of date
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const OUT = 'internal/app/licenses.txt';
const run = (cmd, args, cwd = '.') => execFileSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] });
const isLicence = n => /^(licen[cs]e|copying|notice|unlicense|copyright)/i.test(n) && !/\.(go|rs|js|html|spdx)$/i.test(n);

function filesOf(dir, licence) {
    let names = readdirSync(dir, { withFileTypes: true }).filter(f => f.isFile() && isLicence(f.name)).map(f => f.name).sort();
    // Of a choice of licences, MIT is the one taken.
    const mit = names.filter(n => /mit/i.test(n));
    if (/\bOR\b|\//.test(licence) && mit.length) names = mit;
    return names.map(n => readFileSync(path.join(dir, n), 'utf8').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim()).filter(Boolean);
}

/** Crates linked into the UI: normal dependencies of the target, with the features in use. */
function crates() {
    const args = ['--locked', '--manifest-path', 'native/Cargo.toml'];
    const meta = JSON.parse(run('cargo', ['metadata', '--format-version', '1', ...args]));
    const used = new Set(run('cargo', ['tree', ...args, '--target', 'i686-pc-windows-msvc', '-e', 'normal,no-proc-macro', '--prefix', 'none', '-f', '{p}'])
        .split('\n').filter(Boolean).map(l => l.split(' ').slice(0, 2).join(' ')));
    return meta.packages.filter(p => used.has(`${p.name} v${p.version}`) && p.name !== 'mogugi-native').map(p => {
        const dir = path.dirname(p.manifest_path);
        const texts = filesOf(dir, p.license ?? '');
        if (p.name === 'rquickjs-sys') texts.push(...filesOf(path.join(dir, 'quickjs'), 'MIT'));
        return { name: `${p.name} ${p.version}`, licence: p.license ?? '', by: p.authors.map(a => a.replace(/ *<.*/, '')).join(', '), url: p.repository, texts };
    });
}

function goModules() {
    const list = run('go', ['list', '-deps', '-f', '{{with .Module}}{{if not .Main}}{{.Path}}\t{{.Version}}\t{{.Dir}}{{end}}{{end}}', './cmd/mogugi']);
    const mods = [...new Set(list.split('\n').filter(l => l.includes('\t')))].map(l => l.split('\t'));
    const goRoot = run('go', ['env', 'GOROOT']).trim();
    return [['Go', run('go', ['env', 'GOVERSION']).trim(), goRoot], ...mods]
        .map(([name, version, dir]) => ({ name: `${name} ${version}`, licence: '', url: '', texts: filesOf(dir, '') }));
}

function npmPackages() {
    const lock = JSON.parse(readFileSync('front/package-lock.json', 'utf8')).packages;
    // The icon font is a dev dependency, yet its shapes ship.
    return Object.entries(lock).filter(([p, v]) => p && (!v.dev || p === 'node_modules/@mdi/font') && !v.optional && existsSync(path.join('front', p)))
        .map(([p, v]) => ({ name: `${p.split('node_modules/').at(-1)} ${v.version}`, licence: v.license ?? '', url: '', texts: filesOf(path.join('front', p), v.license ?? '') }));
}

function render(groups) {
    const out = ['mogugi 使用的第三方元件與授權', '由 tools/third-party.mjs 產生，請勿手動修改。', 'Slint is used under the Slint Royalty-free license 2.0.', ''];
    const byText = new Map();
    for (const [title, list] of groups) {
        out.push(`== ${title} ==`);
        for (const p of list.sort((a, b) => (a.name < b.name ? -1 : 1))) {
            const bare = p.texts.length ? '' : [p.by, p.url].filter(Boolean).join(', ');
            out.push(`${p.name}${p.licence ? `  (${p.licence})` : ''}${bare ? `  ${bare}` : ''}`);
            for (const t of p.texts) byText.set(t, [...(byText.get(t) ?? []), p.name]);
        }
        out.push('');
    }
    for (const [text, names] of byText) out.push('-'.repeat(78), [...new Set(names)].join(', '), '-'.repeat(78), '', text, '');
    return out.join('\n');
}

// Downloaded by the player for the AI voice, not part of mogugi.exe.
const voice = [
    { name: 'sherpa-onnx 2.0.4', licence: 'Apache-2.0', url: 'https://github.com/k2-fsa/sherpa-onnx', texts: [] },
    { name: 'ONNX Runtime', licence: 'MIT', url: 'https://github.com/microsoft/onnxruntime', texts: [] },
    { name: 'Kokoro-82M-v1.1-zh', licence: 'Apache-2.0', url: 'https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh', texts: [] },
    { name: 'MeloTTS', licence: 'MIT', url: 'https://github.com/myshell-ai/MeloTTS', texts: [] },
    { name: 'matcha_tts_zh_en_20251010', licence: 'Apache-2.0', url: 'https://modelscope.cn/models/dengcunqin/matcha_tts_zh_en_20251010', texts: [] },
];

const text = render([['Rust', crates()], ['Go', goModules()], ['JavaScript', npmPackages()], ['AI voice (downloaded on request)', voice]]);
if (process.argv.includes('--check')) {
    const now = existsSync(OUT) ? readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : '';
    // The toolchain version alone is no reason to fail.
    const same = s => s.replace(/^Go go\S+/gm, 'Go').replace(/\bGo go[\d.]+/g, 'Go');
    if (same(now) !== same(text)) {
        console.error(`${OUT} is out of date: run node tools/third-party.mjs`);
        process.exit(1);
    }
} else {
    writeFileSync(OUT, text);
    console.log(`${OUT}: ${(text.length / 1024).toFixed(0)} KB`);
}
