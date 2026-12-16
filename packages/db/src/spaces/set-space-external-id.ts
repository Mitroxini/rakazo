import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import { withTransactionRetry } from "../database/transaction-retry.js";
import { assignSpaceExternalId, normalizeSpaceExternalId } from "./space-external-id.js";
import {
  CannotRenameSpaceAsNonOwnerError,
  lockOrganizationSpaces,
  SpaceDeletionInProgressError,
  SpaceNotFoundError,
} from "./spaces.js";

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
