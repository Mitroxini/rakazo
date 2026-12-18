import { shareSpaceVaultItems } from "@rakazo/adapters";
import type { AdminCommand } from "./admin-command.js";

/** Moves what members saved in their own copy of a Space's vault into the one the Space shares. */
export const vaultShareSpacesCommand: AdminCommand = {
  path: ["vault", "share-spaces"],
  usage: "",
  flags: [],
  parse: (args) =>
    args.length
      ? null
      : async (context) => {
          const result = await shareSpaceVaultItems(context.prisma, context.secrets);
          const renamed = result.renamed.map(
            (item) => `  ${item.spaceId}: ${item.from} is now ${item.to}`,
          );
          return {
            text: [
              `Moved ${result.moved} item${result.moved === 1 ? "" : "s"} into shared Space vaults.`,
              ...(renamed.length ? ["Renamed, as the name was taken:", ...renamed] : []),
            ].join("\n"),
            json: result,
          };
        },
};
