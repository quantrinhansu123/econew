import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { getDatabaseUrl, getDatabaseUrlHelp, isSupabaseDirectDatabaseUrl } from './database-url';
import { AuthModule } from './auth/auth.module';
import { BackupModule } from './backup/backup.module';
import { CarrierDirectoryModule } from './carrier-directory/carrier-directory.module';
import { FundBalanceModule } from './fund-balances/fund-balance.module';
import { CashJournalEntryModule } from './cash-journal-entries/cash-journal-entry.module';
import { CashTransactionDetailModule } from './cash-transaction-details/cash-transaction-detail.module';
import { ChanhShipmentModule } from './chanh-shipments/chanh-shipment.module';
import { CustomerDirectoryModule } from './customer-directory/customer-directory.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DeliveryDistanceModule } from './delivery-distance/delivery-distance.module';
import { ExpensesModule } from './expenses/expenses.module';
import { FinanceModule } from './finance/finance.module';
import { CustomersModule } from './customers/customers.module';
import { HubsModule } from './hubs/hubs.module';
import { ManifestsModule } from './manifests/manifests.module';
import { NorthSouthShipmentModule } from './north-south-shipments/north-south-shipment.module';
import { ReconciliationsModule } from './reconciliations/reconciliations.module';
import { RoutesModule } from './routes/routes.module';
import { SearchModule } from './search/search.module';
import { BotModule } from './bot/bot.module';
import { StaffMemberModule } from './staff-members/staff-member.module';
import { TripsModule } from './trips/trips.module';
import { TrucksModule } from './trucks/trucks.module';
import { UsersModule } from './users/users.module';
import { VendorsModule } from './vendors/vendors.module';
import { VehicleCostModule } from './vehicle-costs/vehicle-cost.module';
import { VehicleDirectoryModule } from './vehicle-directory/vehicle-directory.module';
import { WaybillsModule } from './waybills/waybills.module';
import { DeliveryRunsModule } from './delivery-runs/delivery-runs.module';
import { WarehouseModule } from './warehouses/warehouse.module';
import { AttendanceModule } from './attendance/attendance.module';
import { OrdersModule } from './orders/orders.module';
import { UploadsModule } from './uploads/uploads.module';
import { RemindersModule } from './reminders/reminders.module';

const getPositiveInteger = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const databaseUrl = getDatabaseUrl({
          ...process.env,
          DATABASE_URL: configService.get<string>('DATABASE_URL'),
          DATABASE_POOLER_URL: configService.get<string>('DATABASE_POOLER_URL'),
          SUPABASE_POOLER_DATABASE_URL: configService.get<string>('SUPABASE_POOLER_DATABASE_URL'),
        });

        if (!databaseUrl) {
          throw new Error(`Missing DATABASE_URL. ${getDatabaseUrlHelp()}`);
        }

        if (isSupabaseDirectDatabaseUrl(databaseUrl) && !configService.get<string>('SUPABASE_POOLER_DATABASE_URL') && !configService.get<string>('DATABASE_POOLER_URL')) {
          console.warn(`DATABASE_URL is using a Supabase direct host. ${getDatabaseUrlHelp()}`);
        }

        const poolMax = getPositiveInteger(configService.get<string>('DB_POOL_MAX'), 1);
        const connectionTimeoutMillis = getPositiveInteger(configService.get<string>('DB_CONNECTION_TIMEOUT_MS'), 10_000);
        const idleTimeoutMillis = getPositiveInteger(configService.get<string>('DB_IDLE_TIMEOUT_MS'), 5_000);
        const isProduction = configService.get<string>('NODE_ENV') === 'production';

        return {
          type: 'postgres',
          url: databaseUrl,
          ssl: { rejectUnauthorized: false },
          extra: {
            max: poolMax,
            min: isProduction ? Math.min(2, poolMax) : 0,
            connectionTimeoutMillis,
            idleTimeoutMillis,
            allowExitOnIdle: !isProduction,
          },
          autoLoadEntities: true,
          synchronize: false,
        };
      },
    }),
    HubsModule,
    RoutesModule,
    CustomersModule,
    UsersModule,
    WaybillsModule,
    DeliveryRunsModule,
    OrdersModule,
    ManifestsModule,
    TrucksModule,
    VendorsModule,
    TripsModule,
    ExpensesModule,
    ReconciliationsModule,
    AuthModule,
    BackupModule,
    DashboardModule,
    DeliveryDistanceModule,
    SearchModule,
    BotModule,
    FinanceModule,
    VehicleDirectoryModule,
    VehicleCostModule,
    CashTransactionDetailModule,
    NorthSouthShipmentModule,
    StaffMemberModule,
    CarrierDirectoryModule,
    ChanhShipmentModule,
    CustomerDirectoryModule,
    CashJournalEntryModule,
    FundBalanceModule,
    WarehouseModule,
    AttendanceModule,
    UploadsModule,
    RemindersModule,
  ],
  controllers: [AppController],
})
export class AppModule {}



