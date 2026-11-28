import { Module } from '@nestjs/common';
import { WaybillsModule } from '../waybills/waybills.module';
import { DeliveryRunsController } from './delivery-runs.controller';
import { DeliveryRunsService } from './delivery-runs.service';

@Module({ imports: [WaybillsModule], controllers: [DeliveryRunsController], providers: [DeliveryRunsService] })
export class DeliveryRunsModule {}
