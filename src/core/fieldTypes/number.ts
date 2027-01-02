import type { FieldDef } from "../schema";
import { shown, type LeafBehavior } from "./types";

// Compare the decimal values people enter in common integer units. Binary
// remainders would reject values such as 0.3 with a step of 0.1.
function stepPosition(value: number, base: number, step: number) {
  const decimals = [value, base, step].map(n => {
    const [digits, exponent] = n.toExponential().split("e");
    const fraction = digits!.split(".")[1] ?? "";
    return {
      units: BigInt(digits!.replace(".", "")),
      power: Number(exponent) - fraction.length,
    };
  });
  const smallest = Math.min(...decimals.map(d => d.power));
  const [n, start, increment] = decimals.map(
    d => d.units * 10n ** BigInt(d.power - smallest),
  );
  const remainder = (n! - start!) % increment!;
  const lower = n! - remainder - (remainder < 0n ? increment! : 0n);
  return { aligned: remainder === 0n, lower: Number(`${lower}e${smallest}`) };
}

export function numberExpectation(
  { min, max, step }: FieldDef,
  n: number,
): string | undefined {
  if (!Number.isFinite(n)) return "a number";
  const range =
    min !== undefined && max !== undefined ? ` between ${min} and ${max}` : "";
  if (min !== undefined && max !== undefined && (n < min || n > max))
    return `a number${range}`;
  if (min !== undefined && n < min) return `a number at least ${min}`;
  if (max !== undefined && n > max) return `a number at most ${max}`;
  if (step !== undefined && !stepPosition(n, min ?? 0, step).aligned) {
    if (step === 1 && Number.isInteger(min ?? 0))
      return `a whole number${range}`;
    return `a number in steps of ${step} from ${min ?? 0}`;
  }
}

export const number: LeafBehavior = {
  expected: "a number",
  normalize(field, value, fail) {
    if (typeof value === "string" && value.trim() === "") return undefined;
    const n = Number(value);
    const reason = numberExpectation(field, n);
    return reason ? fail(reason) : n;
  },
  problem(field, value) {
    if (typeof value === "string" && value.trim() === "") return;
    const reason = numberExpectation(field, Number(value));
    if (!reason) return;
    return {
      kind: "shape",
      problem: `${shown(value)} is not ${reason}.`,
      fix: `Enter ${reason}.`,
    };
  },
  example({ min, max, step }) {
    if (min !== undefined) return String(min);
    if (step === undefined) return String(Math.min(max ?? 1, 1));
    return String(
      max !== undefined && max < 0 ? stepPosition(max, 0, step).lower : 0,
    );
  },
  hint: numberHint,
};

function numberHint({ min, max, step }: FieldDef) {
  const parts = ["number"];
  if (min !== undefined) parts.push(`min ${min}`);
  if (max !== undefined) parts.push(`max ${max}`);
  if (step !== undefined) parts.push(`step ${step} from ${min ?? 0}`);
  return parts.join(", ");
}
