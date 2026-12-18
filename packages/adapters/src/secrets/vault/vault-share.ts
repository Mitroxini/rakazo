import type { SecretStore } from "@rakazo/adapter-kit";
import { commandVariableName } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { sharedSpaceVaults, spaceVaultKeeper } from "@rakazo/db";
import { vaultRow } from "./vault-access.js";
import { openVaultValue, sealVaultValue } from "./vault-values.js";

const NAME_LENGTH = 64;

/**
 * Moves the items each member saved in a Space's own vault into the vault its members share, so
 * turning SHARED_SPACE_VAULTS on loses nothing. A name the shared vault already holds gets the
 * first free "-N" suffix. Each value is sealed again, as it is bound to the member it was under.
 * Runs as an operator command; running it again moves only what is left.
 */
export async function shareSpaceVaultItems(
  prisma: PrismaClient,
  secretStore: SecretStore,
): Promise<{ moved: number; renamed: Array<{ spaceId: string; from: string; to: string }> }> {
  if (!sharedSpaceVaults()) throw new Error("SHARED_SPACE_VAULTS is not set to true");
  const spaces = await prisma.vaultCredential.findMany({
    where: { spaceId: { not: null } },
    distinct: ["spaceId"],
    select: { spaceId: true },
  });
  let moved = 0;
  const renamed: Array<{ spaceId: string; from: string; to: string }> = [];
  for (const { spaceId } of spaces) {
    if (!spaceId) continue;
    const keeper = await spaceVaultKeeper(prisma, spaceId);
    if (!keeper) continue;
    const rows = await prisma.vaultCredential.findMany({
      where: { spaceId, userId: { not: keeper } },
      select: { ...vaultRow, name: true },
      orderBy: { createdAt: "asc" },
    });
    for (const row of rows) {
      const plaintext = await openVaultValue(prisma, secretStore, row);
      const ciphertext = await sealVaultValue(
        prisma,
        secretStore,
        { id: row.id, userId: keeper, spaceId },
        plaintext,
        {
          operationId: row.id,
          traceId: row.id,
          userId: keeper,
          spaceId,
          signal: new AbortController().signal,
        },
      );
      const name = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "user" WHERE id = ${keeper} FOR UPDATE`;
        const kept = await tx.vaultCredential.findMany({
          where: { spaceId, userId: keeper },
          select: { name: true },
        });
        const name = freeName(
          row.name,
          kept.map((item) => item.name),
        );
        const { count } = await tx.vaultCredential.updateMany({
          where: { id: row.id, ciphertext: row.ciphertext },
          data: { userId: keeper, name, ciphertext },
        });
        if (count !== 1) throw new Error(`Vault item ${row.id} changed while moving; run again`);
        const item = { credentialId: row.id };
        await tx.vaultCredentialLimit.updateMany({ where: item, data: { userId: keeper } });
        await tx.vaultCredentialBot.updateMany({ where: item, data: { userId: keeper } });
        return name;
      });
      moved++;
      if (name !== row.name) renamed.push({ spaceId, from: row.name, to: name });
    }
  }
  return { moved, renamed };
}

/** The name, or the first "-N" form of it that neither it nor its exported variable is taken. */
export function freeName(name: string, taken: readonly string[]): string {
  const names = new Set(taken);
  const variables = new Set(taken.map(commandVariableName));
  const free = (candidate: string) =>
    !names.has(candidate) && !variables.has(commandVariableName(candidate));
  if (free(name)) return name;
  for (let suffix = 2; ; suffix++) {
    const tail = `-${suffix}`;
    const candidate = `${name.slice(0, NAME_LENGTH - tail.length)}${tail}`;
    if (free(candidate)) return candidate;
  }
}
