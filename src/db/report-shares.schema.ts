import { sql } from "drizzle-orm";
import { index, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { projects } from "./app.schema";

export const reportShares = sqliteTable(
  "report_shares",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    // JSON array of enabled section keys, e.g. ["ranks","audit","gsc","ai_sov"]
    sections: text("sections").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    expiresAt: text("expires_at").notNull(),
    revokedAt: text("revoked_at"),
    createdByUserId: text("created_by_user_id").notNull(),
  },
  (table) => [
    uniqueIndex("report_shares_token_hash_idx").on(table.tokenHash),
    index("report_shares_project_id_idx").on(table.projectId),
  ],
);
