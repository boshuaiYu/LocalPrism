import { useEffect, useRef } from "react";
import { SearchIcon, XIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useTemplateStore } from "@/stores/template-store";
import type { TemplateCategory } from "@/lib/template-registry";
import { searchShortcutLabel } from "@/lib/home-project-list";
import { useI18n } from "@/lib/use-i18n";
import { TemplateCard } from "./template-card";
import { CategorySidebar } from "./category-sidebar";
import { TemplatePreview } from "./template-preview";
import {
  isOnboardingTextField,
  onboardingGalleryEscape,
} from "@/lib/onboarding-flow";

export function TemplateGallery({ onExit }: { onExit?: () => void }) {
  const { t } = useI18n();
  const searchQuery = useTemplateStore((s) => s.searchQuery);
  const setSearchQuery = useTemplateStore((s) => s.setSearchQuery);
  const selectedCategory = useTemplateStore((s) => s.selectedCategory);
  const filteredTemplates = useTemplateStore((s) => s.filteredTemplates);
  const reset = useTemplateStore((s) => s.reset);

  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    reset();
  }, [reset]);

  // Focus search on Cmd/Ctrl+K. Escape pops one level: clear search, then leave.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (e.key !== "Escape") return;
      const action = onboardingGalleryEscape({
        defaultPrevented: e.defaultPrevented,
        previewOpen: Boolean(useTemplateStore.getState().previewTemplateId),
        searchQuery: useTemplateStore.getState().searchQuery,
        fieldFocused: isOnboardingTextField(e.target),
      });
      if (!action) return;
      if (action.type === "clear-search") {
        e.preventDefault();
        setSearchQuery("");
        searchRef.current?.blur();
        return;
      }
      if (action.type === "exit") {
        e.preventDefault();
        onExit?.();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onExit, setSearchQuery]);

  // Group templates by category when showing all
  const showGrouped = !selectedCategory && !searchQuery;

  const heading = selectedCategory
    ? t(`templates.${selectedCategory}`)
    : searchQuery
      ? t("templates.results", { query: searchQuery })
      : t("templates.all");

  return (
    <div className="flex h-full flex-col">
      {/* Search bar */}
      <div className="shrink-0 border-border border-b px-4 py-3">
        <div className="relative mx-auto max-w-xl">
          <SearchIcon className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchRef}
            placeholder={t("templates.search", {
              shortcut: searchShortcutLabel(),
            })}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pr-8 pl-9"
          />
          {searchQuery && (
            <button
              aria-label={t("home.clearSearch")}
              onClick={() => setSearchQuery("")}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
            >
              <XIcon className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main content: sidebar + grid */}
      <div className="flex flex-1 overflow-hidden">
        {/* Category sidebar */}
        <div className="shrink-0 border-border border-r pt-2 pl-3">
          <CategorySidebar />
        </div>

        {/* Template grid */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {filteredTemplates.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <SearchIcon className="mb-3 size-8 text-muted-foreground/40" />
              <p className="font-medium text-muted-foreground text-sm">
                {t("templates.empty")}
              </p>
              <p className="mt-1 text-muted-foreground/70 text-xs">
                {t("templates.emptyHelp")}
              </p>
            </div>
          ) : showGrouped ? (
            <GroupedGrid />
          ) : (
            <>
              <h2 className="mb-4 font-medium text-muted-foreground text-sm">
                {heading}
              </h2>
              <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
                {filteredTemplates.map((t) => (
                  <TemplateCard key={t.id} template={t} />
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Preview modal — handles template selection + project creation */}
      <TemplatePreview />
    </div>
  );
}

// ─── Grouped Grid (shows categories as sections) ───

function GroupedGrid() {
  const { t } = useI18n();
  const filteredTemplates = useTemplateStore((s) => s.filteredTemplates);

  // Group by category preserving order
  const categories: TemplateCategory[] = [
    "academic",
    "professional",
    "creative",
    "starter",
  ];
  const groups = categories
    .map((cat) => ({
      category: cat,
      templates: filteredTemplates.filter((t) => t.category === cat),
    }))
    .filter((g) => g.templates.length > 0);

  return (
    <div className="space-y-8">
      {groups.map((group) => (
        <div key={group.category}>
          <h2 className="mb-3 font-semibold text-sm">
            {t(`templates.${group.category}`)}
          </h2>
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
            {group.templates.map((t) => (
              <TemplateCard key={t.id} template={t} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
