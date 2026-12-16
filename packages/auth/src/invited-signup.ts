import type { PrismaClient } from "@rakazo/db";

/**
 * Fork server setting SIGNUP_BY_INVITATION=true: an address with a pending organization
 * invitation may create an account whatever the signup policy. Callers admit it only once the
 * mailbox is proven (an emailed code or a provider-verified email), so knowing an invited
 * address is not enough to take it.
 */
export async function invitedToSignUp(
  prisma: PrismaClient,
  email: string,
  source: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  if (source.SIGNUP_BY_INVITATION?.trim() !== "true") return false;
  const invitation = await prisma.invitation.findFirst({
    where: {
      email: { equals: email.trim(), mode: "insensitive" },
      status: "pending",
      expiresAt: { gt: new Date() },
    },
    select: { id: true },
  });
  return Boolean(invitation);
}
