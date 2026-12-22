export type HomeProjectListState = "empty" | "no-results" | "list";

export function searchShortcutLabel(): string {
  return typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/i.test(navigator.platform)
    ? "⌘K"
    : "Ctrl+K";
}

export function homeProjectListState(input: {
  recentCount: number;
  query: string;
  matchCount: number;
}): HomeProjectListState {
  if (input.query.trim() && input.matchCount === 0) return "no-results";
  if (input.recentCount === 0) return "empty";
  return "list";
}
