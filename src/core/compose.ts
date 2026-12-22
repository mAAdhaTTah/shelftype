/**
 * Notes with more than one type: creating a note as several types at once,
 * and taking a type off a note. Pure.
 */
import { mergeActions, mergeFields, type TypeDef } from "./schema";
import { isEmpty, ValueError, withTags } from "./values";

/**
 * One type standing for a primary type and the types added to it, so a note
 * can be created as all of them in one step.
 *
 * The primary type gives the name, path, filename, period and body
 * template: a note has one of each. The others add their tags, fields and
 * form fields. Fields are merged in type order, so on a clash the primary's
 * definition wins. Tags keep type order too, with the primary's tag ahead of
 * the others', which keeps it primary wherever the folders tie.
 */
export function combineTypes(primary: TypeDef, added: TypeDef[]): TypeDef {
  if (added.length === 0) return primary;
  const seen = new Set([primary.name]);
  for (const type of added) {
    if (seen.has(type.name)) {
      throw new ValueError(
        type.name === primary.name
          ? `with: the note is already being created as "${type.name}". List only the other types it should have.`
          : `with: "${type.name}" is listed twice. List each type once.`,
      );
    }
    seen.add(type.name);
    if (type.periodic) {
      throw new ValueError(
        `with: "${type.name}" is a ${type.periodic} type, so it can only be created as itself: its links are worked out from the note's period. Create the ${type.periodic} note, then add the other types to it.`,
      );
    }
  }
  const types = [primary, ...added];
  const fields = mergeFields(types);
  // The primary's `tags` field still says where tags sit.
  const tagsField = primary.fields.find(f => f.type === "tags");
  if (tagsField) {
    const at = primary.fields.indexOf(tagsField);
    fields.splice(
      primary.fields.slice(0, at).filter(f => f.type !== "tags").length,
      0,
      tagsField,
    );
  }
  const inputs = new Set(
    fields.filter(f => f.type !== "tags" && !f.relation).map(f => f.name),
  );
  const form: string[] = [];
  for (const name of types.flatMap(t => t.form)) {
    if (inputs.has(name) && !form.includes(name)) form.push(name);
  }
  return {
    ...primary,
    tags: withTags(
      [],
      types.flatMap(t => [...t.tags, t.tag]),
    ),
    fields,
    form,
    actions: mergeActions(types),
  };
}

export interface TypeRemoval {
  /** The note's `tags` without the type's tag. */
  tags: string[];
  /**
   * Keys with a value that only the removed type defines. Fields another of
   * the note's types also defines are not among them.
   */
  fields: string[];
}

/**
 * What taking a type off a note changes. `types` are the note's types,
 * including the one being removed. Only the type's own tag goes: its extra
 * tags, such as `inbox`, may have been added on purpose, so they stay.
 */
export function typeRemoval(
  types: TypeDef[],
  removed: TypeDef,
  frontmatter: Record<string, unknown>,
): TypeRemoval {
  const kept = new Set(
    types
      .filter(t => t.name !== removed.name)
      .flatMap(t => t.fields.map(f => f.name)),
  );
  return {
    tags: withTags(frontmatter.tags, []).filter(t => t !== removed.tag),
    fields: removed.fields
      .filter(f => f.type !== "tags")
      .map(f => f.name)
      .filter(name => !kept.has(name) && !isEmpty(frontmatter[name])),
  };
}
