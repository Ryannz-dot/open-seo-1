import { getAuditScratchpad } from "@/server/features/audit/AuditScratchpad";
import { AuditRepository } from "@/server/features/audit/repositories/AuditRepository";

/** Persist scratchpad link edges before the DO is destroyed. Idempotent. */
export async function flushAuditLinks(auditId: string, origin: string) {
  const scratchpad = getAuditScratchpad(auditId);
  const links = await scratchpad.exportAllLinks();
  await AuditRepository.insertAuditLinks(auditId, origin, links);
}
