import { Ticket } from '@/domain/entities/Ticket.ts';
import { listUpcomingNotifications } from '@/domain/notification.ts';
import type { TicketRepository } from '@/infrastructure/repositories/TicketRepository.ts';
import type { NotificationSchedulerService } from '@/infrastructure/services/notification/NotificationSchedulerService.ts';
import { CloudLogger } from '@/shared/logging/CloudLogger.ts';
import { LogCategory } from '@/shared/logging/types.ts';
import { AppError, DatabaseError } from '@/shared/errors/index.ts';
import { ErrorCodes } from '@/shared/errors/ErrorCodes.ts';
import { getErrorMessage, toErrorInfo } from '@/shared/utils/errorUtils.ts';

export interface TicketUpsertResult {
  ticket: Ticket;
  previousTicket: Ticket | null;
  hasChanges: boolean;
  error?: string;
}

export interface TicketCollectionResult {
  status: 'success' | 'error';
  ticketsFound: number;
  newTickets?: number;
  updatedTickets?: number;
  unchangedTickets?: number;
  failedTickets?: number;
  executionDurationMs: number;
  errorDetails?: {
    message: string;
    stack?: string;
  };
  sourceResults: SourceResult[];
  scheduledNotifications: NotificationSchedulingSummary;
}

export interface SourceResult {
  serviceName: string;
  status: 'success' | 'failed';
  ticketsFound: number;
  error?: string;
}

export interface NotificationSchedulingSummary {
  created: number;
  alreadyExists: number;
  failed: number;
  notScheduled: number;
}

export interface TicketSite {
  serviceName: string;
  collectTickets: () => Promise<Ticket[]>;
}

export type SiteCollectionResult =
  | { serviceName: string; status: 'success'; tickets: Ticket[] }
  | { serviceName: string; status: 'failed'; tickets: []; error: string };

export interface CollectTicketsDeps {
  sites: TicketSite[];
  ticketRepository: Pick<
    TicketRepository,
    'findByIds' | 'upsertMany' | 'upsert' | 'findByStatusIn'
  >;
  notificationSchedulerService: Pick<NotificationSchedulerService, 'scheduleNotification'> | null;
  now: () => Date;
}

export async function collectTickets(
  deps: CollectTicketsDeps,
): Promise<TicketCollectionResult> {
  const startTime = Date.now();
  const sessionId = crypto.randomUUID();

  if (!deps.notificationSchedulerService) {
    CloudLogger.warning(
      'Notification scheduler is not configured; notifications are not scheduled',
      {
        category: LogCategory.NOTIFICATION,
        context: { sessionId },
      },
    );
  }

  try {
    await scheduleUpcomingNotifications(deps, sessionId, 'before_collection');
  } catch (error) {
    CloudLogger.warning('Failed to schedule notifications before collection', {
      category: LogCategory.NOTIFICATION,
      context: { sessionId, stage: 'before_collection' },
      error: toErrorInfo(error, undefined, true),
    });
  }

  let collected: {
    tickets: Ticket[];
    upsertResults: TicketUpsertResult[];
    sourceResults: SourceResult[];
  } | null = null;
  let collectionError: unknown = null;
  try {
    const siteResults = await collectFromSites(deps.sites);
    const tickets = siteResults.flatMap((result) => result.tickets);
    const upsertResults = await upsertCollectedTickets(deps, tickets);
    collected = { tickets, upsertResults, sourceResults: siteResults.map(toSourceResult) };
  } catch (error) {
    collectionError = error;
  }

  let scheduledNotifications: NotificationSchedulingSummary;
  try {
    scheduledNotifications = await scheduleUpcomingNotifications(
      deps,
      sessionId,
      'after_collection',
    );
  } catch (error) {
    CloudLogger.error('Failed to schedule notifications', {
      category: LogCategory.NOTIFICATION,
      context: { sessionId, stage: 'after_collection' },
      error: toErrorInfo(error, undefined, true),
    });
    throw toCollectionError(collectionError ?? error, sessionId, startTime);
  }

  if (!collected) {
    throw toCollectionError(collectionError, sessionId, startTime);
  }
  const { tickets, upsertResults, sourceResults } = collected;
  const failedSources = sourceResults
    .filter((result) => result.status === 'failed')
    .map((result) => result.serviceName);
  const executionDuration = Date.now() - startTime;

  const statistics = calculateStatistics(upsertResults);

  const summaryMessage =
    `Ticket collection completed: ${statistics.newTickets} new, ${statistics.updatedTickets} updated, ${statistics.unchangedTickets} unchanged, ${statistics.failedTickets} failed`;

  CloudLogger.info(summaryMessage, {
    category: LogCategory.TICKET_COLLECTION,
    metrics: {
      totalProcessed: tickets.length,
      successCount: statistics.newTickets + statistics.updatedTickets +
        statistics.unchangedTickets,
      failureCount: statistics.failedTickets,
      unknownPatterns: 0,
      processingTimeMs: executionDuration,
      successRate: tickets.length > 0
        ? (tickets.length - statistics.failedTickets) / tickets.length
        : 1.0,
    },
    context: {
      sessionId,
    },
    data: {
      sources: sourceResults,
    },
  });

  const failureMessages: string[] = [];

  if (failedSources.length > 0) {
    failureMessages.push(
      `[TicketCollectionUseCase] Scraping failed for sources: ${failedSources.join(', ')}`,
    );
    CloudLogger.error('Ticket collection failed for some sources', {
      category: LogCategory.TICKET_COLLECTION,
      context: { sessionId, stage: 'after_collection' },
      metadata: { failedSources },
      error: {
        code: ErrorCodes.SCRAPING_SERVICE_ERROR,
        details: failureMessages[0],
        recoverable: true,
      },
    });
  }

  if (scheduledNotifications.failed > 0) {
    const message =
      `[TicketCollectionUseCase] Notification scheduling failed: ${scheduledNotifications.failed} notifications`;
    failureMessages.push(message);
    CloudLogger.error('Notification scheduling failed after ticket collection', {
      category: LogCategory.NOTIFICATION,
      context: { sessionId, stage: 'after_collection' },
      error: { code: ErrorCodes.CLOUD_TASKS_ERROR, details: message, recoverable: true },
    });
  }

  if (failureMessages.length > 0) {
    throw new AppError(
      failureMessages.join('; '),
      failedSources.length > 0 ? ErrorCodes.SCRAPING_SERVICE_ERROR : ErrorCodes.CLOUD_TASKS_ERROR,
      undefined,
      { sessionId, failedSources, scheduledNotifications },
    );
  }

  return {
    status: 'success',
    ticketsFound: tickets.length,
    newTickets: statistics.newTickets,
    updatedTickets: statistics.updatedTickets,
    unchangedTickets: statistics.unchangedTickets,
    failedTickets: statistics.failedTickets,
    executionDurationMs: executionDuration,
    sourceResults,
    scheduledNotifications,
  };
}

export function collectFromSites(sites: TicketSite[]): Promise<SiteCollectionResult[]> {
  return Promise.all(sites.map(async ({ serviceName, collectTickets }) => {
    try {
      return { serviceName, status: 'success', tickets: await collectTickets() };
    } catch (error) {
      CloudLogger.error('Scraping service failed', {
        category: LogCategory.TICKET_COLLECTION,
        context: { stage: 'individual_service_scraping' },
        metadata: { serviceName },
        error: toErrorInfo(error, ErrorCodes.SCRAPING_SERVICE_ERROR, true),
      });
      return { serviceName, status: 'failed', tickets: [], error: getErrorMessage(error) };
    }
  }));
}

function toSourceResult(result: SiteCollectionResult): SourceResult {
  return result.status === 'success'
    ? { serviceName: result.serviceName, status: 'success', ticketsFound: result.tickets.length }
    : {
      serviceName: result.serviceName,
      status: 'failed',
      ticketsFound: 0,
      error: result.error,
    };
}

function toCollectionError(error: unknown, sessionId: string, startTime: number): AppError {
  const executionDuration = Date.now() - startTime;

  if (error instanceof DatabaseError) {
    const appError = new AppError(
      `[TicketCollectionUseCase] Database operation failed: ${error.message}`,
      ErrorCodes.TICKET_COLLECTION_FAILED,
      error,
      { sessionId, executionDurationMs: executionDuration },
    );

    CloudLogger.error('Ticket collection service error', {
      category: LogCategory.TICKET_COLLECTION,
      error: {
        details: appError.message,
        recoverable: true,
      },
    });
    return appError;
  }

  const appError = new AppError(
    `[TicketCollectionUseCase] Ticket collection failed: ${getErrorMessage(error)}`,
    ErrorCodes.USECASE_EXECUTION_FAILED,
    error instanceof Error ? error : undefined,
    { sessionId, executionDurationMs: executionDuration },
  );

  CloudLogger.error('Ticket collection failed', {
    category: LogCategory.TICKET_COLLECTION,
    error: {
      details: appError.message,
      recoverable: false,
    },
  });
  return appError;
}

async function upsertCollectedTickets(
  deps: CollectTicketsDeps,
  tickets: Ticket[],
): Promise<TicketUpsertResult[]> {
  if (tickets.length === 0) {
    return [];
  }

  const ticketIds = tickets.map((ticket) => ticket.id);
  const existingTicketsMap = await deps.ticketRepository.findByIds(ticketIds);

  const ticketsToUpsert: Ticket[] = [];
  const unchangedResults: TicketUpsertResult[] = [];
  const ticketMetadataMap = new Map<string, { original: Ticket; existing: Ticket | null }>();

  for (const ticket of tickets) {
    const existingTicket = existingTicketsMap.get(ticket.id) || null;

    const ticketToUpsert = existingTicket ? existingTicket.mergeWith(ticket) : ticket;

    if (existingTicket && ticketToUpsert.hasSameBusinessData(existingTicket)) {
      unchangedResults.push({
        ticket,
        previousTicket: existingTicket,
        hasChanges: false,
      });
    } else {
      ticketsToUpsert.push(ticketToUpsert);
      ticketMetadataMap.set(ticketToUpsert.id, {
        original: ticket,
        existing: existingTicket,
      });
    }
  }

  const upsertResults: TicketUpsertResult[] = [...unchangedResults];

  if (ticketsToUpsert.length > 0) {
    try {
      const upsertedTickets = await deps.ticketRepository.upsertMany(ticketsToUpsert);

      for (const upsertedTicket of upsertedTickets) {
        const metadata = ticketMetadataMap.get(upsertedTicket.id);
        if (metadata) {
          const result: TicketUpsertResult = {
            ticket: upsertedTicket,
            previousTicket: metadata.existing,
            hasChanges: true,
          };
          upsertResults.push(result);
          logTicketUpsertResult(result);
        }
      }
    } catch (error) {
      CloudLogger.warning('Bulk upsert failed, falling back to individual upserts', {
        category: LogCategory.TICKET_COLLECTION,
        error: toErrorInfo(error, undefined, true),
        metadata: {
          ticketCount: ticketsToUpsert.length,
          fallbackReason: 'bulk_upsert_failed',
        },
      });

      for (const ticket of ticketsToUpsert) {
        try {
          const metadata = ticketMetadataMap.get(ticket.id);
          const upsertedTicket = await deps.ticketRepository.upsert(ticket);
          const result: TicketUpsertResult = {
            ticket: upsertedTicket,
            previousTicket: metadata?.existing || null,
            hasChanges: true,
          };
          upsertResults.push(result);
          logTicketUpsertResult(result);
        } catch (individualError) {
          CloudLogger.error(`Failed to process ticket (ID: ${ticket.id})`, {
            category: LogCategory.TICKET_COLLECTION,
            context: { ticketId: ticket.id },
            error: toErrorInfo(individualError, undefined, true),
          });
          upsertResults.push({
            ticket: ticket,
            previousTicket: null,
            hasChanges: false,
            error: getErrorMessage(individualError),
          });
        }
      }
    }
  }

  for (const unchangedResult of unchangedResults) {
    logTicketUpsertResult(unchangedResult);
  }

  return upsertResults;
}

async function scheduleUpcomingNotifications(
  deps: CollectTicketsDeps,
  sessionId: string,
  stage: 'before_collection' | 'after_collection',
): Promise<NotificationSchedulingSummary> {
  const tickets = await deps.ticketRepository.findByStatusIn(['before_sale']);
  const upcoming = listUpcomingNotifications(tickets, deps.now());
  const summary: NotificationSchedulingSummary = {
    created: 0,
    alreadyExists: 0,
    failed: 0,
    notScheduled: 0,
  };
  const scheduler = deps.notificationSchedulerService;

  for (const notification of upcoming) {
    if (notification.notificationTime.getTime() <= deps.now().getTime()) continue;
    if (!scheduler) {
      summary.notScheduled++;
      continue;
    }
    try {
      const result = await scheduler.scheduleNotification(notification);
      if (result === 'created') summary.created++;
      else summary.alreadyExists++;
    } catch (error) {
      summary.failed++;
      const payload = {
        category: LogCategory.NOTIFICATION,
        context: { ticketId: notification.ticketId, sessionId, stage },
        metadata: {
          notificationType: notification.notificationType,
          notificationTime: notification.notificationTime.toISOString(),
        },
        error: toErrorInfo(error, undefined, true),
      };
      if (stage === 'after_collection') {
        CloudLogger.error('Failed to schedule notification', payload);
      } else {
        CloudLogger.warning('Failed to schedule notification', payload);
      }
    }
  }

  CloudLogger.info(
    `Notifications scheduled (${stage}): ${summary.created} created, ${summary.alreadyExists} already existed, ${summary.failed} failed, ${summary.notScheduled} not scheduled`,
    {
      category: LogCategory.NOTIFICATION,
      context: { sessionId, stage },
      data: { result: summary },
    },
  );
  return summary;
}

function logTicketUpsertResult(result: TicketUpsertResult): void {
  const { ticket, previousTicket, hasChanges, error } = result;

  if (error) {
    return;
  }

  let action: string;
  if (!previousTicket) {
    action = 'created';
  } else if (!hasChanges) {
    action = 'unchanged';
  } else {
    action = 'updated';
  }

  const logPayload = {
    category: LogCategory.TICKET_COLLECTION,
    context: {
      ticketId: ticket.id,
      matchName: ticket.matchName,
      stage: 'upsert',
    },
    data: {
      updated: {
        id: ticket.id,
        matchName: ticket.matchName,
        saleStatus: ticket.saleStatus,
        saleStartDate: ticket.saleStartDate?.toISOString(),
        saleEndDate: ticket.saleEndDate?.toISOString(),
        venue: ticket.venue ?? undefined,
        ticketTypes: ticket.ticketTypes,
        ticketUrl: ticket.ticketUrl ?? undefined,
      },
      ...(previousTicket && {
        existing: {
          id: previousTicket.id,
          matchName: previousTicket.matchName,
          saleStatus: previousTicket.saleStatus,
          saleStartDate: previousTicket.saleStartDate?.toISOString(),
          saleEndDate: previousTicket.saleEndDate?.toISOString(),
          venue: previousTicket.venue ?? undefined,
          ticketTypes: previousTicket.ticketTypes,
          ticketUrl: previousTicket.ticketUrl ?? undefined,
        },
      }),
    },
    metadata: {
      operation: action,
      hasChanges,
    },
  };

  CloudLogger.info(`Ticket ${action}: ${ticket.matchName}`, logPayload);
}

function calculateStatistics(upsertResults: TicketUpsertResult[]): {
  newTickets: number;
  updatedTickets: number;
  unchangedTickets: number;
  failedTickets: number;
} {
  const newTickets =
    upsertResults.filter((result) => !result.previousTicket && !result.error).length;
  const updatedTickets =
    upsertResults.filter((result) => result.previousTicket && result.hasChanges && !result.error)
      .length;
  const unchangedTickets =
    upsertResults.filter((result) => result.previousTicket && !result.hasChanges && !result.error)
      .length;
  const failedTickets = upsertResults.filter((result) => result.error).length;

  return { newTickets, updatedTickets, unchangedTickets, failedTickets };
}
