import type { Clock } from '../contracts/clock.contract';

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
