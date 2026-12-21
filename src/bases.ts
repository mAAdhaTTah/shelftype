import {
  type App,
  BasesEntry,
  type BasesPropertyId,
  BasesQueryResult,
  type BasesViewConfig,
  Notice,
  QueryController,
  stringifyYaml,
  type TFile,
  type WorkspaceLeaf,
} from "obsidian";
import type { LinkQuery } from "./core/schema";

// Obsidian exports the classes but only documents consuming results inside a
// view. Keep the private parsing and execution contracts local to this adapter.
interface Rule {
  formula: { parseError?: string };
}

interface Filter {
  filters?: Filter[];
  rule?: Rule;
  test(entry: BasesEntry): boolean;
}

interface ParsedBase {
  formulas: Record<string, Rule>;
  filters?: Filter;
  getViewConfig(name: string): (BasesViewConfig & { filters?: Filter }) | null;
}

interface Context {
  filter?: Filter;
}

type SetViewData = (
  this: {
    controller: { setQuery(query: ParsedBase | Error): void };
    leaf: { updateHeader(): void };
  },
  yaml: string,
  clear: boolean,
) => void;
type ViewFactory = (leaf: WorkspaceLeaf) => {
  containerEl: HTMLElement;
  setViewData: SetViewData;
};
type Parser = (yaml: string) => ParsedBase | Error;
const parsers = new WeakMap<ViewFactory, Parser>();

function unsupported(): never {
  throw new Error(
    "This version of Obsidian does not support Shelftype's Bases integration.",
  );
}

// Obsidian's parseYaml leaves expressions as strings. Obtain the native parser
// from a known-good Base once per registration. Even an unloaded view attaches
// its container to the leaf during construction.
function getParser(app: App, factory: ViewFactory): Parser {
  const cached = parsers.get(factory);
  if (cached) return cached;
  const leaf = app.workspace.getMostRecentLeaf();
  if (!leaf) throw new Error("No workspace leaf available for Bases.");
  const view = factory(leaf);
  view.containerEl.remove();

  let parser: Parser | undefined;
  if (typeof view.setViewData !== "function") unsupported();
  view.setViewData.call(
    {
      controller: {
        setQuery(query) {
          if (query instanceof Error) throw query;
          const ctor = query.constructor as { fromString?: Parser };
          parser = ctor.fromString?.bind(ctor);
        },
      },
      leaf: { updateHeader() {} },
    },
    "views: [{type: table, name: Suggestions}]",
    false,
  );
  if (!parser) unsupported();
  parsers.set(factory, parser);
  return parser;
}

function parseBase(app: App, yaml: string): ParsedBase {
  const { viewRegistry } = app as App & {
    viewRegistry?: { viewByType?: { bases?: ViewFactory } };
  };
  const factory = viewRegistry?.viewByType?.bases;
  if (!factory)
    throw new Error("Enable the Bases core plugin to suggest notes.");
  const result = getParser(app, factory)(yaml);
  if (result instanceof Error) throw result;
  if (!result?.formulas || typeof result.getViewConfig !== "function")
    unsupported();
  for (const [name, rule] of Object.entries(result.formulas)) {
    if (!rule?.formula) unsupported();
    if (rule.formula.parseError)
      throw new Error(`Formula "${name}": ${rule.formula.parseError}`);
  }
  return result;
}

// Invalid expressions can otherwise silently return no results, or match
// everything inside a negation.
function checkFilter(filter: Filter): void {
  if (!filter.rule?.formula && !filter.filters) unsupported();
  const error = filter.rule?.formula.parseError;
  if (error) throw new Error(error);
  filter.filters?.forEach(checkFilter);
}

function evaluate(
  app: App,
  base: ParsedBase,
  name: string,
  include: (file: TFile) => boolean,
  currentFile: TFile | null,
): TFile[] {
  const view = base.getViewConfig(name);
  if (!view) throw new Error(`Base view "${name}" not found.`);
  if (typeof view.getSort !== "function" || typeof view.getOrder !== "function")
    unsupported();
  const sort = view.getSort();
  for (const { property } of sort) {
    if (
      property.startsWith("formula.") &&
      !Object.hasOwn(base.formulas, property.slice(8))
    ) {
      throw new Error(`Unknown sort formula "${property}".`);
    }
  }
  const controller = QueryController?.prototype as unknown as {
    buildBasesContext(filters?: Filter): Context;
  };
  if (
    typeof controller?.buildBasesContext !== "function" ||
    typeof BasesEntry !== "function" ||
    typeof BasesQueryResult !== "function"
  )
    unsupported();
  const context = controller.buildBasesContext.call(
    { app, query: base, currentFile },
    view.filters,
  );
  if (
    !context ||
    ((base.filters || view.filters) &&
      typeof context.filter?.test !== "function")
  )
    unsupported();
  if (context.filter) checkFilter(context.filter);

  const Entry = BasesEntry as unknown as new (
    ctx: Context,
    file: TFile,
  ) => BasesEntry;
  const Result = BasesQueryResult as unknown as new (
    app: App,
    view: BasesViewConfig,
    properties: BasesPropertyId[],
    rows: BasesEntry[],
  ) => BasesQueryResult;
  const cache = app.metadataCache as App["metadataCache"] & {
    isUserIgnored(path: string): boolean;
  };
  if (typeof cache.isUserIgnored !== "function") unsupported();
  const rows: BasesEntry[] = [];
  let skipped = 0;
  let firstError = "";
  for (const file of app.vault.getMarkdownFiles()) {
    if (!include(file) || cache.isUserIgnored(file.path)) continue;
    const entry = new Entry(context, file);
    try {
      if (!context.filter || context.filter.test(entry)) rows.push(entry);
    } catch (error) {
      if (!skipped)
        firstError = error instanceof Error ? error.message : String(error);
      skipped++;
    }
  }
  if (skipped)
    new Notice(
      `Bases skipped ${skipped} note(s) while filtering suggestions: ${firstError}`,
    );
  if (!sort.length)
    rows.sort((a, b) => a.file.basename.localeCompare(b.file.basename));
  // Native sorting skips keys missing from the supplied properties, even
  // when a view explicitly sorts by a hidden column.
  const properties = [...view.getOrder(), ...sort.map(s => s.property)];
  return new Result(app, view, properties, rows).data.map(row => row.file);
}

export async function queryBases(
  app: App,
  query: LinkQuery,
  include: (file: TFile) => boolean = () => true,
  currentFile: TFile | null = null,
): Promise<TFile[]> {
  if ("base" in query) {
    const file = app.vault.getFileByPath(query.base);
    if (!file) throw new Error(`Base "${query.base}" not found.`);
    const yaml = await app.vault.cachedRead(file);
    return evaluate(
      app,
      parseBase(app, yaml),
      query.view,
      include,
      currentFile,
    );
  }
  const name = "Suggestions";
  const sort = query.sort ?? [{ property: "file.basename", direction: "ASC" }];
  const yaml = stringifyYaml({
    filters: query.filters,
    formulas: query.formulas,
    views: [{ name, type: "table", sort }],
  });
  return evaluate(app, parseBase(app, yaml), name, include, currentFile);
}
