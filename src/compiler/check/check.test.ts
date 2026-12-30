/** `checkFiles()` of `thane/check`: code that is in no project, checked as an app is. */
import { describe, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { checkFiles } from './index.js';

const COUNTER = `import { defineComponent, html, signal } from 'thane';
export const Counter = defineComponent(() => {
  const count = signal(0);
  return html\`<button @click=\${() => count(count() + 1)}>\${count()}</button>\`;
});
`;
const MAIN = `import { mount } from 'thane';
import { Counter } from './Counter.js';
mount(Counter);
`;

describe('checkFiles', () => {
  test('says nothing of code that is right, and prints nothing', async () => {
    const printed = (['log', 'info', 'warn', 'error'] as const).map((name) =>
      spyOn(console, name).mockImplementation(() => undefined),
    );
    try {
      expect(await checkFiles({ 'src/main.ts': MAIN, 'src/Counter.ts': COUNTER })).toEqual([]);
      expect(printed.flatMap(({ mock }) => mock.calls)).toEqual([]);
    } finally {
      for (const one of printed) one.mockRestore();
    }
  }, 60_000);

  test('gives what `thane check --json` does, with the files named as they were given', async () => {
    const found = await checkFiles({
      'src/main.ts': MAIN,
      'src/Counter.ts': COUNTER.replace('>${count()}<', '>${doubled}<').replace(
        'signal(0);',
        "signal(0);\n  const doubled = count() * 2;\n  const wrong: number = 'a';",
      ),
    });
    expect(found.map(({ code, severity, file, line }) => [code, severity, file, line])).toEqual([
      ['TS2322', 'error', 'src/Counter.ts', 5],
      ['TS6133', 'error', 'src/Counter.ts', 5],
      ['THANE417', 'error', 'src/Counter.ts', 6],
    ]);
    const [rule] = found.filter(({ code }) => code === 'THANE417');
    expect(rule!.fix).toContain('computed');
    expect(rule!.docs).toContain('thane417');
  }, 60_000);

  test('checks many examples at once, each by its own name', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 40; i++) {
      files[`src/${i}/Counter.ts`] = i === 7 ? COUNTER.replace('count(count() + 1)', 'cuont(1)') : COUNTER;
    }
    const found = await checkFiles(files, { entries: Object.keys(files) });
    expect(found.map(({ file, line }) => [file, line])).toEqual([['src/7/Counter.ts', 4]]);

    // Two of one name in one of them are what they are in an app
    const both = {
      'src/7/Counter.ts': COUNTER,
      'src/7/main.ts': `import './Counter.js';\nimport '../8/Counter.js';\n`,
    };
    const clash = await checkFiles({ ...files, ...both }, { entries: [...Object.keys(files), 'src/7/main.ts'] });
    expect(clash.map(({ code }) => code)).toEqual(['THANE013']);
  }, 60_000);

  test('leaves nothing behind', async () => {
    const before = process.cwd();
    const project = mkdtempSync('.tmp-thane-');
    process.chdir(project);
    try {
      // Nor does it know the components of the project it runs in
      writeFileSync('TodoItem.ts', COUNTER.replace('Counter', 'TodoItem'));
      const placed = COUNTER.replace('<button', '<todo-item></todo-item><button');
      expect(await checkFiles({ 'src/main.ts': MAIN, 'src/Counter.ts': placed })).toEqual([]);
      expect(readdirSync('.thane')).toEqual([]);
    } finally {
      process.chdir(before);
      rmSync(project, { recursive: true });
    }
  }, 60_000);

  test('two that are started together stay apart', async () => {
    const [right, wrong] = await Promise.all([
      checkFiles({ 'src/main.ts': MAIN, 'src/Counter.ts': COUNTER }),
      checkFiles({ 'src/main.ts': MAIN, 'src/Counter.ts': COUNTER.replace('signal(0)', 'signl(0)') }),
    ]);
    expect(right).toEqual([]);
    expect(wrong!.map(({ code }) => code)).toContain('TS2552');
  }, 60_000);

  test('takes severities, texts and a tsconfig of the caller', async () => {
    const unused = { 'src/main.ts': `${MAIN}const left = 1;\n`, 'src/Counter.ts': COUNTER };
    expect((await checkFiles(unused)).map(({ code }) => code)).toEqual(['TS6133']);
    const tsconfig = '{ "extends": "thane/tsconfig.json", "compilerOptions": { "noUnusedLocals": false } }';
    expect(await checkFiles({ ...unused, 'tsconfig.json': tsconfig })).toEqual([]);

    const read = COUNTER.replace('signal(0);', 'signal(0);\n  const twice = count() * 2;').replace(
      '>${count()}<',
      '>${twice}<',
    );
    const files = { 'src/main.ts': MAIN, 'src/Counter.ts': read };
    expect((await checkFiles(files)).map(({ code }) => code)).toEqual(['THANE417']);
    expect(await checkFiles(files, { lint: { THANE417: 'off' } })).toEqual([]);

    const withTexts = {
      'src/main.ts': `import { mount } from 'thane';
import { defineRoutes } from 'thane/router';
import { Doc, Missing } from './Doc.js';
mount(defineRoutes({ '/docs/*': { component: Doc }, notFound: { component: Missing } }));
`,
      'src/Doc.ts': `import { definePage, html } from 'thane';
import { loadArticle } from 'thane/content';
export const Missing = definePage('notFound', () => html\`<h1>Lost</h1>\`);
export const Doc = definePage('/docs/*', loadArticle, ({ data }) => html\`<h1>\${data.title}</h1>\${data.body}\`);
`,
      'content/docs/a.md': '# A\n\n![Logo](/logo.svg) and [B](b.md)\n',
      'public/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
    };
    // It runs none of the code, so it says that it cannot know the texts that code makes
    const build =
      "import { defineBuild } from 'thane/build';\nexport default defineBuild({ texts: { 'docs/b.md': '# B' } });\n";
    const made = await checkFiles({ ...withTexts, 'src/build.ts': build });
    expect(made.map(({ code, file }) => [code, file])).toEqual([['BUILD', 'src/build.ts']]);
    expect(made[0]!.message).toStartWith('src/build.ts has `texts`, and this check runs no code');

    const found = await checkFiles(withTexts);
    expect(found.map(({ code, file, line }) => [code, file, line])).toEqual([['THANE442', 'content/docs/a.md', 3]]);
  }, 60_000);

  test.each([
    [{ '/etc/main.ts': '' }, "'/etc/main.ts' is no file of a project"],
    [{ '../main.ts': '' }, "'../main.ts' is no file of a project"],
    [{ 'src\\main.ts': '' }, 'is no file of a project'],
    [{ 'C:/main.ts': '' }, "'C:/main.ts' is no file of a project"],
    [{ 'main.ts': '' }, "The files have no 'src/main.ts', which the check starts from"],
  ])('%p is refused', async (files, message) => {
    expect(checkFiles(files as Record<string, string>)).rejects.toThrow(message);
  });
});
