import { Global, Module } from '@nestjs/common';
import { MailService } from './mail.service';
import { MailJobs } from './mail.jobs';

@Global()
@Module({ providers: [MailService, MailJobs], exports: [MailService] })
export class MailModule {}
