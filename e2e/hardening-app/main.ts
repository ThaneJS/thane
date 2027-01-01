/**
 * Hardening app: one probe component per defect found by probing the compiler and runtime.
 *
 * `/?probe=<id>` mounts that one probe into #app, so every test sees only its own component, styles
 * and errors. `&manual=1` skips the mount, for tests that measure state before mounting and call
 * `window.__mountProbe()` themselves. `&target=body` mounts into document.body instead of #app. A mount
 * that throws is recorded in `window.__mountErrors`.
 */
import { mount, type Component } from 'thane';
import { HardeningAttributeLeftOut } from './probes/AttributeLeftOut.js';
import { HardeningBackslashEscape } from './probes/BackslashEscape.js';
import { HardeningBodyMount } from './probes/BodyMount.js';
import { HardeningBranchPositions } from './probes/BranchPositions.js';
import { HardeningChildHosts } from './probes/ChildHosts.js';
import { HardeningChildSameId } from './probes/ChildSameId.js';
import { HardeningComponentRowTemplate } from './probes/ComponentRowTemplate.js';
import { HardeningComponentRowsInWhen } from './probes/ComponentRowsInWhen.js';
import { HardeningComputedShownLate } from './probes/ComputedShownLate.js';
import { HardeningComputedThrows } from './probes/ComputedThrows.js';
import { HardeningControlFlow } from './probes/ControlFlow.js';
import { HardeningCssCommentQuote } from './probes/CssCommentQuote.js';
import { HardeningCssNamespace } from './probes/CssNamespace.js';
import { HardeningDestroyRows } from './probes/DestroyRows.js';
import { HardeningDuplicateIds } from './probes/DuplicateIds.js';
import { HardeningEmptyIdEvent } from './probes/EmptyIdEvent.js';
import { HardeningFirstValues } from './probes/FirstValues.js';
import { HardeningForeignContent } from './probes/ForeignContent.js';
import { HardeningMarkupText } from './probes/MarkupText.js';
import { HardeningReturnedShapes } from './probes/ReturnedShapes.js';
import { HardeningTemplateCode } from './probes/TemplateCode.js';
import { HardeningWhenChain } from './probes/WhenChain.js';
import { HardeningFragments } from './probes/Fragments.js';
import { HardeningHeldFirstValues } from './probes/HeldFirstValues.js';
import { HardeningHelperCalls } from './probes/HelperCalls.js';
import { HardeningHelperReturn } from './probes/HelperReturn.js';
import { HardeningHiddenRows } from './probes/HiddenRows.js';
import { HardeningHiddenTextBranch } from './probes/HiddenTextBranch.js';
import { HardeningHostCompound } from './probes/HostCompound.js';
import { HardeningHostContext } from './probes/HostContext.js';
import { HardeningHyphenatedTag } from './probes/HyphenatedTag.js';
import { HardeningImportedFragments } from './probes/ImportedFragments.js';
import { HardeningIndexChildProps } from './probes/IndexChildProps.js';
import { HardeningLinkedField } from './probes/LinkedField.js';
import { HardeningLiteralInText } from './probes/LiteralInText.js';
import { HardeningLiveProps } from './probes/LiveProps.js';
import { HardeningMultiRootBranch } from './probes/MultiRootBranch.js';
import { HardeningNestedListRowRoot } from './probes/NestedListRowRoot.js';
import { HardeningNestedLists } from './probes/NestedLists.js';
import { HardeningNestedRowEvent } from './probes/NestedRowEvent.js';
import { HardeningNestedRowWhen } from './probes/NestedRowWhen.js';
import { HardeningNestedWhenElseChild } from './probes/NestedWhenElseChild.js';
import { HardeningNarrowing } from './probes/Narrowing.js';
import { HardeningPreWhitespace } from './probes/PreWhitespace.js';
import { HardeningQuotesInAttrs } from './probes/QuotesInAttrs.js';
import { HardeningRebuiltMarkup } from './probes/RebuiltMarkup.js';
import { HardeningReorderBeforeAnchor } from './probes/ReorderBeforeAnchor.js';
import { HardeningRootList } from './probes/RootList.js';
import { HardeningRowChildAfterWhen } from './probes/RowChildAfterWhen.js';
import { HardeningRowChildInWhen } from './probes/RowChildInWhen.js';
import { HardeningRowChildProps } from './probes/RowChildProps.js';
import { HardeningRowClosures } from './probes/RowClosures.js';
import { HardeningEventModifiers } from './probes/EventModifiers.js';
import { HardeningRowEvents } from './probes/RowEvents.js';
import { HardeningOwnership } from './probes/Ownership.js';
import { HardeningElementRefs } from './probes/ElementRefs.js';
import { HardeningSlots, HardeningSoleCalls } from './probes/Slots.js';
import { HardeningBindAndClass } from './probes/BindAndClass.js';
import { HardeningRowSignalAttributes } from './probes/RowSignalAttributes.js';
import { HardeningRowDirectives } from './probes/RowDirectives.js';
import { HardeningRowMethodCall } from './probes/RowMethodCall.js';
import { HardeningRowTextSpace } from './probes/RowTextSpace.js';
import { HardeningRowWhenAttribute } from './probes/RowWhenAttribute.js';
import { HardeningRowWhenChild } from './probes/RowWhenChild.js';
import { HardeningRowWhenElseEvent } from './probes/RowWhenElseEvent.js';
import { HardeningRowWhenRepeat } from './probes/RowWhenRepeat.js';
import { HardeningRowConstants } from './probes/RowConstants.js';
import { HardeningRowWhenComputed } from './probes/RowWhenComputed.js';
import { HardeningRowWhenSignal } from './probes/RowWhenSignal.js';
import { HardeningSelectOptions } from './probes/SelectOptions.js';
import { HardeningSeveralComponents } from './probes/SeveralComponents.js';
import { HardeningSignalItemBindings } from './probes/SignalItemBindings.js';
import { HardeningSignalRows } from './probes/SignalRows.js';
import { HardeningSignalsByType } from './probes/SignalsByType.js';
import { HardeningStaticSibling } from './probes/StaticSibling.js';
import { HardeningTrackedBindings } from './probes/TrackedBindings.js';
import { HardeningTrackedThrows } from './probes/TrackedThrows.js';
import { HardeningTextNextToElements } from './probes/TextNextToElements.js';
import { HardeningTextPositions } from './probes/TextPositions.js';
import { HardeningTopLevelBranches } from './probes/TopLevelBranches.js';
import { HardeningWriteInComputed, HardeningWriteInComputedLater } from './probes/WriteInComputed.js';

const probes: Record<string, Component<any>> = {
  backslashEscape: HardeningBackslashEscape,
  bodyMount: HardeningBodyMount,
  branchPositions: HardeningBranchPositions,
  childHosts: HardeningChildHosts,
  childSameId: HardeningChildSameId,
  componentRowTemplate: HardeningComponentRowTemplate,
  componentRowsInWhen: HardeningComponentRowsInWhen,
  computedShownLate: HardeningComputedShownLate,
  computedThrows: HardeningComputedThrows,
  controlFlow: HardeningControlFlow,
  cssCommentQuote: HardeningCssCommentQuote,
  cssNamespace: HardeningCssNamespace,
  destroyRows: HardeningDestroyRows,
  duplicateIds: HardeningDuplicateIds,
  emptyIdEvent: HardeningEmptyIdEvent,
  firstValues: HardeningFirstValues,
  attributeLeftOut: HardeningAttributeLeftOut,
  foreignContent: HardeningForeignContent,
  markupText: HardeningMarkupText,
  returnedShapes: HardeningReturnedShapes,
  templateCode: HardeningTemplateCode,
  whenChain: HardeningWhenChain,
  fragments: HardeningFragments,
  heldFirstValues: HardeningHeldFirstValues,
  helperCalls: HardeningHelperCalls,
  helperReturn: HardeningHelperReturn,
  hiddenRows: HardeningHiddenRows,
  hiddenTextBranch: HardeningHiddenTextBranch,
  hostCompound: HardeningHostCompound,
  hostContext: HardeningHostContext,
  hyphenatedTag: HardeningHyphenatedTag,
  importedFragments: HardeningImportedFragments,
  indexChildProps: HardeningIndexChildProps,
  linkedField: HardeningLinkedField,
  literalInText: HardeningLiteralInText,
  liveProps: HardeningLiveProps,
  multiRootBranch: HardeningMultiRootBranch,
  nestedListRowRoot: HardeningNestedListRowRoot,
  nestedLists: HardeningNestedLists,
  nestedRowEvent: HardeningNestedRowEvent,
  nestedRowWhen: HardeningNestedRowWhen,
  nestedWhenElseChild: HardeningNestedWhenElseChild,
  narrowing: HardeningNarrowing,
  preWhitespace: HardeningPreWhitespace,
  quotesInAttrs: HardeningQuotesInAttrs,
  rebuiltMarkup: HardeningRebuiltMarkup,
  reorderBeforeAnchor: HardeningReorderBeforeAnchor,
  rootList: HardeningRootList,
  rowChildAfterWhen: HardeningRowChildAfterWhen,
  rowChildInWhen: HardeningRowChildInWhen,
  rowChildProps: HardeningRowChildProps,
  rowClosures: HardeningRowClosures,
  eventModifiers: HardeningEventModifiers,
  rowEvents: HardeningRowEvents,
  ownership: HardeningOwnership,
  elementRefs: HardeningElementRefs,
  slots: HardeningSlots,
  soleCalls: HardeningSoleCalls,
  bindAndClass: HardeningBindAndClass,
  rowSignalAttributes: HardeningRowSignalAttributes,
  rowDirectives: HardeningRowDirectives,
  rowMethodCall: HardeningRowMethodCall,
  rowTextSpace: HardeningRowTextSpace,
  rowWhenAttribute: HardeningRowWhenAttribute,
  rowWhenChild: HardeningRowWhenChild,
  rowWhenElseEvent: HardeningRowWhenElseEvent,
  rowWhenRepeat: HardeningRowWhenRepeat,
  rowConstants: HardeningRowConstants,
  rowWhenComputed: HardeningRowWhenComputed,
  rowWhenSignal: HardeningRowWhenSignal,
  selectOptions: HardeningSelectOptions,
  severalComponents: HardeningSeveralComponents,
  signalItemBindings: HardeningSignalItemBindings,
  signalRows: HardeningSignalRows,
  signalsByType: HardeningSignalsByType,
  staticSibling: HardeningStaticSibling,
  trackedBindings: HardeningTrackedBindings,
  trackedThrows: HardeningTrackedThrows,
  textNextToElements: HardeningTextNextToElements,
  textPositions: HardeningTextPositions,
  topLevelBranches: HardeningTopLevelBranches,
  writeInComputed: HardeningWriteInComputed,
  writeInComputedLater: HardeningWriteInComputedLater,
};

const win = window as any;
const params = new URLSearchParams(location.search);
const probeId = params.get('probe') ?? '';
win.__mountErrors = [];

win.__mountProbe = (): boolean => {
  const component = probes[probeId];
  // `&target=body` mounts into document.body, after the nodes the page already has
  const target = params.get('target') === 'body' ? document.body : document.getElementById('app');
  if (!component || !target) {
    win.__mountErrors.push(`unknown probe "${probeId}"`);
    return false;
  }
  try {
    win.__handle = mount(component, { target });
    return true;
  } catch (error) {
    win.__mountErrors.push(String(error));
    return false;
  }
};

if (params.get('manual') !== '1') win.__mountProbe();
win.__ready = true;
