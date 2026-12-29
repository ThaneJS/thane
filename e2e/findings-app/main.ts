/**
 * Findings app: one probe component per reactivity finding, each written the way a developer would write it.
 *
 * `/?probe=<id>` mounts that one probe into #app, so every test sees only its own component and errors. A mount
 * that throws is recorded in `window.__mountErrors`, and the text of the page as the mount left it in
 * `window.__atMount`. The spec (tests/findings.spec.ts) asserts the correct behaviour for each; a finding that
 * is still open is marked there as an expected failure.
 */
import { mount, type Component } from 'thane';
import { Finding1 } from './probes/Finding1.js';
import { Finding2Local } from './probes/Finding2Local.js';
import { Finding2Store } from './probes/Finding2Store.js';
import { Finding3Multiply } from './probes/Finding3Multiply.js';
import { Finding3Ternary } from './probes/Finding3Ternary.js';
import { Finding4 } from './probes/Finding4.js';
import { Finding5 } from './probes/Finding5.js';
import { Finding6 } from './probes/Finding6.js';
import { Finding7 } from './probes/Finding7.js';
import { Finding9 } from './probes/Finding9.js';
import { Finding10 } from './probes/Finding10.js';
import { FindingsListOfFunction } from './probes/ListOfFunction.js';
import { FindingsListFillsInPlace } from './probes/ListFillsInPlace.js';
import { FindingsBranchOfLoad } from './probes/BranchOfLoad.js';
import { FindingsKeyedList } from './probes/KeyedList.js';
import { AsyncComputedProbe } from './probes/AsyncComputed.js';
import { WhenStates } from './probes/WhenStates.js';
import { ActionsProbe } from './probes/Actions.js';
import { FailureShownLate } from './probes/FailureShownLate.js';
import { FindingsRowMounts } from './probes/RowMounts.js';
import { FindingsClassNamedLikeComponent } from './probes/ClassNamedLikeComponent.js';
import { FindingsComponentRowElement, FindingsNamedLikeElements } from './probes/NamedLikeElements.js';
import { FindingsOptionalFunctionProp } from './probes/OptionalFunctionProp.js';

const probes: Record<string, Component<any>> = {
  finding1: Finding1,
  finding2Local: Finding2Local,
  finding2Store: Finding2Store,
  finding3Multiply: Finding3Multiply,
  finding3Ternary: Finding3Ternary,
  finding4: Finding4,
  finding5: Finding5,
  finding6: Finding6,
  finding7: Finding7,
  finding9: Finding9,
  finding10: Finding10,
  listOfFunction: FindingsListOfFunction,
  listFillsInPlace: FindingsListFillsInPlace,
  branchOfLoad: FindingsBranchOfLoad,
  keyedList: FindingsKeyedList,
  asyncComputed: AsyncComputedProbe,
  whenStates: WhenStates,
  actions: ActionsProbe,
  failureShownLate: FailureShownLate,
  rowMounts: FindingsRowMounts,
  namedLikeElements: FindingsNamedLikeElements,
  componentRowElement: FindingsComponentRowElement,
  classNamedLikeComponent: FindingsClassNamedLikeComponent,
  optionalFunctionProp: FindingsOptionalFunctionProp,
};

const win = window as any;
const probeId = new URLSearchParams(location.search).get('probe') ?? '';
win.__mountErrors = [];

const component = probes[probeId];
const target = document.getElementById('app');
if (!component || !target) {
  win.__mountErrors.push(`unknown probe "${probeId}"`);
} else {
  try {
    win.__handle = mount(component, { target });
    win.__atMount = target.textContent;
  } catch (error) {
    win.__mountErrors.push(String(error));
  }
}
win.__ready = true;
