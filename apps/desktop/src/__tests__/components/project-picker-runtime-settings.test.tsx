import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { check } from "@tauri-apps/plugin-updater";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectPicker } from "@/components/project-picker";
import { useProjectStore } from "@/stores/project-store";
import { useSettingsStore } from "@/stores/settings-store";
import { resetUpdateStoreForTests } from "@/stores/update-store";
import type { RuntimeAccount, RuntimeKind } from "@/runtime/types";
import { useClaudeSetupStore } from "@/stores/claude-setup-store";
import {
  resetProviderStoreForTests,
  useProviderStore,
} from "@/stores/provider-store";
import {
  resetRuntimeStoreForTests,
  useRuntimeStore,
} from "@/stores/runtime-store";

vi.mock("@tauri-apps/api/app", () => ({
  getVersion: vi.fn().mockResolvedValue("1.0.9-6"),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "system", setTheme: vi.fn() }),
}));

vi.mock("@/components/runtime/runtime-settings", () => ({
  RuntimeSettings: () => (
    <div data-testid="runtime-settings">Runtime settings content</div>
  ),
}));

vi.mock("@/components/homepage-environment-status", () => ({
  HomepageEnvironmentStatus: () => (
    <div data-testid="homepage-environment">Environment</div>
  ),
}));

function account(runtime: RuntimeKind, authenticated: boolean): RuntimeAccount {
  return {
    runtime,
    installed: true,
    authenticated,
    version: "1.0.0",
    accountLabel: null,
    authMode: null,
    capabilities: {
      models: true,
      skills: true,
      customAgents: true,
      subagents: true,
      approvals: true,
    },
    error: null,
  };
}

describe("ProjectPicker runtime settings", () => {
  let container: HTMLDivElement;
  let root: Root;
  let checkClaudeStatus =
    vi.fn<ReturnType<typeof useClaudeSetupStore.getState>["checkStatus"]>();

  beforeEach(() => {
    resetRuntimeStoreForTests();
    resetProviderStoreForTests();
    useRuntimeStore.setState({
      accounts: {
        claude: account("claude", false),
        codex: account("codex", false),
      },
    });
    useProviderStore.setState({
      engineInstalled: true,
      cards: [
        {
          id: "siliconflow",
          kind: "third-party",
          name: "SiliconFlow",
          authenticated: true,
          isActive: true,
          accountLabel: "Qwen/Qwen2.5-7B-Instruct",
        },
      ],
      models: [
        {
          id: "Qwen/Qwen2.5-7B-Instruct",
          displayName: "Qwen",
          reasoningEfforts: ["medium"],
          isDefault: true,
        },
      ],
    });
    checkClaudeStatus = vi
      .fn<ReturnType<typeof useClaudeSetupStore.getState>["checkStatus"]>()
      .mockResolvedValue(undefined);
    useClaudeSetupStore.setState({ checkStatus: checkClaudeStatus });
    resetUpdateStoreForTests();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => [],
      })),
    );
    vi.mocked(check).mockReset();
    vi.mocked(check).mockResolvedValue(null);
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "list_default_projects") return [];
      if (command === "list_openai_compatible_credentials") return [];
      if (command === "check_claude_status") {
        return {
          installed: true,
          authenticated: true,
          binary_path: "claude",
          version: "1.0.0",
          provider_kind: "claude-code",
          account_email: null,
          provider_model: null,
          provider_base_url: null,
          claude_provider_configured: false,
          missing_git: false,
        };
      }
      return undefined;
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    resetRuntimeStoreForTests();
    resetProviderStoreForTests();
    resetUpdateStoreForTests();
    vi.unstubAllGlobals();
    useProjectStore.setState({ recentProjects: [] });
    useSettingsStore.setState({ uiLanguage: "en" });
  });

  it("localizes recent projects and the removal prompt without changing project names", async () => {
    useProjectStore.setState({
      recentProjects: [
        { name: "Paper", path: "/work/Paper", lastOpened: Date.now() },
      ],
    });
    await act(async () => root.render(<ProjectPicker />));
    expect(container.textContent).toContain("Recent Projects");
    await act(async () => useSettingsStore.setState({ uiLanguage: "zh" }));
    for (const label of ["新建项目", "打开文件夹", "最近项目", "刚刚更新"]) {
      expect(container.textContent).toContain(label);
    }
    expect(container.querySelector('input[placeholder="搜索"]')).toBeTruthy();
    expect(container.textContent).not.toMatch(
      /New Project|Open Folder|Recent Projects/,
    );
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[aria-label="移除 Paper"]')!
        .click();
    });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "从最近项目中移除“Paper”吗？项目文件会保留在磁盘上。",
    );
  });

  it("shows provider readiness separately from legacy runtime accounts", async () => {
    await act(async () => {
      root.render(<ProjectPicker />);
      await Promise.resolve();
    });

    expect(container.textContent).toContain("LocalPrism");
    expect(container.textContent).toContain(
      "AI-powered academic writing workspace",
    );
    expect(container.textContent).toContain("New Project");
    expect(container.textContent).toContain("Open Folder");
    const statusBar = container.querySelector('[data-testid="app-status-bar"]');
    expect(
      statusBar?.querySelector('[data-testid="language-switch"]'),
    ).not.toBeNull();
    expect(
      statusBar?.querySelector('[data-testid="check-for-updates"]'),
    ).not.toBeNull();
    expect(
      statusBar?.querySelector('[data-testid="beta-channel-toggle"]'),
    ).not.toBeNull();
    expect(
      container
        .querySelector("[data-testid='app-chrome-header']")
        ?.querySelector('[data-testid="language-switch"]'),
    ).toBeNull();
    expect(container.textContent).not.toContain("Getting Started");
    const header = container.querySelector("[data-testid='app-chrome-header']");
    expect(header?.querySelector('[data-testid="help-menu"]')).toBeInstanceOf(
      HTMLButtonElement,
    );
    expect(
      header
        ?.querySelector('[data-testid="help-menu"]')
        ?.getAttribute("aria-label"),
    ).toBe("Help");
    expect(header?.textContent).not.toContain("Settings");
    expect(
      container.querySelector('[data-testid="runtime-settings"]'),
    ).toBeNull();
    expect(checkClaudeStatus).not.toHaveBeenCalled();
  });

  it("keeps version, Beta, and the refresh check in the bottom bar", async () => {
    const download = vi.fn();
    vi.mocked(check).mockResolvedValue({
      version: "1.0.9-7",
      body: "beta",
      currentVersion: "1.0.9-6",
      download,
      install: vi.fn(),
      close: vi.fn(async () => undefined),
    } as never);

    await act(async () => {
      root.render(<ProjectPicker />);
      await Promise.resolve();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });

    const header = container.querySelector("[data-testid='app-chrome-header']");
    expect(header?.textContent).not.toContain("v1.0.9-6");
    expect(header?.querySelector("[data-testid='language-switch']")).toBeNull();
    expect(
      header?.querySelector("[data-testid='check-for-updates']"),
    ).toBeNull();
    expect(header?.textContent).not.toContain("Settings");
    expect(container.querySelector("[data-testid='update-prompt']")).toBeNull();
    expect(
      document.body.querySelector("[data-testid='update-available-dialog']"),
    ).toBeNull();
    expect(download).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("1.0.9-7");

    const bar = container.querySelector("[data-testid='app-status-bar']");
    expect(bar?.textContent).toContain("v1.0.9-6");
    expect(
      bar?.querySelector("[data-testid='check-for-updates']"),
    ).toBeTruthy();
    const beta = bar?.querySelector("[data-testid='beta-channel-toggle']");
    expect(beta?.getAttribute("aria-checked")).toBe("false");

    await act(async () => {
      if (beta instanceof HTMLButtonElement) beta.click();
      await Promise.resolve();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });

    expect(download).not.toHaveBeenCalled();
    expect(container.querySelector("[data-testid='update-prompt']")).toBeNull();
    const flash = container.querySelector("[data-testid='update-flash']");
    expect(flash?.textContent).toContain("1.0.9-7");
    expect(flash?.className).toMatch(/lp-update-flash/);
    const dialog = document.body.querySelector(
      "[data-testid='update-available-dialog']",
    );
    expect(dialog?.getAttribute("data-channel")).toBe("beta");
    expect(
      dialog?.querySelector("[data-testid='update-beta-badge']"),
    ).not.toBeNull();
    expect(
      dialog?.querySelector("[data-testid='update-dialog-download']"),
    ).not.toBeNull();
  });

  it("opens Settings from the start page gear and from Ctrl+,", async () => {
    await act(async () => {
      root.render(<ProjectPicker />);
      await Promise.resolve();
    });

    const gear = container.querySelector('[data-testid="chrome-settings"]');
    expect(gear).toBeInstanceOf(HTMLButtonElement);
    expect(gear?.getAttribute("aria-label")).toMatch(/settings/i);

    await act(async () => {
      if (gear instanceof HTMLButtonElement) gear.click();
    });
    expect(document.body.textContent).toContain("Settings");
    expect(
      document.body.querySelector('[data-testid="runtime-settings"]'),
    ).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new CustomEvent("localprism-open-settings"));
    });
    expect(
      document.body.querySelector('[data-testid="runtime-settings"]'),
    ).not.toBeNull();
  });
});
