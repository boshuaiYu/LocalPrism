import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { AgentLibrary } from "@/components/agents/agent-library";
import { emptyAgentProfile, useAgentStore } from "@/stores/agent-store";
import { useProviderStore } from "@/stores/provider-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useSkillStore } from "@/stores/skill-store";
import type { AgentProfile, RuntimeSkill } from "@/runtime/types";

const invokeMock = vi.mocked(invoke);

function skill(
  folder: string,
  scope: "user" | "project",
  overrides: Partial<RuntimeSkill> = {},
): RuntimeSkill {
  return {
    id: `claude:${scope}:${folder}`,
    name: folder,
    description: `${folder} skill`,
    folder,
    sourcePath: `/skills/${scope}/${folder}`,
    targets: [{ runtime: "claude", scope }],
    managed: true,
    compatibleRuntimes: ["claude"],
    enabled: true,
    discoveryError: null,
    ...overrides,
  };
}

const catalog: RuntimeSkill[] = [
  skill("academic-polish", "user", { name: "Academic Polish" }),
  skill("writing-clarity", "user", { name: "Writing Clarity" }),
  skill("citation-check", "user", { name: "Citation Check" }),
  skill("zotero-cite", "user", { name: "Zotero Cite" }),
  skill("humanizer-academic", "user", { name: "Humanizer Academic" }),
  skill("latex-guard", "project", { name: "Latex Guard" }),
];

function installedAgent(): AgentProfile {
  return {
    ...emptyAgentProfile("claude", "user"),
    id: "existing",
    name: "Existing Agent",
    description: "Already saved",
    sourcePath: "/agents/existing.md",
  };
}

function button(parent: ParentNode, text: string) {
  const match = [...parent.querySelectorAll("button")].find(
    (element) => element.textContent === text,
  );
  if (!match) throw new Error(`Missing button: ${text}`);
  return match;
}

async function click(parent: ParentNode, text: string) {
  await act(async () => button(parent, text).click());
}

async function fill(selector: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(selector);
  if (!input) throw new Error(`Missing input: ${selector}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("AgentLibrary", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockImplementation((command: string, args?: unknown) => {
      if (command === "skill_list") return Promise.resolve(catalog);
      if (command === "list_agents") return Promise.resolve([]);
      if (command === "save_agent") {
        return Promise.resolve((args as { profile: AgentProfile }).profile);
      }
      return Promise.resolve([]);
    });
    useAgentStore.setState({ agents: [], loading: false, error: null });
    useSettingsStore.setState({ uiLanguage: "en" });
    useSkillStore.setState({
      skills: [],
      loading: false,
      error: null,
    });
    useProviderStore.setState({ models: [] });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    useSettingsStore.setState({ uiLanguage: "en" });
  });

  async function renderLibrary(agents: AgentProfile[] = []) {
    invokeMock.mockResolvedValueOnce(agents);
    await act(async () => {
      root.render(<AgentLibrary projectPath="/papers/demo" />);
    });
  }

  it("confirms the saved name and scope, then closes only a successfully deleted editor", async () => {
    await renderLibrary([installedAgent()]);
    await click(container, "Edit");
    await fill("#agent-name", "Unsaved rename");
    await click(container, "Delete");
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Existing Agent");
    expect(dialog.textContent).toContain("User");
    expect(dialog.textContent).toContain("cannot be undone");
    expect(document.activeElement).toBe(button(dialog, "Cancel"));
    await click(dialog, "Cancel");
    expect(invokeMock).not.toHaveBeenCalledWith(
      "delete_agent",
      expect.anything(),
    );
    expect(
      container.querySelector<HTMLInputElement>("#agent-name")?.value,
    ).toBe("Unsaved rename");

    await click(container, "Delete");
    invokeMock.mockRejectedValueOnce("Permission denied");
    await click(document.querySelector('[role="dialog"]')!, "Delete");
    expect(document.body.textContent).toContain("Permission denied");
    expect(
      container.querySelector<HTMLInputElement>("#agent-name")?.value,
    ).toBe("Unsaved rename");

    await click(document.querySelector('[role="dialog"]')!, "Cancel");
    expect(document.body.textContent).not.toContain("Permission denied");
    await click(container, "Delete");
    let finishDeletion!: () => void;
    invokeMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishDeletion = resolve;
        }),
    );
    await click(document.querySelector('[role="dialog"]')!, "Delete");
    expect(button(container, "Save agent").disabled).toBe(true);
    await act(async () => finishDeletion());
    expect(invokeMock).toHaveBeenCalledWith("delete_agent", {
      runtime: "claude",
      scope: "user",
      agentId: "existing",
      projectPath: "/papers/demo",
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(container.querySelector("[data-testid='agent-editor']")).toBeNull();
    expect(container.textContent).not.toContain("Save agent");
    expect(container.textContent).not.toContain("Existing Agent");
  });

  it("keeps an editor with the same file ID in a different scope", async () => {
    const user = installedAgent();
    const project = {
      ...user,
      scope: "project" as const,
      name: "Project Agent",
    };
    await renderLibrary([project, user]);
    const rows = container.querySelectorAll(
      '[data-tour="tour-agent-list"] > li',
    );
    await click(rows[1], "Edit");
    await fill("#agent-name", "中文名称");
    await click(rows[0], "Delete");
    invokeMock.mockResolvedValueOnce(undefined).mockResolvedValueOnce([user]);
    await click(document.querySelector('[role="dialog"]')!, "Delete");
    await click(container, "Save agent");
    expect(invokeMock).toHaveBeenCalledWith(
      "save_agent",
      expect.objectContaining({
        profile: expect.objectContaining({
          id: user.id,
          scope: "user",
          name: "中文名称",
        }),
        overwrite: true,
      }),
    );
  });

  it("keeps long names and unbroken descriptions inside the card, leaving room for actions", async () => {
    const name = `QA-B9C-${"LongDisplayName0123456789".repeat(5)}`;
    await renderLibrary([
      { ...installedAgent(), name, description: "a".repeat(200) },
    ]);
    const title = container.querySelector(
      '[data-tour="tour-agent-list"] li p',
    )!;
    expect(title.getAttribute("title")).toBe(name);
    expect(title.classList.contains("truncate")).toBe(true);
    expect(title.parentElement?.classList.contains("min-w-0")).toBe(true);
    expect(
      button(container, "Delete").parentElement?.classList.contains("shrink-0"),
    ).toBe(true);
  });

  it("generates a valid file ID for a Chinese display name and keeps it stable on retry", async () => {
    await renderLibrary();
    await click(container, "New agent");
    await fill("#agent-name", "中文验收测试助手");
    const id =
      container.querySelector<HTMLInputElement>("#agent-id")!.placeholder;
    expect(id).toMatch(/^[a-z0-9_-]+$/);
    invokeMock.mockRejectedValueOnce("Write failed");
    await click(container, "Save agent");
    expect(container.textContent?.match(/Write failed/g)).toHaveLength(1);
    await click(container, "Save agent");
    const saves = invokeMock.mock.calls.filter(
      ([command]) => command === "save_agent",
    );
    expect(saves).toHaveLength(2);
    for (const [, args] of saves) {
      expect(args).toMatchObject({
        profile: { id, name: "中文验收测试助手" },
        overwrite: false,
      });
    }
  });

  it("validates explicit file IDs in Chinese before saving and clears errors on cancel", async () => {
    useSettingsStore.setState({ uiLanguage: "zh" });
    await renderLibrary();
    await click(container, "新建智能体");
    await fill("#agent-name", "My Reviewer");
    const id = container.querySelector<HTMLInputElement>("#agent-id")!;
    expect(id.placeholder).toBe("my-reviewer");
    for (const invalid of ["../test", "名称", "con", "com9", "pack_agent"]) {
      await fill("#agent-id", invalid);
      expect(id.getAttribute("aria-invalid")).toBe("true");
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "文件 ID",
      );
      expect(button(container, "保存智能体").disabled).toBe(true);
    }
    expect(invokeMock).not.toHaveBeenCalledWith(
      "save_agent",
      expect.anything(),
    );
    await fill("#agent-id", "my-reviewer_2");
    invokeMock.mockRejectedValueOnce(
      "Agent 'my-reviewer_2' already exists at /agents/my-reviewer_2.md. Pass overwrite=true to replace it.",
    );
    await click(container, "保存智能体");
    expect(invokeMock).toHaveBeenCalledWith(
      "save_agent",
      expect.objectContaining({
        profile: expect.objectContaining({
          id: "my-reviewer_2",
          name: "My Reviewer",
        }),
      }),
    );
    expect(container.textContent).toContain("请更换 ID 或勾选覆盖");
    expect(container.textContent).not.toContain("overwrite=true");
    await click(container, "取消");
    expect(container.textContent).not.toContain("请更换 ID 或勾选覆盖");
    await click(container, "新建智能体");
    expect(
      container.querySelector<HTMLInputElement>("#agent-name")?.value,
    ).toBe("");
    expect(container.textContent).not.toContain("请更换 ID 或勾选覆盖");
    expect(useAgentStore.getState().error).toBeNull();
  });

  it("shows three bilingual presets and custom create when no agents exist", async () => {
    await act(async () => {
      root.render(<AgentLibrary projectPath="/papers/demo" />);
    });

    await vi.waitFor(() => {
      expect(
        container.querySelector("[data-testid='agent-preset-empty']"),
      ).toBeTruthy();
    });
    const empty = container.querySelector("[data-testid='agent-preset-empty']");
    expect(empty?.textContent).toContain("论文抛光机");
    expect(empty?.textContent).toContain("Polish Lab");
    expect(empty?.textContent).toContain("你是一个学术 LaTeX 文本润色的智能体");
    expect(empty?.textContent).toContain("AI消除器");
    expect(empty?.textContent).toContain("De-AI");
    expect(empty?.textContent).toContain("你是一个学术文本去模板化的智能体");
    expect(empty?.textContent).toContain("毒舌审稿官");
    expect(empty?.textContent).toContain("Review Duo");
    expect(empty?.textContent).toContain("可执行");
    expect(
      container.querySelector("[data-testid='agent-preset-custom']"),
    ).toBeTruthy();
  });

  it("hides preset cards when the built-in agents are already installed", async () => {
    const installed = ["academic-polish", "de-ai", "peer-review"].map((id) => ({
      ...installedAgent(),
      id,
      name: id,
    }));
    invokeMock.mockImplementation((command: string) => {
      if (command === "list_agents") return Promise.resolve(installed);
      return Promise.resolve([]);
    });

    await act(async () => {
      root.render(<AgentLibrary />);
    });

    await vi.waitFor(() => {
      expect(container.textContent).toContain("academic-polish");
    });
    expect(
      container.querySelector("[data-testid='agent-preset-empty']"),
    ).toBeNull();
  });

  it("keeps a card for a built-in preset that was deleted", async () => {
    const installed = ["academic-polish", "de-ai"].map((id) => ({
      ...installedAgent(),
      id,
      name: id,
    }));
    invokeMock.mockImplementation((command: string) => {
      if (command === "list_agents") return Promise.resolve(installed);
      return Promise.resolve([]);
    });

    await act(async () => {
      root.render(<AgentLibrary />);
    });

    await vi.waitFor(() => {
      expect(
        container.querySelector("[data-testid='agent-preset-peer-review']"),
      ).toBeTruthy();
    });
    expect(container.textContent).toContain(
      "Built-in presets you can add back.",
    );
    expect(
      container.querySelector("[data-testid='agent-preset-academic-polish']"),
    ).toBeNull();
    expect(
      container.querySelector("[data-testid='agent-preset-de-ai']"),
    ).toBeNull();
  });

  it("fills the editor from the polish preset and saves matched skills only", async () => {
    await act(async () => {
      root.render(<AgentLibrary projectPath="/papers/demo" />);
    });
    const polish = await vi.waitFor(() => {
      const node = container.querySelector(
        "[data-testid='agent-preset-academic-polish']",
      );
      if (!(node instanceof HTMLButtonElement)) {
        throw new Error("polish preset missing");
      }
      return node;
    });

    await act(async () => {
      polish.click();
    });

    const name = await vi.waitFor(() => {
      const node = container.querySelector("#agent-name");
      if (!(node instanceof HTMLInputElement) || node.value !== "论文抛光机") {
        throw new Error("preset name not applied");
      }
      return node;
    });
    const description = container.querySelector("#agent-description");
    const instructions = container.querySelector("#agent-instructions");
    expect(name.value).toBe("论文抛光机");
    expect(description).toBeInstanceOf(HTMLInputElement);
    expect((description as HTMLInputElement).value).toContain(
      "你是一个学术 LaTeX 文本润色的智能体",
    );
    expect(instructions).toBeInstanceOf(HTMLTextAreaElement);
    expect((instructions as HTMLTextAreaElement).value).toContain(
      "你是一个学术 LaTeX 论文润色的智能体",
    );
    expect((instructions as HTMLTextAreaElement).value).toContain(
      "原样保留 LaTeX",
    );

    await vi.waitFor(() => {
      expect(checkboxFor("Academic Polish").checked).toBe(true);
    });
    expect(checkboxFor("Writing Clarity").checked).toBe(true);
    expect(checkboxFor("Citation Check").checked).toBe(false);
    expect(checkboxFor("Zotero Cite").checked).toBe(false);
    expect(checkboxFor("Humanizer Academic").checked).toBe(false);
    expect(container.textContent).not.toContain("Latex Guard");

    const save = [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Save agent"),
    );
    expect(save).toBeInstanceOf(HTMLButtonElement);
    await act(async () => {
      (save as HTMLButtonElement).click();
    });

    await vi.waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith(
        "save_agent",
        expect.objectContaining({
          overwrite: false,
          projectPath: "/papers/demo",
          profile: expect.objectContaining({
            id: "academic-polish",
            name: "论文抛光机",
            scope: "user",
            runtime: "claude",
            skillIds: ["academic-polish", "writing-clarity"],
          }),
        }),
      );
    });
    const saved = invokeMock.mock.calls.find(
      ([command]) => command === "save_agent",
    )?.[1] as { profile: AgentProfile };
    expect(saved.profile.instructions).toContain("原样保留 LaTeX");
    expect(saved.profile.description).toContain(
      "你是一个学术 LaTeX 文本润色的智能体",
    );
    expect(saved.profile.skillIds).not.toEqual(
      expect.arrayContaining(["citation-check", "zotero-cite", "latex-guard"]),
    );
  });

  it("opens a blank editor from custom create", async () => {
    await act(async () => {
      root.render(<AgentLibrary />);
    });
    const custom = await vi.waitFor(() => {
      const node = container.querySelector(
        "[data-testid='agent-preset-custom']",
      );
      if (!(node instanceof HTMLButtonElement)) {
        throw new Error("custom create missing");
      }
      return node;
    });
    await act(async () => {
      custom.click();
    });
    const name = await vi.waitFor(() => {
      const node = container.querySelector("#agent-name");
      if (!(node instanceof HTMLInputElement)) {
        throw new Error("name input missing");
      }
      return node;
    });
    expect(name.value).toBe("");
    const instructions = container.querySelector("#agent-instructions");
    expect((instructions as HTMLTextAreaElement).value).toBe("");
  });

  it("does not attach citation skills when creating the peer review preset", async () => {
    await act(async () => {
      root.render(<AgentLibrary projectPath="/papers/demo" />);
    });
    const review = await vi.waitFor(() => {
      const node = container.querySelector(
        "[data-testid='agent-preset-peer-review']",
      );
      if (!(node instanceof HTMLButtonElement)) {
        throw new Error("peer review preset missing");
      }
      return node;
    });
    await act(async () => {
      review.click();
    });

    const name = await vi.waitFor(() => {
      const node = container.querySelector("#agent-name");
      if (!(node instanceof HTMLInputElement) || node.value !== "毒舌审稿官") {
        throw new Error("peer review name not applied");
      }
      return node;
    });
    expect(name.value).toBe("毒舌审稿官");
    const instructions = container.querySelector("#agent-instructions");
    expect((instructions as HTMLTextAreaElement).value).toContain(
      "你是一个论文审稿的智能体",
    );
    await vi.waitFor(() => {
      expect(container.textContent).toContain("0 selected");
    });
    expect(checkboxFor("Zotero Cite").checked).toBe(false);
    expect(checkboxFor("Citation Check").checked).toBe(false);
    expect(checkboxFor("Academic Polish").checked).toBe(false);
  });
});

function checkboxFor(labelText: string): HTMLInputElement {
  const label = [...document.body.querySelectorAll("label")].find((node) =>
    node.textContent?.includes(labelText),
  );
  const input = label?.querySelector('input[type="checkbox"]');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`checkbox missing for ${labelText}`);
  }
  return input;
}
