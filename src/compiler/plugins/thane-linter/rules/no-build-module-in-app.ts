/**
 * THANE439 — no-build-module-in-app
 *
 * `thane/build` is for the app's build file, `src/build.ts`, and `thane/check` for a tool: both run in Bun on the
 * machine that builds. A module that the app itself reaches runs in a browser, which has no folder to read files from:
 *
 *   // src/build.ts
 *   import { defineBuild, filesIn } from 'thane/build';       // ✅
 *
 *   // src/pages/Docs.ts
 *   import { filesIn } from 'thane/build';                    // ❌ THANE439
 */

import * as ts from 'typescript/ast';
import { ErrorCode } from '../../../errors.js';
import { lazyImportOf } from '../../../utils/module-graph.js';
import { lintRule } from './lint-utils.js';

/** The entries of Thane that work on the machine that builds, each with what an app does in place of importing it */
export const BUILD_MODULES: Readonly<Record<string, string>> = {
  'thane/build':
    'Import it in `src/build.ts` only, which writes what a page needs into its `files`, and `fetch()` that file in the page.',
  'thane/check':
    'Check the code in `src/build.ts` or in a script, write what it says into a file, and `fetch()` that file in the page.',
};

/** The module an import or a re-export names, but for one of types alone, which leaves nothing in the app */
const importedValue = (node: ts.Node): string | undefined => {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    const named = clause?.namedBindings;
    const onlyTypes =
      clause?.phaseModifier === ts.SyntaxKind.TypeKeyword ||
      (!!named && !clause!.name && ts.isNamedImports(named) && named.elements.every((element) => element.isTypeOnly));
    return !onlyTypes && ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : undefined;
  }
  if (ts.isExportDeclaration(node)) {
    const specifier = node.moduleSpecifier;
    return !node.isTypeOnly && specifier && ts.isStringLiteral(specifier) ? specifier.text : undefined;
  }
  return lazyImportOf(node);
};

export const noBuildModuleInApp = lintRule(ErrorCode.NO_BUILD_MODULE_IN_APP, 'error', ({ sourceFile, report }) => {
  const visit = (node: ts.Node): void => {
    const name = importedValue(node);
    const fix = name !== undefined && Object.hasOwn(BUILD_MODULES, name) ? BUILD_MODULES[name] : undefined;
    if (fix) {
      report(
        node,
        `This module is part of the app, which runs in a browser, and \`${name}\` works on the machine that builds.`,
        fix,
      );
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
});
