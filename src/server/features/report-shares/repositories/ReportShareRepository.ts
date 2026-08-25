import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { reportShares } from "@/db/schema";

type ReportShare = typeof reportShares.$inferSelect;

async function insert(
  values: typeof reportShares.$inferInsert,
): Promise<ReportShare> {
  const [row] = await db.insert(reportShares).values(values).returning();
  if (!row) {
    throw new Error("Failed to insert report_share");
  }
  return row;
}

async function getByTokenHash(tokenHash: string): Promise<ReportShare | null> {
  const rows = await db
    .select()
    .from(reportShares)
    .where(eq(reportShares.tokenHash, tokenHash))
    .limit(1);
  return rows[0] ?? null;
}

async function listForProject(projectId: string): Promise<ReportShare[]> {
  return db
    .select()
    .from(reportShares)
    .where(eq(reportShares.projectId, projectId))
    .orderBy(desc(reportShares.createdAt));
}

async function revoke(
  shareId: string,
  projectId: string,
): Promise<ReportShare | null> {
  const now = new Date().toISOString();
  const [row] = await db
    .update(reportShares)
    .set({ revokedAt: now })
    .where(
      and(
        eq(reportShares.id, shareId),
        eq(reportShares.projectId, projectId),
        isNull(reportShares.revokedAt),
      ),
    )
    .returning();
  return row ?? null;
}

export const ReportShareRepository = {
  insert,
  getByTokenHash,
  listForProject,
  revoke,
};
