import { FolderOpenIcon, FolderPlusIcon } from "lucide-react";
import { useI18n } from "@/lib/use-i18n";
import { Button } from "@/components/ui/button";

export function HomeEmptyState({
  variant,
  query,
  onNewProject,
  onOpenFolder,
  onClearSearch,
}: {
  variant: "empty" | "no-results";
  query?: string;
  onNewProject: () => void;
  onOpenFolder: () => void;
  onClearSearch?: () => void;
}) {
  const { t } = useI18n();
  const title = t(variant === "empty" ? "home.empty" : "home.noMatch");
  const body =
    variant === "empty"
      ? t("home.emptyHelp")
      : t("home.noMatchHelp", { query: query?.trim() ?? "" });

  return (
    <div
      data-testid={variant === "empty" ? "home-empty-state" : "home-no-results"}
      className="lp-empty mt-8 rounded-lg border px-4 py-6 text-center"
    >
      <h2 className="lp-empty-title lp-heading">{title}</h2>
      <p className="lp-empty-body mx-auto mt-2 max-w-sm text-pretty text-sm leading-6">
        {body}
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-10 rounded-lg px-4"
          onClick={onNewProject}
        >
          <FolderPlusIcon className="size-4" />
          {t("home.newProject")}
        </Button>
        <Button
          type="button"
          className="lp-primary-cta h-10 rounded-lg px-4"
          onClick={onOpenFolder}
        >
          <FolderOpenIcon className="size-4" />
          {t("home.openFolder")}
        </Button>
      </div>
      {variant === "no-results" && onClearSearch && (
        <button
          type="button"
          className="lp-meta lp-focus mt-3 rounded-sm underline-offset-2 hover:underline"
          onClick={onClearSearch}
        >
          {t("home.clearSearch")}
        </button>
      )}
    </div>
  );
}
