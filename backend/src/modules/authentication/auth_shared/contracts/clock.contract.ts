/** Time source, injectable so expiry rules are testable. */
export interface Clock {
  now(): Date;
}

export const CLOCK = Symbol('CLOCK');
