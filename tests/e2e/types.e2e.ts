import { it, expect } from "vitest";
import {
  ob,
  obReadOnly,
  evaluate,
  waitFor,
  frontmatter,
  body,
} from "./support/obsidian";
import { reserve } from "./support/fixtures";

it("Changing a type definition", async () => {
  reserve("_meta/types/gadget", "objects/gadgets");
  const gadget = "_meta/types/gadget/type.md";
  evaluate(async ({ app }, gadget) => {
    await app.vault.createFolder("_meta/types/gadget");
    await app.vault.create(
      gadget,
      '---\nfolder: objects/gadgets\nfilename: "{{name}}"\nfields:\n  - name: name\n    required: true\n---\n',
    );
  }, gadget);
  await waitFor(() =>
    obReadOnly("help", "shelftype:new:gadget").includes("name=<text>"),
  );
  expect
    .soft(
      obReadOnly("help", "shelftype:new:gadget").includes("name=<text>") &&
        evaluate(({ app }) => {
          return !!app.commands.commands["shelftype:new-gadget"];
        }),
      "a new type folder gets a CLI command and an app command without a reload" +
        ": " +
        JSON.stringify(obReadOnly("help", "shelftype:new:gadget")),
    )
    .toBeTruthy();
  evaluate(async ({ app, note }, gadget) => {
    const file = note(gadget);
    await app.vault.modify(
      file,
      (await app.vault.read(file)).replace(
        "    required: true",
        "    required: true\n  - name: weight\n    type: number",
      ),
    );
  }, gadget);
  await waitFor(() =>
    obReadOnly("help", "shelftype:new:gadget").includes("weight=<number>"),
  );
  expect
    .soft(
      obReadOnly("help", "shelftype:new:gadget").includes("weight=<number>"),
      "editing type.md changes the command's flags" +
        ": " +
        JSON.stringify(obReadOnly("help", "shelftype:new:gadget")),
    )
    .toBeTruthy();
  expect
    .soft(
      [
        ob("shelftype:new:gadget", "name=Widget", "weight=2.5"),
        frontmatter("objects/gadgets/Widget.md"),
      ],
      "the changed type creates objects with the new field",
    )
    .toEqual([
      "objects/gadgets/Widget.md",
      { tags: ["gadget"], name: "Widget", weight: 2.5 },
    ]);
  evaluate(async ({ app }) => {
    await app.vault.create("_meta/types/gadget/template.md", "# {{name}}\n");
  });
  await waitFor(() =>
    evaluate(({ app }) => {
      return (
        app.plugins.plugins.shelftype.registry.get("gadget")?.template ===
        "# {{name}}"
      );
    }),
  );
  ob("shelftype:new:gadget", "name=Gizmo");
  expect
    .soft(
      body("objects/gadgets/Gizmo.md").trim(),
      "adding template.md gives new objects that body",
    )
    .toEqual("# Gizmo");
  evaluate(async ({ app }) => {
    await app.vault.delete(
      app.vault.getAbstractFileByPath("_meta/types/gadget")!,
      true,
    );
  });
  expect
    .soft(
      (await waitFor(
        () => !obReadOnly("help").includes("shelftype:new:gadget"),
      )) &&
        evaluate(({ app }) => {
          return !app.commands.commands["shelftype:new-gadget"];
        }),
      "deleting the type folder removes its commands",
    )
    .toBeTruthy();
});

it("Writing a type: new-type, check and docs", async () => {
  reserve("_meta/types/book", "objects/books", "_meta/types/loose.md");
  expect
    .soft(
      obReadOnly("shelftype:check"),
      "shelftype:check finds nothing wrong with the vault's types",
    )
    .toEqual(
      "No problems found in _meta/types/. 5 types are loaded: daily, interaction, person, web, weekly.",
    );
  expect
    .soft(
      [
        "# Type definitions",
        "## Fields",
        "## Actions",
        "shelftype:check",
      ].every(s => obReadOnly("shelftype:docs").includes(s)),
      "shelftype:docs prints the format reference",
    )
    .toBeTruthy();
  const out = ob(
    "shelftype:new-type",
    "name=book",
    "folder=objects/books",
    "filename={{author}} - {{title}}",
  );
  expect
    .soft(
      out.split("\n")[0],
      "shelftype:new-type prints the path of the new definition",
    )
    .toEqual("_meta/types/book/type.md");
  expect
    .soft(
      [
        obReadOnly("shelftype:check"),
        (
          JSON.parse(
            obReadOnly("shelftype:describe", "type=book", "format=json"),
          ) as { fields: { name: string; required: boolean }[] }
        ).fields.map(f => [f.name, f.required]),
      ],
      "the new type loads as written, with a field per placeholder",
    )
    .toEqual([
      "No problems found in _meta/types/. 6 types are loaded: book, daily, interaction, person, web, weekly.",
      [
        ["author", true],
        ["title", true],
      ],
    ]);
  await waitFor(() =>
    obReadOnly("help", "shelftype:new:book").includes("author=<text>"),
  );
  expect
    .soft(
      ob("shelftype:new:book", "author=Ada", "title=Notes"),
      "and it creates objects straight away",
    )
    .toEqual("objects/books/Ada - Notes.md");
  expect
    .soft(
      /^Error: name: a type named "book" already exists at _meta\/types\/book\/type\.md\. Edit that file/.test(
        ob("shelftype:new-type", "name=book"),
      ),
      "a second type with the same name is refused, with what to do",
    )
    .toBeTruthy();
  expect
    .soft(
      /^Error: name: "my book" cannot be a type's name\..*such as "book-note"/.test(
        ob("shelftype:new-type", "name=my book"),
      ),
      "a name that cannot be a type's name is refused, with an example",
    )
    .toBeTruthy();
  evaluate(async ({ app, note }) => {
    const file = note("_meta/types/book/type.md");
    await app.vault.modify(
      file,
      [
        "---",
        "folder: objects/books",
        'filename: "{{author}} - {{titel}}"',
        "fields:",
        "  - name: author",
        "    required: true",
        "  - title",
        "  - name: format",
        "    type: choice",
        "  - name: owner",
        "    type: link",
        "    to: persn",
        "---",
        "",
      ].join("\n"),
    );
    await app.vault.create("_meta/types/loose.md", "stray");
  });
  await waitFor(() => obReadOnly("shelftype:check").startsWith("4 problems"));
  expect
    .soft(
      obReadOnly("shelftype:check").split("\n\n").slice(1, 5),
      "shelftype:check gives each problem's file and line, what is wrong, and the fix",
    )
    .toEqual([
      [
        "_meta/types/loose.md",
        "  This file sits directly in the types folder. A type is a folder, so the file is not loaded.",
        "  Fix: If it defines a type, move it to _meta/types/loose/type.md. If it is something else, move it out of the types folder.",
      ].join("\n"),
      [
        "_meta/types/book/type.md:3  (filename)",
        "  The filename uses {{titel}}, which is not one of the type's fields, so it would appear in a note's name as written.",
        "  Fix: Did you mean {{title}}? A filename can use the type's fields (author, title, owner) and {{date}}, {{time}} and {{type}}.",
      ].join("\n"),
      [
        "_meta/types/book/type.md:9  (fields › format › type)",
        '  "choice" is not a field type, so the field is left out.',
        "  Fix: Use one of: text, textarea, number, boolean, date, datetime, select, link, list, object, tags.",
      ].join("\n"),
      [
        "_meta/types/book/type.md:12  (fields › owner › to)",
        '  The link points at the type "persn", which is not defined, so the note picker offers every note in the vault.',
        '  Fix: Set "to:" to a defined type (book, daily, interaction, person, web, weekly), define "persn" (shelftype:new-type name=persn), or remove "to" to allow a link to any note.',
      ].join("\n"),
    ]);
  evaluate(async ({ app, note }) => {
    const file = note("_meta/types/book/type.md");
    await app.vault.modify(
      file,
      "---\nfields:\n  - name: x\n   type: text\n---\n",
    );
  });
  await waitFor(() => obReadOnly("shelftype:check").includes("not valid YAML"));
  const yaml = obReadOnly("shelftype:check");
  expect
    .soft(
      /_meta\/types\/book\/type\.md:[45]\n {2}The frontmatter is not valid YAML: .+\. The type is not loaded\.\n {2}Fix: Check the indentation/.test(
        yaml,
      ) && !/loaded: book/.test(yaml),
      "broken YAML is reported with its line, and the type is said to be unloaded" +
        ": " +
        JSON.stringify(yaml),
    )
    .toBeTruthy();
  evaluate(async ({ app }) => {
    await app.vault.delete(
      app.vault.getAbstractFileByPath("_meta/types/book")!,
      true,
    );
    await app.vault.delete(
      app.vault.getAbstractFileByPath("_meta/types/loose.md")!,
    );
  });
});

it("creates a type through the New type command", async () => {
  reserve("_meta/types/recipe", "objects/recipes");
  const newType = evaluate(async ({ app, until, openForm, type }) => {
    const form = await openForm("shelftype:new-type");
    const filename = form.input("filename").value;
    type(form.input("name"), "bad name");
    const error = await form.submitInvalid();
    type(form.input("name"), "recipe");
    type(form.input("folder"), "objects/recipes");
    await form.save();
    await until(
      () =>
        app.workspace.getActiveFile()?.path === "_meta/types/recipe/type.md",
    );
    const plugin = app.plugins.plugins.shelftype;
    const made = plugin.registry.get("recipe");
    const result = {
      labels: form.labels,
      filename,
      error: error.includes("cannot be a type") && error.includes("book-note"),
      active: app.workspace.getActiveFile()?.path,
      type: made && [made.folder, made.filename, made.fields.map(f => f.name)],
      command: !!app.commands.commands["shelftype:new-recipe"],
      problems: [...plugin.registry.problems.keys()],
    };
    await app.vault.delete(
      app.vault.getAbstractFileByPath("_meta/types/recipe")!,
      true,
    );
    return result;
  });
  expect
    .soft(
      newType,
      "the New type command asks for a name, folder and filename, and opens a definition that loads",
    )
    .toEqual({
      labels: ["Name *", "Folder", "Filename"],
      filename: "{{title}}",
      error: true,
      active: "_meta/types/recipe/type.md",
      type: ["objects/recipes", "{{title}}", ["title"]],
      command: true,
      problems: [],
    });
  await waitFor(() => obReadOnly("shelftype:check").startsWith("No problems"));
});

it("A vault with no types", async () => {
  const baseline = evaluate(({ app }) => {
    return app.plugins.plugins.shelftype.registry.all().length;
  });
  const noTypes = evaluate(async ({ app, sleep, closeModals }) => {
    const plugin = app.plugins.plugins.shelftype;
    const folder = plugin.settings.typesFolder;
    plugin.settings.typesFolder = "_meta/no-such-folder";
    try {
      await plugin.registry.load();
      document
        .querySelectorAll<HTMLElement>(".notice")
        .forEach(n => n.remove());
      app.commands.executeCommandById("shelftype:new-object");
      await sleep(300);
      return {
        types: plugin.registry.all().length,
        pickers: document.querySelectorAll<HTMLElement>(
          ".modal-container .prompt",
        ).length,
        notice: [...document.querySelectorAll<HTMLElement>(".notice")]
          .map(n => n.innerText)
          .join("|"),
      };
    } finally {
      plugin.settings.typesFolder = folder;
      await plugin.registry.load();
      await closeModals();
    }
  });
  expect
    .soft(noTypes, "New object says where types go, and opens no empty picker")
    .toEqual({
      types: 0,
      pickers: 0,
      notice: `Shelftype found no types. A type is a folder holding a type.md, inside "_meta/no-such-folder". Run "New type" to start one.`,
    });
  expect
    .soft(
      evaluate(({ app }) => {
        return app.plugins.plugins.shelftype.registry.all().length;
      }) === baseline,
      "the types are back afterwards",
    )
    .toBeTruthy();
});
