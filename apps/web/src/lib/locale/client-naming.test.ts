import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { formatter } from "@lingui/format-po";
import { describe, expect, it } from "vitest";

// This fork calls a Space a "Client" in English UI copy. The rename lives only in the English
// catalog's translations, so code and ids stay as upstream has them.
const KEEPS_SPACE = new Set([
  // Disk space, not a Space.
  "Your computer's disk is nearly full. Free up space by removing build output and caches you no longer need.",
  // Sent to a bot as a request, not shown as a label.
  "Make a matching set of profile pictures for every other bot in this space. Ask me what style I'd like first. Then make one picture per bot, all at once, and show me the set. Once I'm happy, set each one as that bot's picture. Keep them here so I can swap one later.",
]);

describe("English catalog", () => {
  it("calls a Space a Client", async () => {
    const filename = fileURLToPath(
      new URL("../../../../../packages/i18n/locales/en/messages.po", import.meta.url),
    );
    const catalog = await formatter().parse(readFileSync(filename, "utf8"), {
      locale: "en",
      sourceLocale: "en",
      filename,
    });
    const stillSpace = Object.values(catalog)
      .map((entry) => entry.translation ?? "")
      .filter((text) => !KEEPS_SPACE.has(text))
      .filter((text) => /\bspaces?\b/i.test(text.replace(/\{\w+\}/g, "")));
    expect(stillSpace).toEqual([]);
  });
});
