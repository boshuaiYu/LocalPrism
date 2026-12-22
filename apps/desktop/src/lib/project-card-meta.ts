import { translate, type UiLanguage } from "@/lib/i18n";

export type ProjectPreviewKind = "pdf" | "tex" | "empty" | "loading" | "error";

export function formatRelativeUpdated(
  updatedAt: number,
  now: number,
  language: UiLanguage = "en",
): string {
  if (!Number.isFinite(updatedAt) || !Number.isFinite(now)) {
    return translate(language, "home.updatedRecently");
  }
  const delta = Math.max(0, now - updatedAt);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (delta < minute) return translate(language, "home.updatedNow");
  if (delta < hour)
    return translate(language, "home.updatedMinutes", {
      count: Math.floor(delta / minute),
    });
  if (delta < day)
    return translate(language, "home.updatedHours", {
      count: Math.floor(delta / hour),
    });
  if (delta < 7 * day)
    return translate(language, "home.updatedDays", {
      count: Math.floor(delta / day),
    });
  return translate(language, "home.updatedDate", {
    date: new Date(updatedAt).toLocaleDateString(language, {
      month: "short",
      day: "numeric",
    }),
  });
}

export function projectPathSubtitle(path: string): string {
  const parts = path.split(/[/\\]/).filter(Boolean);
  if (parts.length <= 2) return path;
  return `…/${parts.slice(-2).join("/")}`;
}

export function projectPreviewStatus(
  kind: ProjectPreviewKind | null,
  language: UiLanguage = "en",
): string | null {
  if (kind === "pdf") return translate(language, "home.pdfReady");
  if (kind === "tex") return translate(language, "home.source");
  return null;
}

export function projectCardMetaLine(input: {
  language?: UiLanguage;
  path: string;
  updatedAt: number;
  now: number;
  preview: ProjectPreviewKind | null;
}): string {
  const parts = [
    projectPathSubtitle(input.path),
    formatRelativeUpdated(input.updatedAt, input.now, input.language),
  ];
  const status = projectPreviewStatus(input.preview, input.language);
  if (status) parts.push(status);
  return parts.join(" · ");
}
