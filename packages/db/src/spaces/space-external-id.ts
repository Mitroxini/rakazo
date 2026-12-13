import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import { withTransactionRetry } from "../database/transaction-retry.js";
import {
  CannotRenameSpaceAsNonOwnerError,
  lockOrganizationSpaces,
  SpaceDeletionInProgressError,
  SpaceNotFoundError,
} from "./spaces.js";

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

/** Owner only, like renaming. */
export async function setSpaceExternalIdForMember(
  prisma: PrismaClient,
  input: { userId: string; spaceId: string; externalId: string | null },
): Promise<{ id: string; externalId: string | null }> {
  const externalId = normalizeSpaceExternalId(input.externalId);
  return withTransactionRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const membership = await tx.spaceMember.findUnique({
          where: { spaceId_userId: { spaceId: input.spaceId, userId: input.userId } },
          select: { organizationId: true, role: true, space: { select: { deletingAt: true } } },
        });
        if (!membership) throw new SpaceNotFoundError();
        if (membership.role !== "owner") throw new CannotRenameSpaceAsNonOwnerError();
        if (membership.space.deletingAt) throw new SpaceDeletionInProgressError();
        await lockOrganizationSpaces(tx, membership.organizationId);
        await assignSpaceExternalId(tx, {
          organizationId: membership.organizationId,
          spaceId: input.spaceId,
          externalId,
        });
        return { id: input.spaceId, externalId };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ),
  );
}
