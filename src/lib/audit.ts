import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";

export interface AuditEntry {
  userId: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: Prisma.InputJsonValue;
  ip?: string;
}

/** Audit writes must not break the user action they describe; failures are logged. */
export async function writeAudit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        userId: entry.userId,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        metadata: entry.metadata,
        ip: entry.ip,
      },
    });
  } catch (error) {
    console.error("Failed to write audit log", error);
  }
}
