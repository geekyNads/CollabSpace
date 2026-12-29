const edgeKindText: Record<string, string> = { indirect: "indirect", async: "async", "type-only": "type only" };

// Direct, missing and unknown kinds have no text. An edge is drawn dashed exactly when it has one.
export function getEdgeKindText(kind?: string) {
  return kind ? edgeKindText[kind] : undefined;
}

export function withEdgeKind(label: string, kind?: string) {
  const text = getEdgeKindText(kind);
  return text ? label + " (" + text + ")" : label;
}
