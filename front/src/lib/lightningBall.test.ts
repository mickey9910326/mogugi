import { expect, it } from 'vitest';
import type { eventLightningBall } from '@/protocols';
import { createLightningBalls } from './lightningBall';

const ball = (Left: number, Gone?: boolean, Id = 'b'): eventLightningBall => ({ EventId: 49, At: 0, Id, EndMs: 20_000, Left, Total: 10, Gone });
const here = () => false;

it('shows the time and hits left until it bursts', () => {
    const b = createLightningBalls();
    b.apply(ball(10));
    expect(b.rows(100, here)).toEqual([{ id: 'b', left: 19.9, hits: 10, total: 10 }]);
    b.apply(ball(4));
    expect(b.rows(5000, here)).toMatchObject([{ id: 'b', left: 15, hits: 4 }]);
    b.apply(ball(0, true));
    expect(b.rows(5100, here)).toEqual([]);
});
it('ends with its time, and with its boss', () => {
    const b = createLightningBalls();
    b.apply(ball(10));
    b.apply(ball(10, false, 'c'));
    expect(b.rows(100, id => id === 'c')).toHaveLength(1);
    expect(b.rows(20_000, here)).toEqual([]);
});
