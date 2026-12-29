type SearchableFile = {
  id: string;
  title: string;
  path: string;
  role?: string | null;
};

export function searchDiagramFiles<T extends SearchableFile>(
  files: readonly T[],
  query: string
): T[] {
  const term = query.trim().toLowerCase();
  if (!term) return [];

  return files.filter((file) =>
    [file.title, file.path, file.role ?? ""]
      .join(" ")
      .toLowerCase()
      .includes(term)
  );
}

export function nextNavigationIndex(
  current: number,
  count: number,
  key: string
): number {
  if (count <= 0) return -1;

  switch (key) {
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "ArrowDown":
    case "ArrowRight":
      return (current + 1) % count;
    case "ArrowUp":
    case "ArrowLeft":
      return current <= 0 ? count - 1 : current - 1;
    default:
      return current;
  }
}

export function changeDiagramZoom(
  current: number,
  direction: number
): number {
  return Math.min(
    1.8,
    Math.max(0.7, Math.round((current + direction * 0.2) * 10) / 10)
  );
}
