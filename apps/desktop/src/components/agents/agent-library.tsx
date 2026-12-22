import { useEffect, useRef, useState } from "react";
import { AgentEditor } from "@/components/agents/agent-editor";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  BUILTIN_AGENT_PRESETS,
  buildPresetAgentProfile,
  type BuiltinAgentPresetId,
} from "@/lib/agent-presets";
import { useAgentStore } from "@/stores/agent-store";
import { useSkillStore } from "@/stores/skill-store";
import type { AgentProfile } from "@/runtime/types";
import { useI18n } from "@/lib/use-i18n";

export interface AgentLibraryProps {
  projectPath?: string | null;
  onEditorOpenChange?: (open: boolean) => void;
}

export function AgentLibrary({
  projectPath = null,
  onEditorOpenChange,
}: AgentLibraryProps) {
  const agents = useAgentStore((state) => state.agents);
  const loading = useAgentStore((state) => state.loading);
  const error = useAgentStore((state) => state.error);
  const refresh = useAgentStore((state) => state.refresh);
  const remove = useAgentStore((state) => state.remove);
  const refreshSkills = useSkillStore((state) => state.refresh);
  const [editing, setEditing] = useState<AgentProfile | null>(null);
  const [creating, setCreating] = useState(false);
  const [seed, setSeed] = useState<AgentProfile | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{
    agent: AgentProfile;
    error?: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [preparingPreset, setPreparingPreset] = useState(false);
  const presetRequest = useRef(0);
  const { t } = useI18n();
  const installedIds = new Set(agents.map((agent) => agent.id));
  const missingPresets = BUILTIN_AGENT_PRESETS.filter(
    (preset) => !installedIds.has(preset.id),
  );

  useEffect(() => {
    void refresh("claude", projectPath ?? undefined);
  }, [projectPath, refresh]);

  const editorOpen = creating || editing !== null;
  useEffect(() => {
    if (!editorOpen) return;
    onEditorOpenChange?.(true);
    return () => onEditorOpenChange?.(false);
  }, [editorOpen, onEditorOpenChange]);

  const closeEditor = () => {
    presetRequest.current += 1;
    setPreparingPreset(false);
    setCreating(false);
    setEditing(null);
    setSeed(null);
  };

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    const { agent } = pendingDelete;
    setDeleting(true);
    try {
      await remove(agent, projectPath ?? undefined, { localError: true });
      if (
        editing?.runtime === agent.runtime &&
        editing.scope === agent.scope &&
        editing.id === agent.id
      ) {
        closeEditor();
      }
      setPendingDelete(null);
    } catch (error) {
      setPendingDelete({
        agent,
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setDeleting(false);
    }
  };

  const startCustom = () => {
    presetRequest.current += 1;
    setPreparingPreset(false);
    setSeed(null);
    setCreating(true);
    setEditing(null);
  };

  const startPreset = async (id: BuiltinAgentPresetId) => {
    const request = ++presetRequest.current;
    setPreparingPreset(true);
    await refreshSkills(projectPath ?? undefined);
    if (request !== presetRequest.current) return;
    setSeed(
      buildPresetAgentProfile(id, useSkillStore.getState().skills, {
        projectPath,
      }),
    );
    setCreating(true);
    setEditing(null);
    setPreparingPreset(false);
  };

  return (
    <div className="space-y-4" data-testid="agent-library">
      <p className="text-muted-foreground text-xs">{t("agents.storage")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          className="ml-auto"
          onClick={startCustom}
        >
          {t("agents.new")}
        </Button>
      </div>

      {error && (
        <p className="wrap-anywhere text-destructive text-sm">{error}</p>
      )}
      {loading && (
        <p className="text-muted-foreground text-sm">{t("agents.loading")}</p>
      )}

      {editorOpen && (
        <AgentEditor
          key={
            editing
              ? `edit:${editing.scope}:${editing.id}`
              : (seed?.id ?? "custom")
          }
          runtime="claude"
          projectPath={projectPath}
          initial={editing}
          seed={editing ? null : seed}
          onCancel={closeEditor}
          onSaved={closeEditor}
        />
      )}

      <ul className="space-y-2" data-tour="tour-agent-list">
        {agents.map((agent) => (
          <li
            key={`${agent.scope}:${agent.id}:${agent.sourcePath}`}
            className="rounded-lg border border-border px-3 py-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="wrap-anywhere min-w-0">
                <p className="truncate font-medium text-sm" title={agent.name}>
                  {agent.name}
                </p>
                <p className="text-muted-foreground text-xs">
                  {agent.scope} · {agent.id}
                </p>
                {agent.description && (
                  <p className="mt-1 text-xs">{agent.description}</p>
                )}
              </div>
              <div className="flex shrink-0 gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    presetRequest.current += 1;
                    setPreparingPreset(false);
                    setSeed(null);
                    setEditing(agent);
                    setCreating(false);
                  }}
                >
                  {t("agents.edit")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={loading}
                  onClick={() => setPendingDelete({ agent })}
                >
                  {t("agents.delete")}
                </Button>
              </div>
            </div>
          </li>
        ))}
        {!loading && missingPresets.length > 0 && !editorOpen && (
          <li data-testid="agent-preset-empty" className="space-y-3">
            {agents.length === 0 ? (
              <div>
                <p className="font-medium text-sm">{t("agents.empty")}</p>
                <p className="mt-1 text-muted-foreground text-xs">
                  {t("agents.emptyHint")}
                </p>
              </div>
            ) : (
              <p className="text-muted-foreground text-xs">
                {t("agents.missingPresets")}
              </p>
            )}
            <div className="grid gap-2">
              {missingPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`agent-preset-${preset.id}`}
                  className="rounded-lg border border-border px-3 py-2 text-left hover:bg-muted/60 disabled:opacity-60"
                  disabled={preparingPreset}
                  onClick={() => void startPreset(preset.id)}
                >
                  <span className="font-medium text-sm">{preset.name}</span>
                  <span className="text-muted-foreground text-xs">
                    {" "}
                    · {preset.titleSecondary}
                  </span>
                  <p className="mt-1 text-muted-foreground text-xs">
                    {preset.description}
                  </p>
                </button>
              ))}
              {agents.length === 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="agent-preset-custom"
                  disabled={preparingPreset}
                  onClick={startCustom}
                >
                  {t("agents.custom")}
                </Button>
              )}
            </div>
            {preparingPreset && (
              <p className="text-muted-foreground text-xs">
                {t("agents.checkingSkills")}
              </p>
            )}
          </li>
        )}
      </ul>
      {pendingDelete && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !deleting) setPendingDelete(null);
          }}
        >
          <DialogContent
            className="max-h-[85vh] overflow-y-auto sm:max-w-md"
            showCloseButton={false}
          >
            <DialogHeader className="min-w-0">
              <DialogTitle>{t("agents.deleteTitle")}</DialogTitle>
              <DialogDescription className="wrap-anywhere">
                {t("agents.deleteConfirm", {
                  name: pendingDelete.agent.name,
                  scope: t(
                    pendingDelete.agent.scope === "project"
                      ? "agents.project"
                      : "agents.user",
                  ),
                  id: pendingDelete.agent.id,
                })}
              </DialogDescription>
            </DialogHeader>
            {pendingDelete.error && !deleting && (
              <p
                role="alert"
                className="wrap-anywhere text-destructive text-sm"
              >
                {pendingDelete.error}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
              >
                {t("chrome.cancel")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={deleting}
                onClick={() => void confirmDelete()}
              >
                {deleting ? t("chrome.deleting") : t("agents.delete")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
