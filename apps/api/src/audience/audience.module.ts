import { Module } from '@nestjs/common';
import { AudienceController } from './audience.controller';
import { ComplianceModule } from '../compliance/compliance.module';
import { AudienceService } from './audience.service';

@Module({
  imports: [ComplianceModule],
  controllers: [AudienceController],
  providers: [AudienceService],
})
export class AudienceModule {}
