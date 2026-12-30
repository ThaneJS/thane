declare module '*.css' {
  /** CSS content as a string (inlined at compile time by thane) */
  const css: string;
  export default css;
}

/** The variables of the environment an app was built in, by name: `import.meta.env.THANE_API_URL` */
interface ImportMetaEnv {
  /** Written into the bundle as the app is built, so a visitor can read it; undefined when it was not set */
  readonly [name: string]: string | undefined;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Document {
  /**
   * True while nobody looks at the page yet: `thane build --prerender` has it open, or a browser that loads the page a
   * visitor is likely to open next. A browser that does not know it says undefined.
   */
  readonly prerendering: boolean;
}
