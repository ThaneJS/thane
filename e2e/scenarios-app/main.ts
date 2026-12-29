/**
 * Scenarios app: the programs that ReactiveScript's checker refuses and that Thane's build accepts, each ported
 * to Thane (docs/benchmarks/reactivescript-scenarios.md). The ports the build refuses are the fixtures of
 * src/compiler/testing/reactivescript-scenarios, which also checks that every port here builds with nothing
 * reported.
 *
 * `/?port=<id>` mounts that one port into #app. A mount that throws is recorded in `window.__mountErrors`. The
 * spec (tests/scenarios.spec.ts) drives each port as its scenario's frames do and asserts the correct behaviour;
 * a port that misbehaves is marked there as an expected failure.
 */
import { mount, type Component } from 'thane';
import { Await1V1 } from './ports/Await1V1.js';
import { Check1V11 } from './ports/Check1V11.js';
import { Check1V12 } from './ports/Check1V12.js';
import { Check2V1 } from './ports/Check2V1.js';
import { Check2V2 } from './ports/Check2V2.js';
import { Core1V2 } from './ports/Core1V2.js';
import { Fail1V1 } from './ports/Fail1V1.js';
import { Fail1V2 } from './ports/Fail1V2.js';
import { Fail2V3 } from './ports/Fail2V3.js';
import { Fail2V4 } from './ports/Fail2V4.js';
import { Infer5V1 } from './ports/Infer5V1.js';
import { Infer5V2 } from './ports/Infer5V2.js';
import { Infer5V3 } from './ports/Infer5V3.js';
import { Infer8V1 } from './ports/Infer8V1.js';
import { Infer8V2 } from './ports/Infer8V2.js';
import { Infer8V3 } from './ports/Infer8V3.js';
import { Region6V2 } from './ports/Region6V2.js';
import { Store3V1 } from './ports/Store3V1.js';
import { Surface1V1 } from './ports/Surface1V1.js';

const ports: Record<string, Component<any>> = {
  Await1V1: Await1V1,
  Check1V11: Check1V11,
  Check1V12: Check1V12,
  Check2V1: Check2V1,
  Check2V2: Check2V2,
  Core1V2: Core1V2,
  Fail1V1: Fail1V1,
  Fail1V2: Fail1V2,
  Fail2V3: Fail2V3,
  Fail2V4: Fail2V4,
  Infer5V1: Infer5V1,
  Infer5V2: Infer5V2,
  Infer5V3: Infer5V3,
  Infer8V1: Infer8V1,
  Infer8V2: Infer8V2,
  Infer8V3: Infer8V3,
  Region6V2: Region6V2,
  Store3V1: Store3V1,
  Surface1V1: Surface1V1,
};

const win = window as any;
const id = new URLSearchParams(location.search).get('port') ?? '';
win.__mountErrors = [];

const component = ports[id];
const target = document.getElementById('app');
if (!component || !target) {
  win.__mountErrors.push(`unknown port "${id}"`);
} else {
  try {
    mount(component, { target });
  } catch (error) {
    win.__mountErrors.push(String(error));
  }
}
win.__ready = true;
