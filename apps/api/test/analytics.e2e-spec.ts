import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, signupTenant, addMember, auth } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  computeRange,
  countryName,
  trustedCountry,
  visitorHash,
} from '../src/analytics/analytics.service';

describe('analytics helpers (pure)', () => {
  it('trustedCountry only trusts cf-ipcountry behind TRUSTED_PROXY=cloudflare', () => {
    expect(trustedCountry('IN', { TRUSTED_PROXY: 'cloudflare' } as any)).toBe(
      'IN',
    );
    expect(trustedCountry(' de ', { TRUSTED_PROXY: 'cloudflare' } as any)).toBe(
      'DE',
    );
    expect(trustedCountry('IN', {} as any)).toBe('unknown');
    expect(trustedCountry('IN', { TRUSTED_PROXY: 'nginx' } as any)).toBe(
      'unknown',
    );
    expect(
      trustedCountry('<script>', { TRUSTED_PROXY: 'cloudflare' } as any),
    ).toBe('unknown');
    expect(
      trustedCountry(undefined, { TRUSTED_PROXY: 'cloudflare' } as any),
    ).toBe('unknown');
    expect(countryName('IN')).toBe('India');
    expect(countryName('unknown')).toBe('unknown');
  });
  it('computeRange returns N consecutive UTC dates ending today', () => {
    const r = computeRange(3, new Date('2026-03-01T10:00:00Z'));
    expect(r.dates).toEqual(['2026-02-27', '2026-02-28', '2026-03-01']);
  });
});

describe('visitorHash (pure)', () => {
  const sec = 'x'.repeat(40);
  it('is stable within a day, differs by ip/ua/day, and hides inputs', () => {
    const h = visitorHash('1.2.3.4', 'UA', '2026-03-01', sec);
    expect(h).toBe(visitorHash('1.2.3.4', 'UA', '2026-03-01', sec));
    expect(h).not.toBe(visitorHash('1.2.3.5', 'UA', '2026-03-01', sec));
    expect(h).not.toBe(visitorHash('1.2.3.4', 'UB', '2026-03-01', sec));
    expect(h).not.toBe(visitorHash('1.2.3.4', 'UA', '2026-03-02', sec));
    expect(h).not.toBe(
      visitorHash('1.2.3.4', 'UA', '2026-03-01', 'y'.repeat(40)),
    );
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain('1.2.3.4');
  });
});

describe('Analytics (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  beforeAll(async () => ({ app, prisma } = await createTestApp()));
  afterAll(() => {
    delete process.env.TRUSTED_PROXY;
    return app.close();
  });
  const http = () => request(app.getHttpServer());
  const today = () => new Date().toISOString().slice(0, 10);

  async function tenant(label: string) {
    const admin = await signupTenant(app, label);
    const ws = await prisma.workspace.findUniqueOrThrow({
      where: { id: admin.workspaceId },
    });
    const course = await prisma.course.create({
      data: {
        workspaceId: admin.workspaceId,
        instructorId: admin.userId,
        title: `C ${label}`,
        published: true,
      },
    });
    return { admin, slug: ws.slug, course };
  }

  it('track is public but validates strictly and never falls back to another workspace', async () => {
    const t = await tenant('an');
    const ev = { eventType: 'landing_view' };
    await http()
      .post('/analytics/track')
      .send({ events: [ev] })
      .expect(400); // no workspace, no course
    await http()
      .post('/analytics/track')
      .send({ workspaceSlug: 'does-not-exist-xyz', events: [ev] })
      .expect(400);
    await http()
      .post('/analytics/track')
      .send({ workspaceSlug: t.slug, events: [] })
      .expect(400);
    await http()
      .post('/analytics/track')
      .send({ workspaceSlug: t.slug, events: [{ eventType: 'hack' }] })
      .expect(400);
    await http()
      .post('/analytics/track')
      .send({
        workspaceSlug: t.slug,
        events: [{ eventType: 'course_page_view' }],
      })
      .expect(400); // needs courseId
    await http()
      .post('/analytics/track')
      .send({
        workspaceSlug: t.slug,
        events: [{ eventType: 'landing_view', courseId: 'nope' }],
      })
      .expect(400);
    await http()
      .post('/analytics/track')
      .send({ workspaceSlug: t.slug, events: [ev], workspaceId: 'x' })
      .expect(400);
    await http()
      .post('/analytics/track')
      .send({ workspaceSlug: t.slug, events: [{ ...ev, extra: 1 }] })
      .expect(400);
    await http()
      .post('/analytics/track')
      .send({ workspaceSlug: t.slug, events: 'x' })
      .expect(400);
    expect(
      await prisma.analyticsPageEvent.count({
        where: { workspaceId: t.admin.workspaceId },
      }),
    ).toBe(0);
  });

  it('caps batch size', async () => {
    const t = await tenant('ancap');
    const many = (n: number) =>
      Array.from({ length: n }, () => ({ eventType: 'landing_view' }));
    await http()
      .post('/analytics/track')
      .send({ workspaceSlug: t.slug, events: many(51) })
      .expect(400);
    const ok = await http()
      .post('/analytics/track')
      .send({ workspaceSlug: t.slug, events: many(50) })
      .expect(200);
    expect(ok.body).toMatchObject({ success: true, processed: 50 });
  });

  it('records events and daily aggregates against the resolved workspace', async () => {
    const t = await tenant('anrec');
    const other = await tenant('anrec2');
    const res = await http()
      .post('/analytics/track')
      .set('User-Agent', 'JestAgent/1')
      .send({
        workspaceSlug: t.slug,
        events: [
          { eventType: 'landing_view' },
          { eventType: 'landing_view' },
          { eventType: 'course_page_view', courseId: t.course.id },
        ],
      })
      .expect(200);
    expect(res.body).toMatchObject({ processed: 3, ignored: 0 });
    // courseId alone is enough to resolve the workspace
    await http()
      .post('/analytics/track')
      .send({
        events: [{ eventType: 'course_page_view', courseId: t.course.id }],
      })
      .expect(200);
    // a course from another workspace cannot be combined with this slug
    await http()
      .post('/analytics/track')
      .send({
        workspaceSlug: t.slug,
        events: [{ eventType: 'course_page_view', courseId: other.course.id }],
      })
      .expect(400);
    // nor can events span workspaces without a slug
    await http()
      .post('/analytics/track')
      .send({
        events: [
          { eventType: 'course_page_view', courseId: t.course.id },
          { eventType: 'course_page_view', courseId: other.course.id },
        ],
      })
      .expect(400);

    const org = await prisma.analyticsOrgDaily.findUniqueOrThrow({
      where: {
        workspaceId_date: { workspaceId: t.admin.workspaceId, date: today() },
      },
    });
    expect(org).toMatchObject({ landingViews: 2, coursePageViews: 2 });
    expect(
      await prisma.analyticsOrgDaily.count({
        where: { workspaceId: other.admin.workspaceId },
      }),
    ).toBe(0);
    const cd = await prisma.analyticsCourseDaily.findUniqueOrThrow({
      where: { courseId_date: { courseId: t.course.id, date: today() } },
    });
    expect(cd).toMatchObject({ views: 2, workspaceId: t.admin.workspaceId });
    const events = await prisma.analyticsPageEvent.findMany({
      where: { workspaceId: t.admin.workspaceId },
    });
    expect(events).toHaveLength(4);
    expect(events.filter((e) => e.userAgent === 'JestAgent/1')).toHaveLength(3);
    expect(events.every((e) => e.userId === null)).toBe(true);
  });

  it('ignores client-forged country; trusts cf-ipcountry only when TRUSTED_PROXY=cloudflare', async () => {
    const t = await tenant('ancountry');
    const body = {
      workspaceSlug: t.slug,
      events: [{ eventType: 'landing_view', country: 'Atlantis' }],
    };
    await http()
      .post('/analytics/track')
      .set('cf-ipcountry', 'FR')
      .send(body)
      .expect(200);
    process.env.TRUSTED_PROXY = 'cloudflare';
    try {
      await http()
        .post('/analytics/track')
        .set('cf-ipcountry', 'IN')
        .send(body)
        .expect(200);
      await http()
        .post('/analytics/track')
        .set('cf-ipcountry', 'not-a-country')
        .send(body)
        .expect(200);
    } finally {
      delete process.env.TRUSTED_PROXY;
    }
    const countries = (
      await prisma.analyticsPageEvent.findMany({
        where: { workspaceId: t.admin.workspaceId },
        orderBy: { createdAt: 'asc' },
      })
    ).map((e) => e.country);
    expect(countries).toEqual(['unknown', 'IN', 'unknown']);
    const breakdown = await http()
      .get('/analytics/country-breakdown')
      .set(auth(t.admin))
      .expect(200);
    expect(breakdown.body.map((c: any) => c.country).sort()).toEqual([
      'India',
      'unknown',
    ]);
    expect(
      breakdown.body.find((c: any) => c.country === 'unknown'),
    ).toMatchObject({ views: 2, sharePercentage: 66.7 });
  });

  it('enrollment/completion events are only accepted from an authenticated member of that workspace', async () => {
    const t = await tenant('anauth');
    const other = await tenant('anauth2');
    const events = [
      { eventType: 'enrollment_completed', courseId: t.course.id },
      { eventType: 'course_completed', courseId: t.course.id },
      { eventType: 'course_page_view', courseId: t.course.id },
    ];
    const anon = await http()
      .post('/analytics/track')
      .send({ events })
      .expect(200);
    expect(anon.body).toMatchObject({ processed: 1, ignored: 2 });
    const foreign = await http()
      .post('/analytics/track')
      .set(auth(other.admin))
      .send({ events })
      .expect(200);
    expect(foreign.body).toMatchObject({ processed: 1, ignored: 2 });
    const member = await http()
      .post('/analytics/track')
      .set(auth(t.admin))
      .send({ events })
      .expect(200);
    expect(member.body).toMatchObject({ processed: 3, ignored: 0 });
    const org = await prisma.analyticsOrgDaily.findUniqueOrThrow({
      where: {
        workspaceId_date: { workspaceId: t.admin.workspaceId, date: today() },
      },
    });
    expect(org).toMatchObject({
      enrollments: 1,
      completions: 1,
      coursePageViews: 3,
    });
    expect(
      await prisma.analyticsPageEvent.count({
        where: { workspaceId: t.admin.workspaceId, userId: t.admin.userId },
      }),
    ).toBe(3);
    // an invalid bearer on a public route is ignored, not fatal
    await http()
      .post('/analytics/track')
      .set('Authorization', 'Bearer garbage')
      .send({ events: [events[2]] })
      .expect(200);
  });

  it('read endpoints require login and INSTRUCTOR/ADMIN, and ignore workspace overrides', async () => {
    const t = await tenant('anread');
    const stud = await addMember(app, prisma, t.admin.workspaceId, 'STUDENT');
    const instr = await addMember(
      app,
      prisma,
      t.admin.workspaceId,
      'INSTRUCTOR',
    );
    for (const p of [
      'landing-stats',
      'course-funnel',
      'country-breakdown',
      'top-courses',
      'popular-types',
    ]) {
      await http().get(`/analytics/${p}`).expect(401);
      await http().get(`/analytics/${p}`).set(auth(stud)).expect(403);
      await http().get(`/analytics/${p}`).set(auth(instr)).expect(200);
    }
    await http()
      .get('/analytics/landing-stats?days=0')
      .set(auth(t.admin))
      .expect(400);
    await http()
      .get('/analytics/landing-stats?days=9999')
      .set(auth(t.admin))
      .expect(400);
    await http()
      .get('/analytics/landing-stats?days=abc')
      .set(auth(t.admin))
      .expect(400);
  });

  it('aggregates reads from real data only, scoped by workspace (cross-tenant)', async () => {
    const a = await tenant('anagg');
    const b = await tenant('anagg2');
    await http()
      .post('/analytics/track')
      .send({
        workspaceSlug: a.slug,
        events: [
          { eventType: 'landing_view' },
          { eventType: 'course_page_view', courseId: a.course.id },
        ],
      })
      .expect(200);
    await http()
      .post('/analytics/track')
      .set(auth(a.admin))
      .send({
        events: [{ eventType: 'enrollment_completed', courseId: a.course.id }],
      })
      .expect(200);
    await http()
      .post('/analytics/track')
      .send({
        workspaceSlug: b.slug,
        events: Array.from({ length: 7 }, () => ({
          eventType: 'landing_view',
        })),
      })
      .expect(200);

    const ls = (
      await http()
        .get('/analytics/landing-stats?days=7')
        .set(auth(a.admin))
        .expect(200)
    ).body;
    expect(ls.totals).toMatchObject({
      landingViews: 1,
      coursePageViews: 1,
      enrollments: 1,
      completions: 0,
      conversionRate: 100,
    });
    expect(ls.sparkline).toHaveLength(7);
    expect(ls.sparkline[6]).toMatchObject({
      date: today(),
      views: 2,
      enrollments: 1,
    });

    const funnel = (
      await http()
        .get('/analytics/course-funnel')
        .set(auth(a.admin))
        .expect(200)
    ).body;
    expect(funnel.steps.map((s: any) => s.count)).toEqual([1, 1, 1, 0]);
    expect(funnel.steps[1].conversionFromPrev).toBe(100);
    const cf = (
      await http()
        .get(`/analytics/course-funnel?courseId=${a.course.id}`)
        .set(auth(a.admin))
        .expect(200)
    ).body;
    expect(cf.steps.map((s: any) => s.name)).toEqual([
      'Course Detail View',
      'Enrollment Completed',
      'Course Completed',
    ]);
    await http()
      .get(`/analytics/course-funnel?courseId=${b.course.id}`)
      .set(auth(a.admin))
      .expect(404); // other tenant's course

    const top = (
      await http().get('/analytics/top-courses').set(auth(a.admin)).expect(200)
    ).body;
    expect(top).toEqual([
      expect.objectContaining({
        id: a.course.id,
        views: 1,
        enrollments: 1,
        completionRate: 0,
      }),
    ]);
    const types = (
      await http()
        .get('/analytics/popular-types')
        .set(auth(a.admin))
        .expect(200)
    ).body;
    expect(types).toEqual([
      { type: 'SELF_PACED', count: 1 },
      { type: 'COMPLIANCE', count: 0 },
      { type: 'LIVE_CLASS', count: 0 },
    ]);

    const empty = await signupTenant(app, 'anempty');
    const e = (
      await http().get('/analytics/landing-stats').set(auth(empty)).expect(200)
    ).body;
    expect(e.totals).toEqual({
      landingViews: 0,
      coursePageViews: 0,
      uniqueVisitors: 0,
      enrollments: 0,
      completions: 0,
      conversionRate: 0,
    });
    expect(
      (
        await http()
          .get('/analytics/country-breakdown')
          .set(auth(empty))
          .expect(200)
      ).body,
    ).toEqual([]);
    expect(
      (await http().get('/analytics/top-courses').set(auth(empty)).expect(200))
        .body,
    ).toEqual([]);
  });

  it('uniqueVisitors counts distinct daily visitor hashes; no raw IP stored', async () => {
    const t = await tenant('anuv');
    const other = await tenant('anuv2');
    const track = (slug: string, ua: string) =>
      http()
        .post('/analytics/track')
        .set('User-Agent', ua)
        .send({ workspaceSlug: slug, events: [{ eventType: 'landing_view' }] })
        .expect(200);
    await track(t.slug, 'UA-one');
    await track(t.slug, 'UA-one'); // same visitor again
    await track(t.slug, 'UA-two'); // different UA
    await track(other.slug, 'UA-one'); // other tenant must not leak in
    const org = await prisma.analyticsOrgDaily.findUniqueOrThrow({
      where: {
        workspaceId_date: { workspaceId: t.admin.workspaceId, date: today() },
      },
    });
    expect(org).toMatchObject({ landingViews: 3, uniqueVisitors: 2 });

    // a past day with its own (different) hashes counts separately
    const yesterday = new Date(Date.now() - 86_400_000);
    await prisma.analyticsPageEvent.createMany({
      data: ['h-old-1', 'h-old-1', 'h-old-2', 'h-old-3'].map((h) => ({
        workspaceId: t.admin.workspaceId,
        eventType: 'landing_view',
        visitorHash: h,
        createdAt: yesterday,
      })),
    });
    const ls = (
      await http()
        .get('/analytics/landing-stats?days=2')
        .set(auth(t.admin))
        .expect(200)
    ).body;
    expect(ls.sparkline.map((d: any) => d.uniqueVisitors)).toEqual([3, 2]);
    expect(ls.totals.uniqueVisitors).toBe(5);
    const lsOther = (
      await http()
        .get('/analytics/landing-stats?days=2')
        .set(auth(other.admin))
        .expect(200)
    ).body;
    expect(lsOther.totals.uniqueVisitors).toBe(1);

    const rows = await prisma.analyticsPageEvent.findMany({
      where: {
        workspaceId: t.admin.workspaceId,
        createdAt: { gte: new Date(today()) },
      },
    });
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      expect(r.visitorHash).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(r)).not.toMatch(/127\.0\.0\.1|::1|ffff/);
    }
    expect(new Set(rows.map((r) => r.visitorHash)).size).toBe(2);
  });
});
