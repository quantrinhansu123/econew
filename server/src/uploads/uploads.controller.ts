import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { RequireRoles } from '../auth/decorators/require-roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../common/roles';
import { MAX_IMAGE_INPUT_BYTES, MAX_RAW_FILE_BYTES, StorageService } from './storage.service';

@ApiTags('Uploads')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('uploads')
export class UploadsController {
  constructor(private readonly storageService: StorageService) {}

  @Post('payment-proofs')
  @RequireRoles(Roles.ACCOUNTANT, Roles.MANAGER, Roles.DIRECTOR)
  @ApiOperation({ summary: 'Upload ảnh chứng từ thanh toán NCC lên Cloudinary' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_IMAGE_INPUT_BYTES },
    }),
  )
  uploadPaymentProof(@UploadedFile() file: Express.Multer.File) {
    return this.storageService.uploadPaymentProof(file).then((url) => ({ url }));
  }

  @Post('expense-receipts')
  @HttpCode(HttpStatus.OK)
  @RequireRoles(Roles.WAREHOUSE, Roles.DISPATCHER, Roles.ACCOUNTANT, Roles.MANAGER, Roles.DIRECTOR, Roles.TREASURER)
  @ApiOperation({ summary: 'Upload ảnh chứng từ hoặc biên lai khoản chi' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_IMAGE_INPUT_BYTES },
    }),
  )
  uploadExpenseReceipt(@UploadedFile() file: Express.Multer.File) {
    return this.storageService.uploadExpenseReceipt(file).then((url) => ({ url }));
  }

  @Post('waybill-images')
  @HttpCode(HttpStatus.OK)
  @RequireRoles(Roles.WAREHOUSE, Roles.PACKER, Roles.DRIVER, Roles.DISPATCHER, Roles.ACCOUNTANT, Roles.MANAGER, Roles.DIRECTOR)
  @ApiOperation({ summary: 'Upload ảnh bill/hàng hóa lên Cloudinary' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_IMAGE_INPUT_BYTES },
    }),
  )
  uploadWaybillImage(@UploadedFile() file: Express.Multer.File) {
    return this.storageService.uploadWaybillImage(file).then((url) => ({ url }));
  }

  @Post('cash-voucher-images')
  @HttpCode(HttpStatus.OK)
  @RequireRoles(Roles.ACCOUNTANT, Roles.MANAGER, Roles.DIRECTOR)
  @ApiOperation({ summary: 'Upload ảnh phiếu thu tiền mặt lên Cloudinary' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_IMAGE_INPUT_BYTES } }))
  uploadCashVoucherImage(@UploadedFile() file: Express.Multer.File) {
    return this.storageService.uploadCashVoucherImage(file).then((url) => ({ url }));
  }

  @Post('vehicle-documents')
  @HttpCode(HttpStatus.OK)
  @RequireRoles(Roles.DISPATCHER, Roles.MANAGER, Roles.DIRECTOR)
  @ApiOperation({ summary: 'Upload ảnh giấy tờ xe nội bộ lên Cloudinary' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_IMAGE_INPUT_BYTES } }))
  uploadVehicleDocument(@UploadedFile() file: Express.Multer.File) {
    return this.storageService.uploadVehicleDocument(file).then((url) => ({ url }));
  }

  @Post('waybill-dimension-files')
  @HttpCode(HttpStatus.OK)
  @RequireRoles(Roles.WAREHOUSE, Roles.PACKER, Roles.DISPATCHER, Roles.MANAGER, Roles.DIRECTOR)
  @ApiOperation({ summary: 'Upload file Excel quy đổi kích thước của vận đơn' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_RAW_FILE_BYTES } }))
  uploadWaybillDimensionFile(@UploadedFile() file: Express.Multer.File) {
    return this.storageService.uploadWaybillDimensionFile(file).then((url) => ({ url, name: file.originalname }));
  }

  @Post('vendor-qr-images/:vendorCode')
  @HttpCode(HttpStatus.OK)
  @RequireRoles(Roles.ACCOUNTANT, Roles.MANAGER, Roles.DIRECTOR)
  @ApiOperation({ summary: 'Upload ảnh QR nhận tiền của NCC lên Cloudinary' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_IMAGE_INPUT_BYTES },
    }),
  )
  uploadVendorQrImage(
    @Param('vendorCode') vendorCode: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.storageService.uploadVendorQrImage(file, vendorCode).then((url) => ({ url }));
  }

  @Post('customer-price-lists/:customerCode')
  @HttpCode(HttpStatus.OK)
  @RequireRoles(Roles.WAREHOUSE, Roles.PACKER, Roles.MANAGER, Roles.DIRECTOR)
  @ApiOperation({ summary: 'Upload ảnh/PDF bảng giá theo mã khách hàng' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_RAW_FILE_BYTES },
    }),
  )
  uploadCustomerPriceList(
    @Param('customerCode') customerCode: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.storageService.uploadCustomerPriceList(file, customerCode).then((url) => ({ url }));
  }
}
