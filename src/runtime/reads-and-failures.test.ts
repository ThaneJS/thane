/**
 * What a read gives while a batch() or a notification is under way, and what goes on when a function of the app's
 * throws: a cleanup, an optimistic value, a linked signal's function.
 */
import { describe, expect, test } from 'bun:test';
import { action, __opt } from './action.js';
import { __ac } from './async-computed.js';
import { batch, computed, effect, linked, onCleanup, signal, untrack, __guarded } from './signal.js';
import type { Signal } from './types.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** What is thrown outside any call while `run` runs: the errors that are reported and stop nothing */
const reported = async (run: () => void | Promise<void>): Promise<string[]> => {
  const messages: string[] = [];
  const queue = globalThis.queueMicrotask;
  globalThis.queueMicrotask = (callback) =>
    queue(() => {
      try {
        callback();
      } catch (err) {
        messages.push((err as Error).message);
      }
    });
  try {
    await run();
    await settled();
  } finally {
    globalThis.queueMicrotask = queue;
  }
  return messages;
};

describe('a computed of a computed, in a batch', () => {
  const all = ['ant', 'ape', 'asp', 'bat', 'bee', 'boa'];

  test('two signals written, one of them read through another computed: what follows has the last value', () => {
    const letter = signal('a');
    const page = signal(1);
    const found = computed(() => all.filter((word) => word.startsWith(letter())));
    const rows = computed(() => found().slice((page() - 1) * 2, page() * 2));
    let text = '';
    const stop = effect(() => void (text = `page ${page()}: ${rows().join(' ')}`));
    expect(text).toBe('page 1: ant ape');
    batch(() => {
      page(2);
      letter('b');
    });
    expect(text).toBe('page 2: boa');
    expect(rows()).toEqual(['boa']);
    stop();
  });

  test('a write that is read and taken back: what read it is told', () => {
    const quantity = signal(1);
    const stock = signal(3);
    const total = computed(() => quantity());
    const enough = computed(() => total() <= stock());
    const followed: boolean[] = [];
    const stop = enough.subscribe((value) => followed.push(value), true);
    batch(() => {
      quantity(9);
      if (!enough()) quantity(1);
    });
    expect(enough()).toBe(true);
    expect(followed.at(-1) ?? true).toBe(true);
    stop();
  });

  test('a subscriber that comes while a change waits does not keep it from the others', () => {
    const source = signal(1);
    const double = computed(() => source() * 2);
    const first: number[] = [];
    double.subscribe((value) => first.push(value), true);
    const second: number[] = [];
    source.subscribe(() => void double.subscribe((value) => second.push(value)), true);
    source(2);
    expect(first).toEqual([4]);
    expect(second[0]).toBe(4);
  });

  test('a subscriber that disposes the computed: no other is called, and nothing is reported', async () => {
    const source = signal(1);
    const double = computed(() => source() * 2);
    const seen: string[] = [];
    double.subscribe(() => {
      seen.push('first');
      double.dispose();
    }, true);
    double.subscribe(() => seen.push('second'), true);
    expect(await reported(() => void source(2))).toEqual([]);
    expect(seen).toEqual(['first']);
  });

  test('random graphs: every computed, subscriber and effect ends with what its function gives', () => {
    // A small generator of its own, so that a failure comes back with the same seed
    const random = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed / 0x7fffffff);
    for (let seed = 1; seed <= 1500; seed++) {
      const next = random(seed);
      const pick = (n: number) => Math.floor(next() * n);
      const values = [0, 1, 2].map((n) => signal(n));
      type Node = { read: () => number; model: () => number };
      const nodes: Node[] = values.map((value) => ({ read: value, model: value }));
      const checks: (() => boolean)[] = [];
      const stops: (() => void)[] = [];
      for (let i = 0; i < 4; i++) {
        const a = nodes[pick(nodes.length)]!;
        const b = nodes[pick(nodes.length)]!;
        const modulo = 2 + pick(3);
        const of = (x: () => number, y: () => number) => (x() % 2 ? (x() + y()) % modulo : x() % modulo);
        const derived = computed(() => of(a.read, b.read));
        stops.push(derived.dispose);
        nodes.push({ read: derived, model: () => of(a.model, b.model) });
        checks.push(() => derived() === of(a.model, b.model));
        if (pick(2)) {
          let last = derived();
          stops.push(derived.subscribe((value) => (last = value), true));
          checks.push(() => last === of(a.model, b.model));
        }
      }
      const [x, y] = [nodes[pick(nodes.length)]!, nodes[pick(nodes.length)]!];
      let ran = NaN;
      stops.push(effect(() => void (ran = x.read() * 10 + y.read())));
      checks.push(() => ran === x.model() * 10 + y.model());
      for (let step = 0; step < 6; step++) {
        const write = () => {
          values[pick(3)]!(pick(5));
          if (pick(2)) nodes[pick(nodes.length)]!.read();
        };
        if (pick(2)) write();
        else {
          batch(() => {
            for (let n = 1 + pick(3); n--;) write();
          });
        }
        expect({ seed, step, right: checks.every((check) => check()) }).toEqual({ seed, step, right: true });
      }
      for (const stop of stops) stop();
    }
  });
});

describe('the function of a computed', () => {
  test('runs once for a change of what it reads, whatever else is written and however often it is read', () => {
    let runs = 0;
    const items = signal([1, 2]);
    const other = signal(0);
    const even = computed(() => {
      runs++;
      return items().filter((item) => item % 2 === 0);
    });
    even.subscribe(() => {}, true);
    const first = even();
    batch(() => {
      for (let write = 1; write < 4; write++) {
        other(write);
        expect(even()).toBe(first);
      }
    });
    expect(runs).toBe(1);

    batch(() => {
      items([2, 4]);
      expect(even()).toEqual([2, 4]);
      other(9);
      expect(even()).toEqual([2, 4]);
    });
    expect(runs).toBe(2);
  });

  test('does not run for a write that is taken back before anything reads it', () => {
    let runs = 0;
    const n = signal(1);
    const list = computed(() => {
      runs++;
      return [n()];
    });
    const seen: number[][] = [];
    list.subscribe((value) => seen.push(value), true);
    batch(() => {
      n(2);
      n(1);
    });
    expect(runs).toBe(1);
    expect(seen).toEqual([]);
  });

  test('what it reads in untrack() is of the time it ran, in a batch too', () => {
    const label = signal('Count');
    const count = signal(5);
    const other = signal(0);
    const display = computed(() => `${untrack(label)}: ${count()}`);
    label('Total');
    batch(() => {
      other(1);
      expect(display()).toBe('Count: 5');
    });
    count(6);
    expect(display()).toBe('Total: 6');
  });

  test('two that read each other in a circle end with an error, and do not hang', async () => {
    const flag = signal(false);
    const a: () => number = computed(() => (flag() ? b() : 0));
    const b = computed(() => a() + 1);
    b.subscribe(() => {}, true);
    const errors = await reported(() => void flag(true));
    expect(errors.length).toBeGreaterThan(0);
    expect(() => b()).toThrow(RangeError);
  });

  /**
   * Networks of signals, computeds (most make an array) and linked signals, written and read in batches, against a
   * plain model: a linked signal holds what was written to it until something under it is written after that.
   */
  test('random networks with linked signals: every one holds what the model says, and so does what follows it', () => {
    type Read = () => number | number[];
    interface Node {
      kind: 'signal' | 'computed' | 'linked';
      from: number[];
      read: Read;
      write?: (value: number) => void;
      /** In the model: what it holds, and what was under it when it was given that */
      value: number;
      under: string;
    }
    const plain = (value: number | number[]): number => (Array.isArray(value) ? value[0]! : value);
    const joined = (values: number[]): number => values.reduce((all, value) => (all * 31 + value) % 2147483629, 7);

    for (let seed = 1; seed <= 1500; seed++) {
      let state = seed * 7919;
      const pick = (count: number): number =>
        Math.floor(((state = (state * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * count) % count;
      // No two written values are the same, so that a change is one in the model as well
      let written = 0;
      const fresh = (): number => (++written * 15485863) % 2147483647;
      const nodes: Node[] = [];

      const stamp = (index: number): string => {
        const { kind, from } = nodes[index]!;
        return kind === 'computed' ? from.map(stamp).join() : String(want(index));
      };
      const under = ({ from }: Node): string => from.map(stamp).join('|');
      const want = (index: number): number => {
        const node = nodes[index]!;
        if (node.kind === 'computed') return joined(node.from.map(want));
        if (node.kind === 'linked' && under(node) !== node.under) {
          node.under = under(node);
          node.value = joined(node.from.map(want));
        }
        return node.value;
      };

      for (let count = 0; count < 3; count++) {
        const value = fresh();
        const source = signal(value);
        nodes.push({ kind: 'signal', from: [], read: source, write: source, value, under: '' });
      }
      for (let count = 3 + pick(5); count > 0; count--) {
        const from = [...new Set(Array.from({ length: 1 + pick(3) }, () => pick(nodes.length)))];
        const inArray = pick(5) < 3;
        const wrapped = (value: number): number | number[] => (inArray ? [value] : value);
        const run: Read = () => wrapped(joined(from.map((index) => plain(nodes[index]!.read()))));
        const node: Node = { kind: 'computed', from, read: run, value: 0, under: '' };
        if (pick(2)) {
          const value = linked(run);
          Object.assign(node, { kind: 'linked', read: value, write: (next: number) => value(wrapped(next)) });
          node.under = under(node);
          node.value = joined(from.map(want));
        } else node.read = computed(run);
        nodes.push(node);
      }
      const told: [index: number, last: () => number][] = [];
      for (let count = 0; count < 4; count++) {
        const index = pick(nodes.length);
        const { read } = nodes[index]!;
        let last = NaN;
        if (pick(2)) effect(() => void (last = plain(read())));
        else (read as Signal<number | number[]>).subscribe((value) => (last = plain(value)));
        told.push([index, () => last]);
      }

      const right = (index: number): boolean => plain(nodes[index]!.read()) === want(index);
      const writable = nodes.filter(({ write }) => write);
      for (let step = 0; step < 12; step++) {
        let inBatch = true;
        batch(() => {
          for (let count = 1 + pick(4); count > 0; count--) {
            if (pick(3) === 0) inBatch &&= right(pick(nodes.length));
            const node = writable[pick(writable.length)]!;
            // Written over what it holds by now: what changed before does not undo it
            if (node.kind === 'linked') node.under = under(node);
            node.value = fresh();
            node.write!(node.value);
          }
        });
        const after = nodes.every((_, index) => right(index));
        const followed = told.every(([index, last]) => last() === want(index));
        expect({ seed, step, inBatch, after, followed }).toEqual({
          seed,
          step,
          inBatch: true,
          after: true,
          followed: true,
        });
      }
    }
  });
});

describe('a cleanup that throws', () => {
  const failing = () => {
    throw new Error('chart is undefined');
  };

  test("is reported, and the effect's other cleanups, its next run and the other effects go on", async () => {
    const source = signal(0);
    const log: string[] = [];
    let stops: (() => void)[] = [];
    const messages = await reported(() => {
      stops = [
        effect(() => {
          source();
          onCleanup(failing);
          onCleanup(() => log.push('cleaned'));
        }),
        effect(() => void log.push(`second ${source()}`)),
      ];
      source(1);
      source(2);
    });
    expect(log).toEqual(['second 0', 'cleaned', 'second 1', 'cleaned', 'second 2']);
    expect(messages).toEqual(['chart is undefined', 'chart is undefined']);
    await reported(() => stops.forEach((stop) => stop()));
  });

  test('__guarded gives the error to the page, not to its caller', async () => {
    expect(await reported(() => __guarded(failing))).toEqual(['chart is undefined']);
  });
});

describe('loading()', () => {
  test('stays true when what loaded has another run asked for', async () => {
    // The page is past the last one: the effect sends it back as soon as it knows
    const page = signal(9);
    const answers: ((value: { page: number; pages: number }) => void)[] = [];
    const list = __ac<{ page: number; pages: number }>((run) => async () => {
      const asked = page();
      run.a(await run.p(new Promise<void>((resolve) => answers.push(() => resolve()))));
      return run.p({ page: asked, pages: 3 });
    });
    const loading: boolean[] = [];
    list.loading.subscribe((value) => loading.push(value));
    const stop = effect(() => {
      const loaded = list();
      if (loaded && page() > loaded.pages) page(loaded.pages);
    });
    const load = list.load();
    answers.shift()!({ page: 9, pages: 3 });
    await settled();
    expect(list.loading()).toBe(true);
    answers.shift()!({ page: 3, pages: 3 });
    await settled();
    expect(list.loading()).toBe(false);
    expect(loading).toEqual([true, false]);
    // A load() gives the value of the run that ended the loading
    expect(await load).toEqual({ page: 3, pages: 3 });
    stop();
  });
});

describe('an optimistic function that no longer fits what is under it', () => {
  type Row = { id: number; title: string };
  const ready = async (rows: Row[]) => {
    const list = __ac<Row[]>(() => async () => rows);
    list();
    await settled();
    return list;
  };

  test('is reported; the action it is under fails as it did, and is over', async () => {
    const list = await ready([{ id: 1, title: 'one' }]);
    let fail!: (error: Error) => void;
    const add = action(async () => {
      const o = __opt();
      o(list, (rows) => [...rows, { id: 7, title: 'new' }]);
      await new Promise((_, reject) => (fail = reject));
    });
    let done!: () => void;
    const edit = action(async () => {
      const o = __opt();
      o(list, (rows) =>
        rows.some((row) => row.id === 7)
          ? rows.map((row) => (row.id === 7 ? { ...row, title: 'newer' } : row))
          : failing(),
      );
      await new Promise<void>((resolve) => (done = resolve));
    });
    const failing = (): never => {
      throw new Error('no row 7');
    };
    const adding = add();
    const editing = edit();
    expect(list()!.map((row) => row.title)).toEqual(['one', 'newer']);
    const messages = await reported(async () => {
      fail(new Error('declined'));
      expect(await adding).toBe(false);
    });
    expect(messages).toEqual(['no row 7']);
    expect(add.pending()).toBe(false);
    expect(add.error()?.message).toBe('declined');
    expect(list()!.map((row) => row.title)).toEqual(['one']);
    await reported(async () => {
      done();
      await editing;
    });
  });

  test("one that throws as it is given is its action's failure", async () => {
    const list = await ready([{ id: 1, title: 'one' }]);
    const edit = action(async () => {
      const o = __opt();
      o(list, () => {
        throw new Error('no such row');
      });
    });
    expect(await edit()).toBe(false);
    expect(edit.error()?.message).toBe('no such row');
    expect(list()!.map((row) => row.title)).toEqual(['one']);
  });
});

describe('a linked signal whose function throws', () => {
  test('follows what the function had read by then', async () => {
    const on = signal(false);
    const items = signal<{ id: string }[]>([]);
    const selected = linked(() => (on() ? items()[0]!.id : 'none'));
    const messages = await reported(() => void on(true));
    expect(messages).toHaveLength(1);
    expect(selected()).toBe('none');
    items([{ id: 'x' }]);
    expect(selected()).toBe('x');
    selected.dispose();
  });

  test('a function that catches the error of a computed it reads gives its own value', () => {
    const text = signal('{}');
    const parsed = computed(() => JSON.parse(text()) as { name?: string });
    const name = linked(() => {
      try {
        return parsed().name ?? 'none';
      } catch {
        return 'unreadable';
      }
    });
    text('{');
    expect(name()).toBe('unreadable');
    text('{"name":"Ada"}');
    expect(name()).toBe('Ada');
    name.dispose();
  });
});
