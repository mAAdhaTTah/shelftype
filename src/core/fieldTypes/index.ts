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
import type { FieldTypeBehavior } from "./types";

/** What every field type does. A new `FieldType` needs an entry here to build. */
export const FIELD_TYPE_BEHAVIORS: Record<FieldType, FieldTypeBehavior> = {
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

export const behaviorOf = (field: FieldDef): FieldTypeBehavior =>
  FIELD_TYPE_BEHAVIORS[field.type];

export { isContainer, shown } from "./types";
export type {
  ContainerBehavior,
  FieldTypeBehavior,
  LeafBehavior,
  Part,
} from "./types";
