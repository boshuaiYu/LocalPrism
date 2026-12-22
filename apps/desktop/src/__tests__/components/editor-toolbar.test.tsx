import { createRoot, type Root } from "react-dom/client";
import { act, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { EditorToolbar } from "@/components/workspace/editor/editor-toolbar";
import { useDocumentStore } from "@/stores/document-store";
import { useSettingsStore } from "@/stores/settings-store";

const editors = [
  { id: "cursor", name: "Cursor" },
  { id: "vscode", name: "VS Code" },
  { id: "codex", name: "Codex" },
];

function ToolbarHarness() {
  const editorView = useRef(null);
  return <EditorToolbar editorView={editorView} />;
}

if (typeof globalThis.PointerEvent === "undefined") {
  class PointerEventPolyfill extends MouseEvent {}
  globalThis.PointerEvent =
    PointerEventPolyfill as unknown as typeof PointerEvent;
}

function openMenu(button: HTMLElement) {
  const eventInit = { bubbles: true, cancelable: true, button: 0 };
  button.dispatchEvent(new PointerEvent("pointerdown", eventInit));
  button.dispatchEvent(new MouseEvent("mousedown", eventInit));
  button.click();
}

describe("EditorToolbar external editors", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.removeItem("localprism.preferredEditor");
    useSettingsStore.setState({ uiLanguage: "en" });
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockImplementation((command: string) => {
      if (command === "detect_editors") return Promise.resolve(editors);
      return Promise.resolve(null);
    });
    useDocumentStore.setState({
      projectRoot: "/work/paper",
      activeFileId: "main.tex",
      files: [
        {
          id: "main.tex",
          name: "main.tex",
          relativePath: "main.tex",
          absolutePath: "/work/paper/main.tex",
          type: "tex",
          isDirty: false,
        },
      ],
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
    vi.unstubAllGlobals();
    container.remove();
    localStorage.removeItem("localprism.preferredEditor");
    useSettingsStore.setState({ uiLanguage: "en" });
    useDocumentStore.setState({
      projectRoot: null,
      activeFileId: "",
      files: [],
    });
  });

  it("keeps the current file and external editor beside a working tools popover", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const name = "chapter-with-a-long-filename.tex";
    useDocumentStore.setState({
      files: [
        {
          ...useDocumentStore.getState().files[0]!,
          name,
          relativePath: `parts/${name}`,
        },
      ],
    });
    const initialVim = useSettingsStore.getState().vimMode;
    await act(async () => root.render(<ToolbarHarness />));
    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="More editor tools"]',
    )!;
    expect(
      container.querySelector(`[title="parts/${name}"]`)?.textContent,
    ).toBe(name);
    expect(
      container.querySelector('button[title="Choose editor"]'),
    ).toBeTruthy();
    await act(async () => trigger.click());
    const tools = document.querySelector('[data-slot="popover-content"]')!;
    expect(tools.textContent).toContain("Insert or edit citation");
    const vim = tools.querySelector<HTMLButtonElement>(
      'button[title="Toggle Vim mode"]',
    )!;
    await act(async () => vim.click());
    expect(useSettingsStore.getState().vimMode).toBe(!initialVim);
    await act(async () => useSettingsStore.setState({ vimMode: initialVim }));
  });

  it("opens Codex from the primary button and keeps distinct editor marks", async () => {
    root.render(<ToolbarHarness />);

    const button = await vi.waitFor(() => {
      const node = container.querySelector('button[title="Open in Codex"]');
      if (!(node instanceof HTMLButtonElement)) {
        throw new Error("open button missing");
      }
      return node;
    });
    const triggerIcon = button.querySelector('[data-editor-icon="codex"]');
    expect(triggerIcon?.querySelectorAll("img")).toHaveLength(2);
    expect(triggerIcon?.className).toContain("overflow-hidden");
    expect(triggerIcon?.className).toContain("size-4");
    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalledWith("detect_editors");
    });

    button.click();

    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalledWith("open_in_editor", {
        editorId: "codex",
        projectPath: "/work/paper",
        filePath: "main.tex",
        line: undefined,
      });
    });

    const menu = container.querySelector('button[title="Choose editor"]');
    if (!(menu instanceof HTMLButtonElement)) {
      throw new Error("editor menu missing");
    }
    openMenu(menu);

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain("Cursor");
      expect(document.body.textContent).toContain("VS Code");
      expect(document.body.textContent).toContain("Codex");
    });

    const item = (name: string) => {
      const node = [
        ...document.body.querySelectorAll('[role="menuitem"]'),
      ].find((entry) => entry.textContent?.includes(name));
      if (!(node instanceof HTMLElement)) {
        throw new Error(`${name} menu item missing`);
      }
      return node;
    };

    expect(
      item("Cursor").querySelector('[data-editor-icon="cursor"]'),
    ).toBeTruthy();
    expect(item("Cursor").querySelector("img")).toBeNull();
    expect(
      item("VS Code").querySelector('img[data-editor-icon="vscode"]'),
    ).toBeTruthy();
    const codexImages = [
      ...(item("Codex")
        .querySelector('[data-editor-icon="codex"]')
        ?.querySelectorAll("img") ?? []),
    ];
    expect(codexImages.map((img) => img.getAttribute("src"))).toEqual([
      expect.stringContaining("codex-app-light"),
      expect.stringContaining("codex-app-dark"),
    ]);
    expect(codexImages[0]?.className).toContain("dark:hidden");
    expect(codexImages[1]?.className).toContain("dark:block");
    for (const img of codexImages) {
      expect(img.className).toContain("size-4");
      expect(img.className).toContain("scale-[1.4]");
    }
    expect(
      item("Codex").querySelector('[data-editor-icon="codex"]')?.className,
    ).toContain("overflow-hidden");
  });

  it("remembers the editor chosen from the menu", async () => {
    root.render(<ToolbarHarness />);

    const menu = await vi.waitFor(() => {
      const node = container.querySelector('button[title="Choose editor"]');
      if (!(node instanceof HTMLButtonElement)) {
        throw new Error("editor menu missing");
      }
      return node;
    });
    openMenu(menu);

    const cursor = await vi.waitFor(() => {
      const node = [
        ...document.body.querySelectorAll('[role="menuitem"]'),
      ].find((entry) => entry.textContent?.includes("Cursor"));
      if (!(node instanceof HTMLElement)) {
        throw new Error("Cursor menu item missing");
      }
      return node;
    });
    cursor.click();

    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalledWith("open_in_editor", {
        editorId: "cursor",
        projectPath: "/work/paper",
        filePath: "main.tex",
        line: undefined,
      });
      expect(
        container.querySelector('button[title="Open in Cursor"]'),
      ).toBeTruthy();
    });
    expect(localStorage.getItem("localprism.preferredEditor")).toBe("cursor");
  });

  it("uses the first installed editor when Codex is not installed", async () => {
    vi.mocked(invoke).mockImplementation((command: string) => {
      if (command === "detect_editors") {
        return Promise.resolve([
          { id: "cursor", name: "Cursor" },
          { id: "vscode", name: "VS Code" },
        ]);
      }
      return Promise.resolve(null);
    });
    root.render(<ToolbarHarness />);

    const button = await vi.waitFor(() => {
      const node = container.querySelector('button[title="Open in Cursor"]');
      if (!(node instanceof HTMLButtonElement)) {
        throw new Error("fallback button missing");
      }
      return node;
    });
    button.click();
    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalledWith("open_in_editor", {
        editorId: "cursor",
        projectPath: "/work/paper",
        filePath: "main.tex",
        line: undefined,
      });
    });
    expect(localStorage.getItem("localprism.preferredEditor")).toBeNull();
  });

  it("uses Chinese labels for the split button", async () => {
    useSettingsStore.setState({ uiLanguage: "zh" });
    root.render(<ToolbarHarness />);

    await vi.waitFor(() => {
      expect(
        container.querySelector('button[title="在 Codex 中打开"]'),
      ).toBeTruthy();
      expect(
        container.querySelector('button[title="选择编辑器"]'),
      ).toBeTruthy();
    });
  });

  it("shows a hint instead of an empty menu when nothing is installed", async () => {
    vi.mocked(invoke).mockImplementation((command: string) => {
      if (command === "detect_editors") return Promise.resolve([]);
      return Promise.resolve(null);
    });
    root.render(<ToolbarHarness />);

    const button = await vi.waitFor(() => {
      const node = container.querySelector('button[title="Choose editor"]');
      if (!(node instanceof HTMLButtonElement)) {
        throw new Error("editor menu missing");
      }
      return node;
    });
    expect(container.querySelector("button[disabled]")).toBeTruthy();
    openMenu(button);

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain("No editors found");
    });
    expect(document.body.textContent).not.toContain("Cursor");
  });
});
