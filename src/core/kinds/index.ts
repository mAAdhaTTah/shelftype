import type { FieldDef, FieldType } from "../schema";
import { boolean } from "./boolean";
import { date, datetime } from "./date";
import { link } from "./link";
import { list } from "./list";
import { number } from "./number";
import { object } from "./object";
import { select } from "./select";
import { tags } from "./tags";
import { text } from "./text";
import type { FieldKind } from "./types";

/** Every kind of field. A new `FieldType` needs an entry here to build. */
export const KINDS: Record<FieldType, FieldKind> = {
  text,
  textarea: text,
  number,
  boolean,
  date,
  datetime,
  select,
  link,
  list,
  object,
  tags,
};

export const kindOf = (field: FieldDef): FieldKind => KINDS[field.type];

export { isContainer, shown } from "./types";
export type { ContainerKind, FieldKind, LeafKind, Part } from "./types";
