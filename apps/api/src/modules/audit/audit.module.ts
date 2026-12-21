import { Global, Injectable, Module } from '@nestjs/common';
import { AuditSeverity, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface RecordAuditInput {
  actorId?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  severity?: AuditSeverity;
  ipAddress?: string | null;
  userAgent?: string | null;
  details?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(input: RecordAuditInput): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        severity: input.severity ?? AuditSeverity.INFO,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        details: (input.details ?? {}) as Prisma.InputJsonValue,
      },
    });
  }

  async listLogs(params: {
    action?: string;
    severity?: AuditSeverity;
    actorId?: string;
    limit?: number;
  }) {
    const limit = Math.min(Math.max(params.limit ?? 100, 1), 250);
    const rows = await this.prisma.auditLog.findMany({
      where: {
        ...(params.action ? { action: { contains: params.action, mode: 'insensitive' } } : {}),
        ...(params.severity ? { severity: params.severity } : {}),
        ...(params.actorId ? { actorId: params.actorId } : {}),
      },
      include: {
        actor: {
          select: { email: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return rows.map((row) => ({
      id: row.id,
      actorId: row.actorId,
      actorEmail: row.actor?.email ?? null,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      severity: row.severity,
      ipAddress: row.ipAddress,
      details: row.details,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}

@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
