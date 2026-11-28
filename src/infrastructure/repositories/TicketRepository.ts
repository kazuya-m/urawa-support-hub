import { SupabaseClient } from '@supabase/supabase-js';
import { Ticket } from '@/domain/entities/Ticket.ts';
import { TicketConverter } from './converters/TicketConverter.ts';
import { isNotFoundError, throwDatabaseError } from '../utils/database-error-handler.ts';
import { TicketRow } from '../types/database.ts';

export class TicketRepository {
  constructor(
    private readonly client: SupabaseClient,
  ) {}

  async findById(id: string): Promise<Ticket | null> {
    const { data, error } = await this.client
      .from('tickets')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      if (isNotFoundError(error)) return null;
      throwDatabaseError('TicketRepository', 'findById', error, {
        table: 'tickets',
        ticketId: id,
      });
    }

    if (!data) return null;
    return TicketConverter.toDomainEntity(data);
  }

  async findByIds(ids: string[]): Promise<Map<string, Ticket>> {
    if (ids.length === 0) {
      return new Map();
    }

    const { data, error } = await this.client
      .from('tickets')
      .select('*')
      .in('id', ids);

    if (error) {
      throwDatabaseError('TicketRepository', 'findByIds', error, {
        table: 'tickets',
        ticketIds: ids,
      });
    }

    const resultMap = new Map<string, Ticket>();
    if (data) {
      for (const row of data) {
        const ticket = TicketConverter.toDomainEntity(row);
        resultMap.set(ticket.id, ticket);
      }
    }

    return resultMap;
  }

  async findByStatusIn(statuses: string[]): Promise<Ticket[]> {
    const { data, error } = await this.client
      .from('tickets')
      .select('*')
      .in('sale_status', statuses)
      .order('match_date', { ascending: true });

    if (error) {
      throwDatabaseError('TicketRepository', 'findByStatusIn', error, {
        table: 'tickets',
        statuses,
      });
    }

    if (!Array.isArray(data)) {
      throwDatabaseError('TicketRepository', 'findByStatusIn', {
        message: 'Select operation did not return data',
        code: 'NO_DATA',
      }, { table: 'tickets', statuses });
    }

    return data.map(TicketConverter.toDomainEntity);
  }

  async upsert(ticket: Ticket): Promise<Ticket> {
    const row = TicketConverter.toDatabaseRow(ticket);

    // updated_at is managed by database trigger
    const { data: upsertedData, error: upsertError } = await this.client
      .from('tickets')
      .upsert(row)
      .select()
      .single();

    if (upsertError) {
      throwDatabaseError('TicketRepository', 'upsert', upsertError, {
        table: 'tickets',
        ticketId: ticket.id,
      });
    }

    if (!upsertedData) {
      throwDatabaseError('TicketRepository', 'upsert', {
        message: 'Upsert operation did not return data',
        code: 'NO_DATA',
      }, { table: 'tickets', ticketId: ticket.id });
    }

    return TicketConverter.toDomainEntity(upsertedData as TicketRow);
  }

  async upsertMany(tickets: Ticket[]): Promise<Ticket[]> {
    if (tickets.length === 0) {
      return [];
    }

    // updated_at is managed by database trigger
    const rows = tickets.map((ticket) => TicketConverter.toDatabaseRow(ticket));

    const { data, error } = await this.client
      .from('tickets')
      .upsert(rows)
      .select();

    if (error) {
      throwDatabaseError('TicketRepository', 'upsertMany', error, {
        table: 'tickets',
        ticketCount: tickets.length,
      });
    }

    if (!data || data.length === 0) {
      throwDatabaseError('TicketRepository', 'upsertMany', {
        message: 'Upsert operation did not return data',
        code: 'NO_DATA',
      }, { table: 'tickets', ticketCount: tickets.length });
    }

    return data.map((row) => TicketConverter.toDomainEntity(row as TicketRow));
  }
}
