import {
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { lineCost, priceAt } from 'meter-core';
import { CostLineDto, CreateUsageEventDto } from './dto/index.dto';
import { NewCostLine, UsageRepository } from './usage.repository';
import { costedEventView } from './views';
import { BrakeService } from '../brake/brake.service';
import { WatchService } from '../brake/watch.service';

// senders' clocks drift; a little ahead of ours is still now
const FUTURE_SKEW_MS = 5 * 60 * 1000;

/** Ingest contract v1: an event, its outcome and what it cost. */
@Injectable()
export class IngestService {
  private readonly logger = new Logger(IngestService.name);

  constructor(
    private readonly repository: UsageRepository,
    private readonly brake: BrakeService,
    private readonly watch: WatchService,
  ) {}

  async createUsageEvent(customerId: string, dto: CreateUsageEventDto) {
    if (dto.units == null && !dto.cost_lines?.length) {
      throw new UnprocessableEntityException(
        'An event needs units, cost_lines or both',
      );
    }
    const at = dto.timestamp ? new Date(dto.timestamp) : new Date();
    if (at.getTime() > Date.now() + FUTURE_SKEW_MS) {
      throw new UnprocessableEntityException('timestamp is in the future');
    }
    const lines = await this.costLines(dto.cost_lines ?? [], at);
    const {
      event,
      lines: recorded,
      duplicate,
    } = await this.repository.createUsageEvent(customerId, dto, at, lines);
    this.logger.log(
      `${duplicate ? 'Ignored duplicate' : 'Recorded'} event ${dto.event_id} for ${customerId}`,
    );
    // a new event can move the customer past a cap threshold; a replay cannot
    if (!duplicate) {
      await this.brake.evaluateQuietly(customerId);
      await this.watch.checkQuietly(customerId);
    }
    return { ...costedEventView(event, recorded), duplicate };
  }

  /**
   * Costs each line. A line with an amount keeps it. A line with only units
   * is costed with its item's price at the event time; the price and its
   * date are stored with the line, so later price changes leave it alone.
   */
  private async costLines(
    lines: CostLineDto[],
    at: Date,
  ): Promise<NewCostLine[]> {
    const toPrice = [
      ...new Set(lines.filter((l) => l.amount == null).map((l) => l.item)),
    ];
    const rows = await this.repository.findPricesUpTo(toPrice, at);
    return lines.map((line, position) => {
      const base = {
        position,
        item: line.item,
        kind: line.kind ?? 'running',
        units: line.units == null ? null : line.units.toString(),
      };
      if (line.amount != null) {
        return { ...base, amount: line.amount.toFixed(6) };
      }
      if (line.units == null) {
        throw new UnprocessableEntityException(
          `cost_lines[${position}] needs units or amount`,
        );
      }
      const price = priceAt(rows, line.item, at);
      if (!price) {
        throw new UnprocessableEntityException(
          `No price for ${line.item} at ${at.toISOString()}; add one or send amount`,
        );
      }
      return {
        ...base,
        amount: lineCost(line.units, price.unitPrice).toFixed(6),
        priceId: price.id,
        unitPrice: price.unitPrice,
        priceEffectiveFrom: price.effectiveFrom,
      };
    });
  }
}
