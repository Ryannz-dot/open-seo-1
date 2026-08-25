import { sql } from "drizzle-orm";
import { index, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { projects } from "./app.schema";

const isoNow = sql`to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const timestampColumn = (name: string) => text(name);

export const reportShares = pgTable(
  "report_shares",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    sections: text("sections").notNull(),
    createdAt: timestampColumn("created_at").notNull().default(isoNow),
    expiresAt: timestampColumn("expires_at").notNull(),
    revokedAt: timestampColumn("revoked_at"),
    createdByUserId: text("created_by_user_id").notNull(),
  },
  (table) => [
    uniqueIndex("report_shares_token_hash_idx").on(table.tokenHash),
    index("report_shares_project_id_idx").on(table.projectId),
  ],
);
