import { expect, it } from 'vitest';
import type { eventLightningBall } from '@/protocols';
import { createLightningBalls } from './lightningBall';

const ball = (Energy: number, Gone?: boolean, Id = 'b'): eventLightningBall => ({ EventId: 49, At: 0, Id, EndMs: 20_000, Energy, Gone });
const here = () => false;

it('shows the time and energy left until it bursts', () => {
    const b = createLightningBalls();
    b.apply(ball(1));
    expect(b.rows(100, here)).toEqual([{ id: 'b', left: 19.9, energy: 1 }]);
    b.apply(ball(0.4));
    expect(b.rows(5000, here)).toMatchObject([{ id: 'b', left: 15, energy: 0.4 }]);
    b.apply(ball(0, true));
    expect(b.rows(5100, here)).toEqual([]);
});
it('ends with its time, and with its boss', () => {
    const b = createLightningBalls();
    b.apply(ball(1));
    b.apply(ball(1, false, 'c'));
    expect(b.rows(100, id => id === 'c')).toHaveLength(1);
    expect(b.rows(20_000, here)).toEqual([]);
});
