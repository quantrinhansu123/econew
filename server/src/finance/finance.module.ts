import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExpensesModule } from '../expenses/expenses.module';
import { StaffMemberModule } from '../staff-members/staff-member.module';
import { VendorsModule } from '../vendors/vendors.module';
import { CashJournalEntryEntity } from '../cash-journal-entries/cash-journal-entry.entity';
import { HubEntity } from '../hubs/hub.entity';
import { TripEntity } from '../trips/trip.entity';
import { VendorEntity } from '../vendors/vendor.entity';
import { WaybillEntity } from '../waybills/waybill.entity';
import { CashFundTransferEntity } from './cash-fund-transfer.entity';
import { CashFundEntity } from './cash-fund.entity';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { PaymentRequestEntity } from './payment-request.entity';
import { FinanceReconciliationEntity } from './reconciliation.entity';
import { TreasuryService } from './treasury.service';

@Module({
  imports: [
    ExpensesModule, StaffMemberModule, VendorsModule,
    TypeOrmModule.forFeature([
      FinanceReconciliationEntity,
      CashFundEntity,
      CashFundTransferEntity,
      PaymentRequestEntity,
      CashJournalEntryEntity,
      VendorEntity,
      HubEntity,
      TripEntity,
      WaybillEntity,
    ]),
  ],
  controllers: [FinanceController],
  providers: [FinanceService, TreasuryService],
  exports: [FinanceService],
})
export class FinanceModule {}
