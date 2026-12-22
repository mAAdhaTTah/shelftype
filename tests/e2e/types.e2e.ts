import { describe, it, expect } from "vitest";
import {
  ob,
  obReadOnly,
  evaluate,
  waitFor,
  frontmatter,
  body,
  withSlowTimers,
} from "./support/obsidian";
import { reserve } from "./support/fixtures";

describe("Type definition lifecycle", () => {
  it("registers, updates and removes commands as definitions change", async () => {
    reserve("_meta/types/gadget", "objects/gadgets");
    const gadget = "_meta/types/gadget/type.md";
    evaluate(async ({ app }, gadget) => {
      await app.vault.createFolder("_meta/types/gadget");
      await app.vault.create(
        gadget,
        '---\nfolder: objects/gadgets\nfilename: "{{name}}"\nfields:\n  - name: name\n    required: true\n---\n',
      );
    }, gadget);
    await waitFor("the gadget command to register", () =>
      obReadOnly("help", "shelftype:new:gadget").includes("values.name=<text>"),
    );
    expect
      .soft(
        obReadOnly("help", "shelftype:new:gadget").includes(
          "values.name=<text>",
        ) &&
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
    await waitFor("the weight flag to register", () =>
      obReadOnly("help", "shelftype:new:gadget").includes(
        "values.weight=<number>",
      ),
    );
    expect
      .soft(
        obReadOnly("help", "shelftype:new:gadget").includes(
          "values.weight=<number>",
        ),
        "editing type.md changes the command's flags" +
          ": " +
          JSON.stringify(obReadOnly("help", "shelftype:new:gadget")),
      )
      .toBeTruthy();
    expect
      .soft(
        [
          ob("shelftype:new:gadget", "values.name=Widget", "values.weight=2.5"),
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
    await waitFor("the gadget template to reload", () =>
      evaluate(({ app }) => {
        return (
          app.plugins.plugins.shelftype.registry.get("gadget")?.template ===
          "# {{name}}"
        );
      }),
    );
    ob("shelftype:new:gadget", "values.name=Gizmo");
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
          "the gadget command to disappear",
          () => !obReadOnly("help").includes("shelftype:new:gadget"),
        )) &&
          evaluate(({ app }) => {
            return !app.commands.commands["shelftype:new-gadget"];
          }),
        "deleting the type folder removes its commands",
      )
      .toBeTruthy();
  });
  it("loads a type written while Obsidian is in the background", async () => {
    reserve("_meta/types/gizmo");
    await withSlowTimers(async () => {
      evaluate(async ({ app }) => {
        await app.vault.createFolder("_meta/types/gizmo");
        await app.vault.create(
          "_meta/types/gizmo/type.md",
          '---\nfolder: objects/gizmos\nfilename: "{{name}}"\nfields:\n  - name: name\n    required: true\n---\n',
        );
      });
      await waitFor("the gizmo type to load with slow timers", () =>
        evaluate(
          ({ app }) => !!app.plugins.plugins.shelftype.registry.get("gizmo"),
        ),
      );
    });
  });
});

describe("Type discovery and reference", () => {
  it("prints the format reference", () => {
    const docs = obReadOnly("shelftype:docs");
    expect
      .soft(
        [
          "# Type definitions",
          "## Fields",
          "## Actions",
          "shelftype:check",
        ].every(s => docs.includes(s)),
        "shelftype:docs prints the format reference",
      )
      .toBeTruthy();
  });
  it("explains where to add definitions when none are loaded", async () => {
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
      .soft(
        noTypes,
        "New object says where types go, and opens no empty picker",
      )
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
});
describe("Type authoring", () => {
  it("scaffolds required fields and registers a creation command", async () => {
    reserve("_meta/types/book", "objects/books");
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
    await waitFor("the book command to register", () =>
      obReadOnly("help", "shelftype:new:book").includes("values.author=<text>"),
    );
    expect
      .soft(
        ob("shelftype:new:book", "values.author=Ada", "values.title=Notes"),
        "and it creates objects straight away",
      )
      .toEqual("objects/books/Ada - Notes.md");
  });
  it("rejects a duplicate type name", () => {
    reserve("_meta/types/book");
    ob("shelftype:new-type", "name=book");
    expect
      .soft(
        /^Error: name: a type named "book" already exists at _meta\/types\/book\/type\.md\. Edit that file/.test(
          ob("shelftype:new-type", "name=book"),
        ),
        "a second type with the same name is refused, with what to do",
      )
      .toBeTruthy();
  });
  it("rejects a name containing spaces", () => {
    expect
      .soft(
        /^Error: name: "my book" cannot be a type's name\..*such as "book-note"/.test(
          ob("shelftype:new-type", "name=my book"),
        ),
        "a name that cannot be a type's name is refused, with an example",
      )
      .toBeTruthy();
  });
  it("allows correcting an invalid name before saving the definition", async () => {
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
        error:
          error.includes("cannot be a type") && error.includes("book-note"),
        active: app.workspace.getActiveFile()?.path,
        type: made && [
          made.folder,
          made.filename,
          made.fields.map(f => f.name),
        ],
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
    await waitFor("the corrected definition to have no diagnostics", () =>
      obReadOnly("shelftype:check").startsWith("No problems"),
    );
  });
});
describe("Type diagnostics", () => {
  it("reports that the bundled definitions are valid", () => {
    expect
      .soft(
        obReadOnly("shelftype:check"),
        "shelftype:check finds nothing wrong with the vault's types",
      )
      .toEqual(
        "No problems found in _meta/types/. 5 types are loaded: daily, interaction, person, web, weekly.",
      );
  });
  it("reports source locations and fixes for definition problems", async () => {
    reserve("_meta/types/loose.md");
    reserve("_meta/types/book");
    const definition = `---
folder: objects/books
filename: "{{author}} - {{titel}}"
fields:
  - name: author
    required: true
  - title
  - name: format
    type: choice
  - name: owner
    type: link
    to: persn
---
`;
    evaluate(async ({ app }, definition) => {
      await app.vault.createFolder("_meta/types/book");
      await app.vault.create("_meta/types/book/type.md", definition);
      await app.vault.create("_meta/types/loose.md", "stray");
    }, definition);
    await waitFor("the four definition problems to appear", () =>
      obReadOnly("shelftype:check").startsWith("4 problems"),
    );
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
  });
  it("reports invalid YAML with its line and excludes the type", async () => {
    reserve("_meta/types/book");
    evaluate(async ({ app, until }, invalid) => {
      const path = "_meta/types/book/type.md";
      const { registry } = app.plugins.plugins.shelftype;
      await app.vault.createFolder("_meta/types/book");
      const file = await app.vault.create(
        path,
        "---\nfolder: objects/books\n---\n",
      );
      await until(
        () => registry.get("book"),
        8000,
        "the valid definition to load",
      );
      await app.vault.modify(file, invalid);
    }, "---\nfields:\n  - name: x\n   type: text\n---\n");
    await waitFor("the invalid YAML diagnostic to appear", () =>
      obReadOnly("shelftype:check").includes("not valid YAML"),
    );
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
  });
  it("reports an unknown icon name with its line and fix", async () => {
    reserve("_meta/types/gizmo");
    const definition = (icon: string) =>
      `---\nfolder: objects/gizmos\nicon: ${icon}\n---\n`;
    evaluate(async ({ app }, text) => {
      await app.vault.createFolder("_meta/types/gizmo");
      await app.vault.create("_meta/types/gizmo/type.md", text);
    }, definition("calndar"));
    await waitFor("the unknown icon problem to appear", () =>
      obReadOnly("shelftype:check").startsWith("1 problem"),
    );
    expect
      .soft(
        obReadOnly("shelftype:check").split("\n\n")[1],
        "shelftype:check gives the icon's line, what is wrong, and the fix",
      )
      .toEqual(
        [
          "_meta/types/gizmo/type.md:3  (icon)",
          '  "calndar" is not a Lucide icon name, so the type has no icon.',
          "  Fix: Use a Lucide icon name, such as `calendar`. The full list is at lucide.dev/icons.",
        ].join("\n"),
      );
    expect
      .soft(
        evaluate(({ app }) => {
          const type = app.plugins.plugins.shelftype.registry.get("gizmo");
          return type ? (type.icon ?? "none") : "not loaded";
        }),
        "the type still loads, without an icon",
      )
      .toBe("none");

    evaluate(async ({ app }, text) => {
      const file = app.vault.getFileByPath("_meta/types/gizmo/type.md")!;
      await app.vault.modify(file, text);
    }, definition("calendar"));
    await waitFor("the icon problem to clear", () =>
      obReadOnly("shelftype:check").startsWith("No problems"),
    );
    expect
      .soft(
        evaluate(
          ({ app }) =>
            app.plugins.plugins.shelftype.registry.get("gizmo")?.icon ?? "none",
        ),
        "a real icon name is kept",
      )
      .toBe("calendar");
  });
});
