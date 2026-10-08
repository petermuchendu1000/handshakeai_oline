import { addSeconds, instant, type Clock, type IdGenerator, type Instant, type RandomSource, type Uuid, uuidV7FromParts, toEpochMs } from '@pantheons/kernel';
import { seededRandom } from '../random';

/** A clock tests move by hand. */
export class FakeClock implements Clock {
  #now: Instant;

  constructor(start: string = '2026-10-16T09:00:00.000Z') {
    this.#now = instant(start);
  }

  now(): Instant {
    return this.#now;
  }

  set(at: string): void {
    this.#now = instant(at);
  }

  advanceSeconds(seconds: number): Instant {
    this.#now = addSeconds(this.#now, seconds);
    return this.#now;
  }
}

/** Deterministic UUIDv7 IDs: time from the clock, randomness from a seed; strictly increasing within a millisecond. */
export class SeededIdGenerator implements IdGenerator {
  readonly #clock: Clock;
  readonly #random: RandomSource;
  #counter = 0;

  constructor(clock: Clock, seed = 1) {
    this.#clock = clock;
    this.#random = seededRandom(seed);
  }

  newId(): Uuid {
    this.#counter += 1;
    const random = this.#random.bytes(10);
    random[0] = (this.#counter >> 8) & 0x0f;
    random[1] = this.#counter & 0xff;
    return uuidV7FromParts(toEpochMs(this.#clock.now()), random);
  }
}
