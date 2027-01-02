export function problemContainer(parent: HTMLElement) {
  return parent.createSpan({
    cls: "shelftype-field-problems",
    attr: { role: "status" },
  });
}

/** The same inline message for an individual input or a whole field row. */
export function fieldProblem(parent: HTMLElement, kind: string, text: string) {
  const line = parent.createSpan({
    cls: "shelftype-field-problem",
    attr: { "data-kind": kind },
  });
  line.createSpan({ cls: "shelftype-problem-text", text });
  return line;
}
