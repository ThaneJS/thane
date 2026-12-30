/** THANE439 (no-build-module-in-app): what an app's build file imports, in a module that runs in a browser */
import { describe, expect, test } from 'bun:test';
import { parse } from '../../typescript.js';
import { runCheck } from '../../cli/check.js';
import { createTempProject, createTestBuildConfig, removeTempProject } from '../../testing/build-project.js';
import { noBuildModuleInApp } from './rules/no-build-module-in-app.js';

const places = (source: string): string[] =>
  noBuildModuleInApp
    .check(parse('src/page.ts', source), 'src/page.ts')
    .map(({ code, location }) => `${code} ${location!.line}:${location!.column}`);

describe('THANE439: thane/build in the app', () => {
  test.each([
    "import { filesIn } from 'thane/build';",
    "import * as build from 'thane/build';",
    "import 'thane/build';",
    "import { checkFiles } from 'thane/check';",
    "import { type TextFile, filesIn } from 'thane/build';",
    "export { filesIn } from 'thane/build';",
    "const { filesIn } = await import('thane/build');",
  ])('%s is reported', (source) => {
    expect(places(source)).toHaveLength(1);
    expect(places(source)[0]).toStartWith('THANE439 1:');
  });

  test.each([
    "import type { TextFile } from 'thane/build';",
    "import { type TextFile } from 'thane/build';",
    "export type { TextFile } from 'thane/build';",
    "import { html } from 'thane';\nconst text = 'thane/build';",
  ])('%s is fine', (source) => {
    expect(places(source)).toEqual([]);
  });

  test('a check reports it in a module the app reaches, and not in the build file', async () => {
    const project = await createTempProject("import { news } from './news.js';\nconsole.log(news);", {
      'src/news.ts': "import { filesIn } from 'thane/build';\nexport const news = filesIn('content/*.md');",
      'src/build.ts': "import { defineBuild } from 'thane/build';\nexport default defineBuild({});",
    });
    try {
      const found = await runCheck(createTestBuildConfig(project));
      expect(found.map(({ code, file, line }) => `${code} ${file?.split('/').slice(-2).join('/')}:${line}`)).toEqual([
        'THANE439 src/news.ts:1',
      ]);
    } finally {
      await removeTempProject(project);
    }
  }, 30_000);
});
