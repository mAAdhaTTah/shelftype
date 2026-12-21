import {
  type App,
  BasesEntry,
  type BasesPropertyId,
  BasesQueryResult,
  type BasesViewConfig,
  QueryController,
  stringifyYaml,
  type TFile,
  type WorkspaceLeaf,
} from "obsidian";
import type { LinkQuery } from "./core/schema";

// Obsidian exports the classes but only documents consuming results inside a
// view. Keep the private parsing and execution contracts local to this adapter.
interface Filter {
  filters?: Filter[];
  rule?: { formula?: { parseError?: string } };
  test(entry: BasesEntry): boolean;
}

interface ParsedBase {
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
type ViewFactory = (leaf: WorkspaceLeaf) => { setViewData: SetViewData };

const parsers = new WeakMap<ViewFactory, SetViewData>();

function parseBase(app: App, yaml: string): ParsedBase {
  const { viewRegistry } = app as App & {
    viewRegistry?: { viewByType?: { bases?: ViewFactory } };
  };
  const factory = viewRegistry?.viewByType?.bases;
  if (!factory)
    throw new Error("Enable the Bases core plugin to suggest notes.");

  // parseYaml alone leaves expressions as strings. Borrow the native view's
  // parser once per registration, without loading or attaching the view.
  let parse = parsers.get(factory);
  if (!parse) {
    const leaf = app.workspace.getMostRecentLeaf();
    if (!leaf) throw new Error("No workspace leaf available for Bases.");
    parse = factory(leaf).setViewData;
    parsers.set(factory, parse);
  }

  let result: ParsedBase | Error | undefined;
  parse.call(
    {
      controller: {
        setQuery: query => {
          result = query;
        },
      },
      leaf: { updateHeader() {} },
    },
    yaml,
    false,
  );
  if (result instanceof Error) throw result;
  if (!result) throw new Error("Obsidian could not parse the Base.");
  return result;
}

// Invalid expressions can otherwise silently return no results, or match
// everything inside a negation.
function checkFilter(filter: Filter): void {
  const error = filter.rule?.formula?.parseError;
  if (error) throw new Error(error);
  filter.filters?.forEach(checkFilter);
}

function evaluate(
  app: App,
  base: ParsedBase,
  name: string,
  include: (file: TFile) => boolean,
): TFile[] {
  const view = base.getViewConfig(name);
  if (!view) throw new Error(`Base view "${name}" not found.`);
  const controller = QueryController.prototype as unknown as {
    buildBasesContext(filters?: Filter): Context;
  };
  const context = controller.buildBasesContext.call(
    { app, query: base, currentFile: null },
    view.filters,
  );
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
  const rows: BasesEntry[] = [];
  for (const file of app.vault.getMarkdownFiles()) {
    if (!include(file) || cache.isUserIgnored(file.path)) continue;
    const entry = new Entry(context, file);
    if (!context.filter || context.filter.test(entry)) rows.push(entry);
  }
  // Native sorting skips keys missing from the supplied properties, even
  // when a view explicitly sorts by a hidden column.
  const properties = [
    ...view.getOrder(),
    ...view.getSort().map(s => s.property),
  ];
  return new Result(app, view, properties, rows).data.map(row => row.file);
}

export async function queryBases(
  app: App,
  query: LinkQuery,
  include: (file: TFile) => boolean = () => true,
): Promise<TFile[]> {
  if ("base" in query) {
    const file = app.vault.getFileByPath(query.base);
    if (!file) throw new Error(`Base "${query.base}" not found.`);
    const yaml = await app.vault.cachedRead(file);
    return evaluate(app, parseBase(app, yaml), query.view, include);
  }
  const name = "Suggestions";
  const sort = query.sort ?? [{ property: "file.basename", direction: "ASC" }];
  const yaml = stringifyYaml({
    filters: query.filters,
    formulas: query.formulas,
    views: [{ name, type: "table", sort }],
  });
  return evaluate(app, parseBase(app, yaml), name, include);
}
