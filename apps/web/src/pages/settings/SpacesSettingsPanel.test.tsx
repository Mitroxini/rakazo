// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SpacesSettingsPanel } from "./SpacesSettingsPanel";

const spaces = [
  { id: "space-a", name: "Acme Corp" },
  { id: "space-b", name: "Beta LLC" },
  { id: "space-c", name: "acme holdings" },
];

async function render(ui: ReactNode) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(ui);
  });
  return {
    container,
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    },
  };
}

function searchInput(container: HTMLElement) {
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Search spaces"]');
  if (!input) throw new Error("Missing Search spaces");
  return input;
}

async function typeInto(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("shows a search field even with only two spaces", async () => {
  const { container, cleanup } = await render(
    <SpacesSettingsPanel
      spaces={spaces.slice(0, 2)}
      onOpenSpace={() => undefined}
      onNewSpace={() => undefined}
    />,
  );
  try {
    expect(searchInput(container)).toBeTruthy();
    expect(container.textContent).toContain("Acme Corp");
    expect(container.textContent).toContain("Beta LLC");
    expect(container.textContent).toContain("New private space");
  } finally {
    await cleanup();
  }
});

it("filters spaces by name case-insensitively as the user types", async () => {
  const { container, cleanup } = await render(
    <SpacesSettingsPanel spaces={spaces} onOpenSpace={() => undefined} />,
  );
  try {
    await typeInto(searchInput(container), "ACME");
    expect(container.textContent).toContain("Acme Corp");
    expect(container.textContent).toContain("acme holdings");
    expect(container.querySelector('[aria-label="Manage Beta LLC"]')).toBeNull();
  } finally {
    await cleanup();
  }
});

it("shows an empty state when nothing matches, and clears on Escape or the clear control", async () => {
  const { container, cleanup } = await render(
    <SpacesSettingsPanel spaces={spaces} onOpenSpace={() => undefined} />,
  );
  try {
    await typeInto(searchInput(container), "zzz");
    expect(container.textContent).toContain("No matching spaces");
    expect(container.querySelector('[aria-label="Manage Acme Corp"]')).toBeNull();

    const clear = container.querySelector<HTMLButtonElement>('button[aria-label="Clear"]');
    expect(clear).toBeTruthy();
    await act(async () => clear!.click());
    expect(searchInput(container).value).toBe("");
    expect(container.textContent).toContain("Acme Corp");
    expect(container.textContent).not.toContain("No matching spaces");

    await typeInto(searchInput(container), "zzz");
    expect(container.textContent).toContain("No matching spaces");
    await act(async () => {
      searchInput(container).dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(searchInput(container).value).toBe("");
    expect(container.textContent).toContain("Beta LLC");
  } finally {
    await cleanup();
  }
});

it("opens the space chosen from filtered results", async () => {
  const onOpenSpace = vi.fn();
  const { container, cleanup } = await render(
    <SpacesSettingsPanel spaces={spaces} onOpenSpace={onOpenSpace} />,
  );
  try {
    await typeInto(searchInput(container), "beta");
    const row = container.querySelector<HTMLButtonElement>('button[aria-label="Manage Beta LLC"]');
    expect(row).toBeTruthy();
    await act(async () => row!.click());
    expect(onOpenSpace).toHaveBeenCalledWith("space-b");
  } finally {
    await cleanup();
  }
});
