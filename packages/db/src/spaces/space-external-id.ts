import { ClientError } from "@rakazo/core";
import type { Prisma } from "../database/client.js";

export const SPACE_EXTERNAL_ID_MAX_LENGTH = 40;

export class SpaceExternalIdTakenError extends ClientError {
  constructor() {
    super("CONFLICT", "Another space already uses this ID");
    this.name = "SpaceExternalIdTakenError";
  }
}

class InvalidSpaceExternalIdError extends ClientError {
  constructor() {
    super("BAD_REQUEST", "Invalid space ID");
    this.name = "InvalidSpaceExternalIdError";
  }
}

/** Blank clears the ID. */
export function normalizeSpaceExternalId(externalId: string | null | undefined): string | null {
  const trimmed = externalId?.trim() ?? "";
  if (trimmed.length > SPACE_EXTERNAL_ID_MAX_LENGTH) throw new InvalidSpaceExternalIdError();
  return trimmed || null;
}

/**
 * Give a Space its ID, unique (ignoring case) among its organization's Spaces. Run inside a
 * transaction holding `lockOrganizationSpaces`, so two saves of the same ID cannot both pass.
 */
export async function assignSpaceExternalId(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; spaceId: string; externalId: string | null },
): Promise<void> {
  if (input.externalId) {
    const taken = await tx.space.findFirst({
      where: {
        organizationId: input.organizationId,
        id: { not: input.spaceId },
        externalId: { equals: input.externalId, mode: "insensitive" },
      },
      select: { id: true },
    });
    if (taken) throw new SpaceExternalIdTakenError();
  }
  await tx.space.update({
    where: { id: input.spaceId },
    data: { externalId: input.externalId },
  });
}
