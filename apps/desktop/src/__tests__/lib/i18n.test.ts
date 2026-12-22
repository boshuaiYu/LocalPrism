import { describe, expect, it } from "vitest";
import { BUILTIN_AGENT_PRESETS } from "@/lib/agent-presets";
import { skillPackDisplayName } from "@/lib/default-skill-packs";
import { translate } from "@/lib/i18n";

describe("translate", () => {
  it("uses singular only for a single English skill", () => {
    expect(translate("en", "env.skillCount", { count: 0 })).toBe("0 skills");
    expect(translate("en", "env.skillCount", { count: 1 })).toBe("1 skill");
    expect(translate("en", "env.skillCount", { count: 2 })).toBe("2 skills");
    expect(translate("zh", "env.skillCount", { count: 1 })).toBe("1 个技能");
  });

  it("keeps English settings labels and switches them to Chinese", () => {
    expect(translate("en", "settings.title")).toBe("Settings");
    expect(translate("zh", "settings.title")).toBe("设置");
    expect(translate("zh", "settings.providers")).toBe("服务商");
    expect(translate("en", "settings.preview")).toBe("Preview");
    expect(translate("zh", "settings.preview")).toBe("实验功能");
    expect(translate("zh", "settings.description")).toContain("实验功能");
    expect(translate("zh", "settings.description")).not.toContain("预览功能");
    expect(translate("en", "teach.previewBadge")).toBe("Preview");
    expect(translate("zh", "teach.previewBadge")).toBe("预览 · 超前功能");
    expect(translate("en", "teach.ask")).toBe("Ask AI");
    expect(translate("zh", "teach.ask")).toBe("问 AI");
    expect(translate("en", "teach.askLoading")).toBe("Loading history…");
    expect(translate("zh", "teach.askLoading")).toBe("正在载入历史…");
    expect(translate("en", "teach.sessionTitle")).toBe("Learn LaTeX");
    expect(translate("zh", "teach.sessionTitle")).toBe("边写边学");
    expect(translate("en", "chat.loadingHistory")).toBe(
      "Loading conversation…",
    );
    expect(translate("zh", "chat.loadingHistory")).toBe("正在载入对话…");
    expect(translate("zh", "chat.compress")).toBe("压缩更早的消息");
    expect(translate("en", "chat.scrollToBottom")).toBe("Scroll to latest");
    expect(translate("zh", "chat.scrollToBottom")).toBe("跳到最新");
    expect(translate("en", "onboarding.skip")).toBe("Skip");
    expect(translate("en", "onboarding.getStarted")).toBe("Get started");
    expect(translate("en", "help.takeTour")).toBe("Take a tour");
    expect(translate("zh", "help.takeTour")).toBe("查看引导");
    expect(translate("en", "help.menu")).toBe("Help");
    expect(translate("zh", "help.menu")).toBe("帮助");
    expect(translate("en", "help.tourNeedsProject")).toBe(
      "Open a project to take the tour.",
    );
    expect(translate("zh", "help.tourNeedsProject")).toBe(
      "打开项目后可查看引导",
    );
    expect(translate("en", "chrome.outline")).toBe("Outline");
    expect(translate("zh", "chrome.outline")).toBe("大纲");
    expect(translate("en", "chrome.environment")).toBe("Environment");
    expect(translate("zh", "chrome.environment")).toBe("环境");
    expect(translate("zh", "settings.environment")).toBe("环境");
    expect(translate("zh", "editor.openIn")).toBe("在编辑器中打开");
    expect(translate("en", "editor.openWith", { name: "Codex" })).toBe(
      "Open in Codex",
    );
    expect(translate("zh", "editor.openWith", { name: "Codex" })).toBe(
      "在 Codex 中打开",
    );
    expect(translate("en", "editor.choose")).toBe("Choose editor");
    expect(translate("zh", "editor.choose")).toBe("选择编辑器");
    expect(translate("zh", "env.pythonEnvironment")).toBe("Python 环境 (uv)");
    expect(translate("en", "agents.default")).toBe("Default");
    expect(translate("zh", "agents.default")).toBe("默认智能体");
  });

  it("translates the skills and agents tour in English and Chinese", () => {
    const keys = [
      "tour.skills.body",
      "tour.skillCategories.body",
      "tour.skillImport.body",
      "tour.agents.body",
      "tour.agentRoles.body",
      "tour.agentSkills.body",
      "tour.updates.body",
    ] as const;
    for (const key of keys) {
      expect(translate("en", key).length).toBeGreaterThan(10);
      expect(translate("zh", key).length).toBeGreaterThan(4);
      expect(translate("zh", key)).not.toBe(translate("en", key));
    }
    for (const id of [
      "paper-spine",
      "academic-research-skills",
      "nature-skills",
      "paper-humanizer-skill",
    ] as const) {
      const name = skillPackDisplayName(id);
      expect(translate("en", "tour.skillCategories.body")).toContain(name);
      expect(translate("zh", "tour.skillCategories.body")).toContain(name);
    }
    for (const preset of BUILTIN_AGENT_PRESETS) {
      expect(translate("en", "tour.agentRoles.body")).toContain(preset.name);
      expect(translate("zh", "tour.agentRoles.body")).toContain(preset.name);
      expect(translate("en", "tour.agentRoles.body")).toContain(
        preset.titleSecondary,
      );
      expect(translate("zh", "tour.agentRoles.body")).toContain(
        preset.titleSecondary,
      );
    }
    expect(translate("en", "tour.agentRoles.body").toLowerCase()).toContain(
      "settings list",
    );
    expect(translate("zh", "tour.agentRoles.body")).toContain("设置");
    expect(translate("en", "tour.agentSkills.body").toLowerCase()).toContain(
      "context",
    );
    expect(translate("zh", "tour.agentSkills.body")).toContain("上下文");
    expect(translate("en", "tour.updates.body").toLowerCase()).toContain(
      "checks for updates",
    );
    expect(translate("zh", "tour.updates.body")).toContain("检查更新");
    expect(translate("en", "tour.updates.body")).not.toContain("Beta");
    expect(translate("zh", "tour.updates.body")).not.toContain("Beta");
    expect(translate("en", "tour.skills.body").toLowerCase()).toContain(
      "callable",
    );
  });

  it("formats pack update summaries in English and Chinese", () => {
    const counts = { name: "nature-skills", added: 1, updated: 3, removed: 0 };
    expect(translate("zh", "skills.packUpdateSummary", counts)).toBe(
      "nature-skills · 新增 1 · 更新 3 · 移除 0",
    );
    expect(translate("en", "skills.packUpdateSummary", counts)).toBe(
      "nature-skills · Added 1 · Updated 3 · Removed 0",
    );
    expect(
      translate("zh", "skills.packUpdateLatest", { name: "nature-skills" }),
    ).toBe("nature-skills · 已是最新");
    expect(
      translate("en", "skills.packUpdateLatest", { name: "nature-skills" }),
    ).toBe("nature-skills · Already up to date");
    expect(translate("zh", "skills.packRowFailed")).toBe("更新失败");
    expect(translate("en", "skills.packRowFailed")).toBe("Update failed");
    expect(translate("zh", "skills.archiveTypeRejected")).toBe(
      "请选择 .zip、.tar.gz 或 .tgz 压缩包。",
    );
    expect(translate("en", "skills.archiveTypeRejected")).toBe(
      "Choose a .zip, .tar.gz, or .tgz archive.",
    );
  });

  it("interpolates named values", () => {
    expect(
      translate("en", "providers.signInTo", { name: "Claude Official" }),
    ).toBe("Sign in to Claude Official");
    expect(translate("zh", "chat.summaryMeta", { count: 4 })).toContain("4");
  });
});
