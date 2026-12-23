import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller';
import { JobsModule } from './jobs/jobs.module';
import { EventsModule } from './events/events.module';
import { AccountModule } from './account/account.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { CoursesModule } from './courses/courses.module';
import { ModulesModule } from './modules/modules.module';
import { LessonsModule } from './lessons/lessons.module';
import { ProgramsModule } from './programs/programs.module';
import { WorkspacesModule } from './workspaces/workspaces.module';
import { MediaModule } from './media/media.module';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { ForumsModule } from './forums/forums.module';
import { NotificationsModule } from './notifications/notifications.module';
import { StatsModule } from './stats/stats.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { ComplianceModule } from './compliance/compliance.module';
import { DashModule } from './dash/dash.module';
import { AudienceModule } from './audience/audience.module';
import { TagsModule } from './tags/tags.module';
import { WidgetsModule } from './widgets/widgets.module';
import { ApiKeysModule } from './api-keys/api-keys.module';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { MailModule } from './mail/mail.module';
import { EnrollmentsModule } from './enrollments/enrollments.module';
import { PublicModule } from './public/public.module';
import { StorageModule } from './storage/storage.module';

@Module({
  imports: [
    ThrottlerModule.forRoot([
      { ttl: 60_000, limit: process.env.NODE_ENV === 'test' ? 100_000 : 300 },
    ]),
    PrismaModule,
    JobsModule,
    EventsModule,
    MailModule,
    StorageModule,
    AuthModule,
    AccountModule,
    WebhooksModule,
    NotificationsModule,
    ForumsModule,
    CoursesModule,
    ModulesModule,
    LessonsModule,
    ProgramsModule,
    WorkspacesModule,
    MediaModule,
    StatsModule,
    AnalyticsModule,
    ComplianceModule,
    DashModule,
    AudienceModule,
    TagsModule,
    WidgetsModule,
    ApiKeysModule,
    EnrollmentsModule,
    PublicModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
