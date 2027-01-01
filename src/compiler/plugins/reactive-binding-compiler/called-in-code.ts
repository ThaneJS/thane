/**
 * THANE403 for a child component, a `when()` or a `repeat()` that is called in code. Each is compiled where a template
 * takes it, and is no function that runs: a component called in code stops the page with "Card is not a function".
 *
 *   ${Card({ n: 1 })}                                      // ✅ a whole `${…}`
 *   ${when(open(), Card({ n: 1 }))}                        // ✅ a branch, and the states of an async computed
 *   ${repeat(items(), (item) => Card({ item }))}           // ✅ a row
 *   ${Panel({ body: Card({ n: 1 }) })}                     // ✅ a slot
 *
 *   const card = Card({ n: 1 });                           // ❌ nothing mounts it
 *   ${Panel({ body: open() ? Card({ n: 1 }) : Empty() })}  // ❌ ${Panel({ body: when(open(), Card({ n: 1 }), Empty()) })}
 *   ${Panel({ body: repeat(items(), row) })}               // ❌ a list goes in a template: html`<ul>${repeat(…)}</ul>`
 *
 * A call in the content of a template that is not one of these forms has an error of its own, which says what to write
 * for it (THANE404 for a ternary, THANE014 for a branch), so this is read once a file has no other.
 */

import * as ts from 'typescript/ast';
import { ErrorCode, TemplateError, snippet } from '../../errors.js';
import { isFunctionCall, isHtmlTemplate, wrapped } from '../../utils/ast-utils.js';
import { FN } from '../../utils/constants.js';
import { declarationOf, importedFrom } from '../../utils/scope.js';
import type { FileCompilation } from './types.js';

const isDirective = (node: ts.Node): node is ts.CallExpression =>
  isFunctionCall(node, FN.WHEN) || isFunctionCall(node, FN.REPEAT);

/** The errors for the components and directives that `file` calls in code */
export const calledInCode = ({ sourceFile, names }: FileCompilation): TemplateError[] => {
  const isComponent = (node: ts.Node): node is ts.CallExpression =>
    ts.isCallExpression(node) && ts.isIdentifier(node.expression) && names.components.has(node.expression.text);

  /** Whether a template takes what `call` gives, where it is written */
  const isTaken = (call: ts.CallExpression): boolean => {
    const node = wrapped(call);
    const { parent } = node;
    if (ts.isTemplateSpan(parent)) return isHtmlTemplate(parent.parent.parent);
    // A list is a whole `${…}` of a template, and nothing else takes one
    if (isFunctionCall(call, FN.REPEAT)) return false;
    // A branch, and the body of the function that is one or that gives a row
    if (isDirective(parent)) return parent.arguments.indexOf(node) > 0;
    if (ts.isArrowFunction(parent)) return isDirective(parent.parent);
    // A state of an async computed, and a slot of a child
    if (!ts.isPropertyAssignment(parent) || !ts.isObjectLiteralExpression(parent.parent)) return false;
    const taker = wrapped(parent.parent).parent;
    return isDirective(taker) || isComponent(taker);
  };

  const errors: TemplateError[] = [];
  const visit = (node: ts.Node): void => {
    const component = isComponent(node);
    if (component || isDirective(node)) {
      const by = declarationOf(node.expression as ts.Identifier);
      // A function of the app's own may have a directive's name
      const isOwn = !component && by !== undefined && importedFrom(by) !== 'thane';
      if (!isOwn && !isTaken(node)) {
        const list = isFunctionCall(node, FN.REPEAT);
        errors.push(
          new TemplateError(
            ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES,
            `\`${snippet(node.getText())}\` is called in code, and a ${component ? 'component' : 'directive'} is compiled only where a template takes it: nothing would show.`,
            list
              ? 'Write it as a whole `${…}` of a template: `html`<ul>${repeat(items(), (item) => html`<li>${item.name}</li>`)}</ul>``.'
              : 'Write it in the template: a whole `${…}`, a `when()` branch, a slot, or a component as a row. `when(open(), A, B)` picks one of two.',
          ).at(node.getStart()),
        );
      }
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return errors;
};
