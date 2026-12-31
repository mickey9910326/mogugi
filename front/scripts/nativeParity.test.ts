// Expected numbers for native/tests/parity.rs, which runs the same code in the native UI's interpreter.
// UPDATE_PARITY=1 rewrites them; MOGUGI_PARITY_LOG adds a local recording.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { golden } from '../src/native/parityNumbers';

describe('numbers the native UI must match', () => {
    const dir = resolve(__dirname, '../../native/tests/fixtures');
    it('small log', () => {
        const file = resolve(dir, 'small.golden.json');
        const got = golden(readFileSync(resolve(dir, 'small.ndjson'), 'utf8'));
        if (process.env.UPDATE_PARITY) writeFileSync(file, JSON.stringify(got, null, 1) + '\n');
        expect(JSON.parse(JSON.stringify(got))).toEqual(JSON.parse(readFileSync(file, 'utf8')));
    });

    const log = process.env.MOGUGI_PARITY_LOG ?? '';
    it.skipIf(!existsSync(log))('a local recording', { timeout: 60_000 }, () => {
        const got = golden(readFileSync(log, 'utf8'));
        writeFileSync(log.replace(/\.ndjson$/, '.golden.json'), JSON.stringify(got));
        expect(got.targets.length).toBeGreaterThan(1);
    });
});
