/** Markdown files are bundled as their text: see esbuild.config.mjs. */
declare module "*.md" {
  const text: string;
  export default text;
}
