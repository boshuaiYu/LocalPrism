import type { MessageKey } from "@/lib/i18n";
import { useChatLayoutStore } from "@/stores/chat-layout-store";

export type ProductTourStatus = "pending" | "completed" | "skipped";

/**
 * Bump when the tour steps change so a completed or skipped older tour
 * shows once more.
 * 1 was the home-screen tour.
 * 2 was the LaTeX workspace tour.
 * 3 adds Skills, Agents, and the update-check control.
 */
export const PRODUCT_TOUR_VERSION = 3;

export const PRODUCT_TOUR_EVENT = "localprism-product-tour";

/** Cues the workspace already knows how to follow. Not a second tour system. */
export type ProductTourCue =
  | "close-overlays"
  | "open-skills"
  | "open-agents"
  | "show-chat"
  | "open-agent-menu"
  /** End of a tour. Listeners put back the chrome captured before it. */
  | "restore-workspace";

export type ProductTourStepId =
  | "files"
  | "zotero"
  | "latex"
  | "chat"
  | "pdf"
  | "skills"
  | "skill-categories"
  | "skill-import"
  | "agents"
  | "agent-roles"
  | "agent-skills"
  | "updates";

export interface ProductTourStep {
  id: ProductTourStepId;
  /**
   * `data-tour` values on controls this step actually mounts.
   * First visible match wins.
   */
  anchors: readonly string[];
  /** Raw CSS selectors tried after `anchors`, only for mounted controls. */
  selectors?: readonly string[];
  titleKey: MessageKey;
  bodyKey: MessageKey;
  /** Run when the step becomes active so the hotspot is on screen. */
  enter?: readonly ProductTourCue[];
  /** Clicking the hotspot advances, after the control's own click handler. */
  advanceOnTargetClick?: boolean;
}

export const PRODUCT_TOUR_STEPS: readonly ProductTourStep[] = [
  {
    id: "files",
    anchors: ["tour-files"],
    titleKey: "tour.files.title",
    bodyKey: "tour.files.body",
    enter: ["close-overlays"],
  },
  {
    id: "zotero",
    anchors: ["tour-zotero"],
    titleKey: "tour.zotero.title",
    bodyKey: "tour.zotero.body",
    enter: ["close-overlays"],
  },
  {
    id: "latex",
    anchors: ["tour-latex"],
    titleKey: "tour.latex.title",
    bodyKey: "tour.latex.body",
    enter: ["close-overlays"],
  },
  {
    id: "chat",
    anchors: ["tour-chat"],
    titleKey: "tour.chat.title",
    bodyKey: "tour.chat.body",
    enter: ["close-overlays"],
  },
  {
    id: "pdf",
    anchors: ["tour-pdf"],
    titleKey: "tour.pdf.title",
    bodyKey: "tour.pdf.body",
    enter: ["close-overlays"],
  },
  {
    id: "skills",
    anchors: ["tour-skills"],
    titleKey: "tour.skills.title",
    bodyKey: "tour.skills.body",
    enter: ["close-overlays"],
    advanceOnTargetClick: true,
  },
  {
    id: "skill-categories",
    anchors: ["tour-skill-categories"],
    titleKey: "tour.skillCategories.title",
    bodyKey: "tour.skillCategories.body",
    enter: ["open-skills"],
  },
  {
    id: "skill-import",
    anchors: ["tour-skill-import"],
    titleKey: "tour.skillImport.title",
    bodyKey: "tour.skillImport.body",
    enter: ["open-skills"],
  },
  {
    id: "agents",
    anchors: ["tour-agents-open"],
    titleKey: "tour.agents.title",
    bodyKey: "tour.agents.body",
    enter: ["close-overlays"],
    advanceOnTargetClick: true,
  },
  {
    id: "agent-roles",
    anchors: ["tour-agent-list"],
    titleKey: "tour.agentRoles.title",
    bodyKey: "tour.agentRoles.body",
    enter: ["open-agents"],
  },
  {
    id: "agent-skills",
    anchors: ["tour-agent-switch"],
    titleKey: "tour.agentSkills.title",
    bodyKey: "tour.agentSkills.body",
    enter: ["close-overlays", "show-chat"],
  },
  {
    id: "updates",
    anchors: ["tour-updates"],
    selectors: ['[data-testid="check-for-updates"]'],
    titleKey: "tour.updates.title",
    bodyKey: "tour.updates.body",
    enter: ["close-overlays"],
  },
];

export type TourSettingsTab = "runtimes" | "skills" | "agents";

/** Panels the tour may open, so finish and skip can put the workspace back. */
export interface TourWorkspaceChrome {
  skillsOpen: boolean;
  settingsOpen: boolean;
  settingsTab: TourSettingsTab;
  chatVisible: boolean;
  /** True only when this tour called show-chat while chat was hidden. */
  tourOpenedChat: boolean;
  agentMenuOpen: boolean;
}

export function initialTourWorkspaceChrome(
  partial: Partial<TourWorkspaceChrome> = {},
): TourWorkspaceChrome {
  return {
    skillsOpen: false,
    settingsOpen: false,
    settingsTab: "runtimes",
    chatVisible: false,
    tourOpenedChat: false,
    agentMenuOpen: false,
    ...partial,
  };
}

export function applyProductTourCue(
  chrome: TourWorkspaceChrome,
  cue: ProductTourCue,
): TourWorkspaceChrome {
  switch (cue) {
    case "close-overlays":
      return {
        ...chrome,
        skillsOpen: false,
        settingsOpen: false,
        settingsTab: "runtimes",
        agentMenuOpen: false,
        chatVisible: chrome.tourOpenedChat ? false : chrome.chatVisible,
        tourOpenedChat: false,
      };
    case "open-skills":
      return {
        ...chrome,
        skillsOpen: true,
        settingsOpen: false,
        settingsTab: "runtimes",
        agentMenuOpen: false,
      };
    case "open-agents":
      return {
        ...chrome,
        skillsOpen: false,
        settingsOpen: true,
        settingsTab: "agents",
        agentMenuOpen: false,
      };
    case "show-chat":
      if (chrome.chatVisible) return chrome;
      return { ...chrome, chatVisible: true, tourOpenedChat: true };
    case "open-agent-menu":
      return { ...chrome, agentMenuOpen: true };
    case "restore-workspace":
      return chrome;
  }
}

/** Re-dispatch these until a lazy panel or the composer has mounted. */
export const PRODUCT_TOUR_CUE_RETRY_MS = [50, 150, 400, 800] as const;

const PRODUCT_TOUR_RETRY_CUES = new Set<ProductTourCue>([
  "open-skills",
  "open-agents",
  "show-chat",
  "open-agent-menu",
]);

export function productTourRetryCues(step: ProductTourStep): ProductTourCue[] {
  return (step.enter ?? []).filter((cue) => PRODUCT_TOUR_RETRY_CUES.has(cue));
}

export function normalizeProductTourStatus(value: unknown): ProductTourStatus {
  return value === "completed" || value === "skipped" ? value : "pending";
}

/**
 * A stored tour counts only for the current version. Older completions and
 * skips become pending so the latest workspace tour can show once.
 */
export function resolveStoredProductTour(
  storedVersion: unknown,
  status: unknown,
): ProductTourStatus {
  if (storedVersion !== PRODUCT_TOUR_VERSION) return "pending";
  return normalizeProductTourStatus(status);
}

/** Auto-show only until the user finishes or skips. */
export function shouldAutoShowProductTour(status: unknown): boolean {
  return normalizeProductTourStatus(status) === "pending";
}

/**
 * A manual replay must not put a finished tour back to pending.
 * A tour that is still pending records skip or finish, same as first run.
 */
export function productTourStatusAfterDismiss(
  stored: ProductTourStatus,
  outcome: "completed" | "skipped",
  manualReplay: boolean,
): ProductTourStatus {
  if (manualReplay && stored !== "pending") return stored;
  return outcome;
}

export function productTourAfterNext(
  index: number,
  stepCount = PRODUCT_TOUR_STEPS.length,
): { index: number; status: ProductTourStatus } {
  if (index >= stepCount - 1) {
    return { index: Math.max(0, stepCount - 1), status: "completed" };
  }
  return { index: index + 1, status: "pending" };
}

export function productTourAfterBack(index: number): number {
  return Math.max(0, index - 1);
}

export function productTourAfterSkip(): ProductTourStatus {
  return "skipped";
}

export const PRODUCT_TOUR_REPLAY_EVENT = "localprism:replay-product-tour";

type ReplayListener = () => void;
const replayListeners = new Set<ReplayListener>();
let replaySerial = 0;
let dismissedReplaySerial = 0;

function emitProductTourReplay(): void {
  for (const listener of replayListeners) listener();
}

/** Ask the mounted workspace tour to start again. Does not touch settings. */
export function requestProductTourReplay(): void {
  replaySerial += 1;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(PRODUCT_TOUR_REPLAY_EVENT));
  }
  emitProductTourReplay();
}

export function dismissProductTourReplay(): void {
  if (dismissedReplaySerial === replaySerial) return;
  dismissedReplaySerial = replaySerial;
  emitProductTourReplay();
}

export function isProductTourReplayRequested(): boolean {
  return replaySerial > dismissedReplaySerial;
}

export function productTourReplaySerial(): number {
  return replaySerial;
}

export function subscribeProductTourReplay(
  listener: ReplayListener,
): () => void {
  replayListeners.add(listener);
  return () => replayListeners.delete(listener);
}

let abandonToken = 0;

export function resetProductTourReplayForTests(): void {
  replaySerial = 0;
  dismissedReplaySerial = 0;
  abandonToken += 1;
  resetTourChromeBaseline();
  emitProductTourReplay();
}

/**
 * Drop a replay and put back the chrome captured when the tour appeared.
 * Does not write `productTour`, so a still-pending first run stays pending.
 */
export function endProductTourSession(): void {
  abandonToken += 1;
  finishAbandonedProductTour(
    { ...readTourChromeBaseline() },
    isProductTourReplayRequested(),
  );
}

/** StrictMode replays the unmount cleanup; a remount cancels the abandon. */
export function cancelAbandonedProductTour(): void {
  abandonToken += 1;
}

export function abandonProductTourOnUnmount(
  snapshot: TourChromeBaseline,
  replayWasActive: boolean,
): void {
  const frozen = { ...snapshot };
  const token = ++abandonToken;
  queueMicrotask(() => {
    if (token !== abandonToken) return;
    finishAbandonedProductTour(frozen, replayWasActive);
  });
}

function finishAbandonedProductTour(
  snapshot: TourChromeBaseline,
  replayWasActive: boolean,
): void {
  if (
    snapshot.chatVisible !== undefined &&
    useChatLayoutStore.getState().visible !== snapshot.chatVisible
  ) {
    useChatLayoutStore.getState().setVisible(snapshot.chatVisible);
  }
  if (tourChromeHasSnapshot(readTourChromeBaseline())) {
    dispatchProductTourCue("restore-workspace");
  }
  if (replayWasActive && isProductTourReplayRequested()) {
    dismissProductTourReplay();
  }
  if (tourChromeHasSnapshot(snapshot) || replayWasActive) {
    resetTourChromeBaseline();
  }
  setProductTourOverlayActive(false);
}

function tourChromeHasSnapshot(snapshot: TourChromeBaseline): boolean {
  return (
    snapshot.chatVisible !== undefined ||
    snapshot.skillsOpen !== undefined ||
    snapshot.settingsOpen !== undefined ||
    snapshot.settingsTab !== undefined ||
    snapshot.agentMenuOpen !== undefined
  );
}

export type TourChromeBaseline = {
  skillsOpen?: boolean;
  settingsOpen?: boolean;
  settingsTab?: TourSettingsTab;
  chatVisible?: boolean;
  agentMenuOpen?: boolean;
};

let tourChromeBaseline: TourChromeBaseline | null = null;

export function resetTourChromeBaseline(): void {
  tourChromeBaseline = null;
}

export function rememberTourChrome(partial: TourChromeBaseline): void {
  captureTourChromeBaseline(partial);
}

function captureTourChromeBaseline(partial: TourChromeBaseline): void {
  if (!tourChromeBaseline) tourChromeBaseline = {};
  for (const key of Object.keys(partial) as (keyof TourChromeBaseline)[]) {
    if (tourChromeBaseline[key] !== undefined) continue;
    const value = partial[key];
    if (value === undefined) continue;
    tourChromeBaseline[key] = value as never;
  }
}

export function readTourChromeBaseline(): TourChromeBaseline {
  return tourChromeBaseline ?? {};
}

/**
 * First cue of a tour records the chrome the user already had.
 * `restore-workspace` returns that snapshot and does not overwrite it.
 */
export function prepareTourCue(
  cue: ProductTourCue,
  current: TourChromeBaseline,
): TourChromeBaseline | null {
  if (cue === "restore-workspace") return readTourChromeBaseline();
  captureTourChromeBaseline(current);
  return null;
}

export function dispatchProductTourCue(cue: ProductTourCue): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(PRODUCT_TOUR_EVENT, { detail: cue }));
}

function tourAttributeSelector(anchor: string): string | null {
  if (!/^[a-z0-9-]+$/i.test(anchor)) return null;
  return `[data-tour="${anchor}"]`;
}

export function productTourSelectors(step: ProductTourStep): string[] {
  const anchors = step.anchors.flatMap((anchor) => {
    const selector = tourAttributeSelector(anchor);
    return selector ? [selector] : [];
  });
  return [...anchors, ...(step.selectors ?? [])];
}

function tourStyleHides(style: CSSStyleDeclaration): boolean {
  if (
    style.display === "none" ||
    style.visibility === "hidden" ||
    style.visibility === "collapse"
  ) {
    return true;
  }
  return Number.parseFloat(style.opacity) === 0;
}

export function isVisibleTourElement(node: Element): node is HTMLElement {
  if (!(node instanceof HTMLElement)) return false;
  const view = node.ownerDocument.defaultView ?? window;
  let current: HTMLElement | null = node;
  while (current) {
    if (tourStyleHides(view.getComputedStyle(current))) return false;
    current = current.parentElement;
  }
  const rect = node.getBoundingClientRect();
  return rect.width >= 2 && rect.height >= 2;
}

/** First on-screen match. Zero-size placeholders are skipped. */
export function findProductTourElement(
  step: ProductTourStep,
  root: ParentNode = document,
): HTMLElement | null {
  for (const selector of productTourSelectors(step)) {
    let nodes: NodeListOf<Element>;
    try {
      nodes = root.querySelectorAll(selector);
    } catch {
      continue;
    }
    for (const node of nodes) {
      if (isVisibleTourElement(node)) return node;
    }
  }
  return null;
}

/** True when the click landed on this step's hotspot, even before layout. */
export function productTourClickAdvances(
  step: ProductTourStep,
  target: EventTarget | null,
  root: ParentNode = document,
): boolean {
  if (!step.advanceOnTargetClick || !(target instanceof Node)) return false;
  for (const selector of productTourSelectors(step)) {
    let nodes: NodeListOf<Element>;
    try {
      nodes = root.querySelectorAll(selector);
    } catch {
      continue;
    }
    for (const node of nodes) {
      if (node.contains(target)) return true;
    }
  }
  return false;
}

export interface TourShieldRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/**
 * Blocks the workspace. A hole is left only when the step advances by
 * clicking its own control; every other step covers the viewport.
 */
export function productTourShieldRects(
  viewport: { width: number; height: number },
  hole: { top: number; left: number; width: number; height: number } | null,
): TourShieldRect[] {
  const width = Math.max(0, viewport.width);
  const height = Math.max(0, viewport.height);
  if (width === 0 || height === 0) return [];
  const full: TourShieldRect = { top: 0, left: 0, width, height };
  if (!hole) return [full];
  const top = Math.max(0, Math.min(height, hole.top));
  const left = Math.max(0, Math.min(width, hole.left));
  const right = Math.max(left, Math.min(width, hole.left + hole.width));
  const bottom = Math.max(top, Math.min(height, hole.top + hole.height));
  if (right - left < 2 || bottom - top < 2) return [full];
  const rects: TourShieldRect[] = [];
  if (top > 0) rects.push({ top: 0, left: 0, width, height: top });
  const band = bottom - top;
  if (left > 0) rects.push({ top, left: 0, width: left, height: band });
  if (right < width) {
    rects.push({ top, left: right, width: width - right, height: band });
  }
  if (bottom < height) {
    rects.push({ top: bottom, left: 0, width, height: height - bottom });
  }
  return rects;
}

const TOUR_CARD_MARGIN = 16;
const TOUR_CARD_GAP = 12;

export function productTourCardPosition(
  rect: TourShieldRect,
  viewport: { width: number; height: number },
  card: { width: number; height: number },
): { top: number; left: number; place: "above" | "below" | "left" | "right" } {
  const maxLeft = viewport.width - card.width - TOUR_CARD_MARGIN;
  const maxTop = viewport.height - card.height - TOUR_CARD_MARGIN;
  const left = Math.max(TOUR_CARD_MARGIN, Math.min(rect.left, maxLeft));
  const below = rect.top + rect.height + TOUR_CARD_GAP;
  const above = rect.top - card.height - TOUR_CARD_GAP;
  if (below <= maxTop) return { top: below, left, place: "below" };
  if (above >= TOUR_CARD_MARGIN) return { top: above, left, place: "above" };

  // Tall panels such as the skill pack list leave space beside the target.
  const top = Math.max(TOUR_CARD_MARGIN, Math.min(rect.top, maxTop));
  const right = rect.left + rect.width + TOUR_CARD_GAP;
  const before = rect.left - card.width - TOUR_CARD_GAP;
  if (right <= maxLeft) return { top, left: right, place: "right" };
  if (before >= TOUR_CARD_MARGIN) return { top, left: before, place: "left" };

  return rect.top > viewport.height - rect.top - rect.height
    ? { top: TOUR_CARD_MARGIN, left, place: "above" }
    : { top: Math.max(TOUR_CARD_MARGIN, maxTop), left, place: "below" };
}

let overlayActive = false;
const overlayListeners = new Set<() => void>();

export function setProductTourOverlayActive(active: boolean): void {
  if (overlayActive === active) return;
  overlayActive = active;
  for (const listener of overlayListeners) listener();
}

export function subscribeProductTourOverlay(listener: () => void): () => void {
  overlayListeners.add(listener);
  return () => overlayListeners.delete(listener);
}

export function isProductTourOverlayActive(): boolean {
  return overlayActive;
}
