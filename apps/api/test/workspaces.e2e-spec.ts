import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomBytes } from 'crypto';
import { createTestApp, signupTenant, addMember, auth } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Workspaces (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  beforeAll(async () => ({ app, prisma } = await createTestApp()));
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());
  const sfx = () => randomBytes(3).toString('hex');

  it('requires authentication and ignores spoofed headers', async () => {
    await http().get('/workspaces').expect(401);
    await http()
      .get('/workspaces/current')
      .set('x-workspace-id', 'x')
      .expect(401);
    await http().post('/workspaces').send({ name: 'Nope' }).expect(401);
  });

  it('creates a new workspace as ADMIN, lists only own memberships, and switch-workspace works', async () => {
    const a = await signupTenant(app, 'wsa');
    const b = await signupTenant(app, 'wsb');
    const slug = `new-${sfx()}`;
    const created = await http()
      .post('/workspaces')
      .set(auth(a))
      .send({ name: 'Second Academy', slug })
      .expect(201);
    expect(created.body).toMatchObject({
      slug,
      role: 'ADMIN',
      name: 'Second Academy',
    });
    const member = await prisma.workspaceMember.findUnique({
      where: {
        userId_workspaceId: { userId: a.userId, workspaceId: created.body.id },
      },
    });
    expect(member?.role).toBe('ADMIN');

    const listA = await http().get('/workspaces').set(auth(a)).expect(200);
    expect(listA.body.map((w: any) => w.id).sort()).toEqual(
      [a.workspaceId, created.body.id].sort(),
    );
    const listB = await http().get('/workspaces').set(auth(b)).expect(200);
    expect(listB.body.map((w: any) => w.id)).toEqual([b.workspaceId]);

    const sw = await http()
      .post('/auth/switch-workspace')
      .set(auth(a))
      .send({ workspaceId: created.body.id })
      .expect(200);
    const cur = await http()
      .get('/workspaces/current')
      .set(auth(sw.body))
      .expect(200);
    expect(cur.body.id).toBe(created.body.id);
    expect(cur.body.memberCount).toBe(1);
  });

  it('generates a slug when omitted, rejects taken/invalid slugs and unknown fields', async () => {
    const a = await signupTenant(app, 'wsslug');
    const auto = await http()
      .post('/workspaces')
      .set(auth(a))
      .send({ name: `Auto Name ${sfx()}` })
      .expect(201);
    expect(auto.body.slug).toMatch(/^auto-name-/);
    await http()
      .post('/workspaces')
      .set(auth(a))
      .send({ name: 'Dup', slug: auto.body.slug })
      .expect(409);
    await http()
      .post('/workspaces')
      .set(auth(a))
      .send({ name: 'Bad', slug: 'Not Valid!' })
      .expect(400);
    await http()
      .post('/workspaces')
      .set(auth(a))
      .send({ name: 'x' })
      .expect(400);
    await http()
      .post('/workspaces')
      .set(auth(a))
      .send({ name: 'Extra', id: 'abc', members: [] })
      .expect(400);
  });

  it('PATCH current: ADMIN only, validated branding, unique slug/domain', async () => {
    const a = await signupTenant(app, 'wspatch');
    const other = await signupTenant(app, 'wspatch2');
    const instr = await addMember(app, prisma, a.workspaceId, 'INSTRUCTOR');
    const stud = await addMember(app, prisma, a.workspaceId, 'STUDENT');
    await http()
      .patch('/workspaces/current')
      .set(auth(instr))
      .send({ name: 'Hacked' })
      .expect(403);
    await http()
      .patch('/workspaces/current')
      .set(auth(stud))
      .send({ name: 'Hacked' })
      .expect(403);

    const domain = `learn-${sfx()}.example.com`;
    const ok = await http()
      .patch('/workspaces/current')
      .set(auth(a))
      .send({
        name: 'Renamed',
        customDomain: domain,
        branding: {
          primaryColor: '#ff0000',
          tagline: 'Hi',
          logoUrl: 'https://cdn.example.com/l.png',
        },
      })
      .expect(200);
    expect(ok.body).toMatchObject({
      name: 'Renamed',
      customDomain: domain,
      branding: { primaryColor: '#ff0000', tagline: 'Hi' },
    });
    expect(
      (await http().get('/workspaces/current').set(auth(a)).expect(200)).body
        .branding.primaryColor,
    ).toBe('#ff0000');

    await http()
      .patch('/workspaces/current')
      .set(auth(a))
      .send({ branding: { primaryColor: 'red' } })
      .expect(400);
    await http()
      .patch('/workspaces/current')
      .set(auth(a))
      .send({ branding: { evil: '<script>' } })
      .expect(400);
    await http()
      .patch('/workspaces/current')
      .set(auth(a))
      .send({ branding: 'string' })
      .expect(400);
    await http()
      .patch('/workspaces/current')
      .set(auth(a))
      .send({ customDomain: 'not a domain' })
      .expect(400);
    await http().patch('/workspaces/current').set(auth(a)).send({}).expect(400);
    await http()
      .patch('/workspaces/current')
      .set(auth(a))
      .send({ id: other.workspaceId, name: 'x1' })
      .expect(400);

    const otherSlug = (
      await http().get('/workspaces/current').set(auth(other)).expect(200)
    ).body.slug;
    await http()
      .patch('/workspaces/current')
      .set(auth(a))
      .send({ slug: otherSlug })
      .expect(409);
    await http()
      .patch('/workspaces/current')
      .set(auth(other))
      .send({ customDomain: domain })
      .expect(409);
    const cleared = await http()
      .patch('/workspaces/current')
      .set(auth(a))
      .send({ customDomain: null })
      .expect(200);
    expect(cleared.body.customDomain).toBeNull();
  });

  it('cross-tenant: no endpoint reaches another workspace by id', async () => {
    const a = await signupTenant(app, 'wsx1');
    const b = await signupTenant(app, 'wsx2');
    await http().get(`/workspaces/${b.workspaceId}`).set(auth(a)).expect(404);
    await http()
      .patch(`/workspaces/${b.workspaceId}`)
      .set(auth(a))
      .send({ name: 'pwn' })
      .expect(404);
    await http()
      .delete(`/workspaces/${b.workspaceId}`)
      .set(auth(a))
      .expect(404);
    const bWs = await prisma.workspace.findUniqueOrThrow({
      where: { id: b.workspaceId },
    });
    expect(bWs.name).not.toBe('pwn');
    // a token for workspace A never lists B
    const list = await http().get('/workspaces').set(auth(a)).expect(200);
    expect(list.body.find((w: any) => w.id === b.workspaceId)).toBeUndefined();
  });

  it('DELETE current: ADMIN only, requires slug confirmation, only own workspace', async () => {
    const a = await signupTenant(app, 'wsdel');
    const b = await signupTenant(app, 'wsdel2');
    const instr = await addMember(app, prisma, a.workspaceId, 'INSTRUCTOR');
    const slug = (
      await http().get('/workspaces/current').set(auth(a)).expect(200)
    ).body.slug;
    await http()
      .delete('/workspaces/current')
      .set(auth(instr))
      .send({ confirmSlug: slug })
      .expect(403);
    await http()
      .delete('/workspaces/current')
      .set(auth(a))
      .send({})
      .expect(400);
    await http()
      .delete('/workspaces/current')
      .set(auth(a))
      .send({ confirmSlug: 'wrong' })
      .expect(400);
    expect(
      await prisma.workspace.findUnique({ where: { id: a.workspaceId } }),
    ).not.toBeNull();
    await http()
      .delete('/workspaces/current')
      .set(auth(a))
      .send({ confirmSlug: slug })
      .expect(200);
    expect(
      await prisma.workspace.findUnique({ where: { id: a.workspaceId } }),
    ).toBeNull();
    expect(
      await prisma.workspace.findUnique({ where: { id: b.workspaceId } }),
    ).not.toBeNull();
    await http().get('/workspaces/current').set(auth(a)).expect(401); // membership gone
  });

  it('setup-progress is computed from real data', async () => {
    const a = await signupTenant(app, 'wssetup');
    const first = await http()
      .get('/workspaces/setup-progress')
      .set(auth(a))
      .expect(200);
    const done = (r: any) =>
      r.body.steps.filter((s: any) => s.completed).map((s: any) => s.id);
    expect(done(first)).toEqual(['profile']);
    const course = await prisma.course.create({
      data: {
        workspaceId: a.workspaceId,
        instructorId: a.userId,
        title: 'C',
        published: true,
      },
    });
    const mod = await prisma.module.create({
      data: { courseId: course.id, title: 'M', order: 1 },
    });
    await prisma.lesson.create({
      data: { moduleId: mod.id, title: 'Q', type: 'QUIZ', order: 1 },
    });
    await addMember(app, prisma, a.workspaceId, 'STUDENT');
    await http()
      .patch('/workspaces/current')
      .set(auth(a))
      .send({ branding: { tagline: 'x' } })
      .expect(200);
    const res = await http()
      .get('/workspaces/setup-progress')
      .set(auth(a))
      .expect(200);
    expect(done(res).sort()).toEqual(
      [
        'audience',
        'course',
        'exercise',
        'lesson',
        'org',
        'profile',
        'publish',
      ].sort(),
    );
    expect(res.body.percentage).toBe(100);
    // another tenant's data does not leak in
    const b = await signupTenant(app, 'wssetup2');
    expect(
      done(
        await http().get('/workspaces/setup-progress').set(auth(b)).expect(200),
      ),
    ).toEqual(['profile']);
  });
});
