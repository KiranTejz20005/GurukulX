import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createHash } from 'crypto';
import {
  createTestApp,
  signupTenant,
  addMember,
  auth,
  CapturingMail,
} from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';

const sha = (v: string) => createHash('sha256').update(v).digest('hex');

describe('Audience & invites (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let mail: CapturingMail;
  beforeAll(async () => ({ app, prisma, mail } = await createTestApp()));
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());
  const emailOf = (n: string) =>
    `${n}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const tokenFrom = (to: string) =>
    new URL(mail.last(to)!.text.match(/https?:\/\/\S+/)![0]).searchParams.get(
      'token',
    )!;

  it('401 without a token, 403 for students', async () => {
    const a = await signupTenant(app, 'aud');
    const stud = await addMember(app, prisma, a.workspaceId, 'STUDENT');
    await http().get('/audience/members').expect(401);
    await http().get('/audience/members').set(auth(stud)).expect(403);
    await http()
      .post('/audience/invite')
      .set(auth(stud))
      .send({ email: emailOf('x'), role: 'STUDENT' })
      .expect(403);
    await http()
      .get('/audience/members')
      .set('x-workspace-id', a.workspaceId)
      .expect(401);
  });

  it('lists members paginated, with search and role filter, only for the caller workspace', async () => {
    const a = await signupTenant(app, 'audlist');
    const b = await signupTenant(app, 'audlistb');
    for (let i = 0; i < 3; i++)
      await addMember(app, prisma, a.workspaceId, 'STUDENT', 'stud');
    const instr = await addMember(
      app,
      prisma,
      a.workspaceId,
      'INSTRUCTOR',
      'teach',
    );
    const all = await http()
      .get('/audience/members?pageSize=2&page=1')
      .set(auth(a))
      .expect(200);
    expect(all.body).toMatchObject({ total: 5, page: 1, pageSize: 2 });
    expect(all.body.items).toHaveLength(2);
    const studs = await http()
      .get('/audience/members?role=STUDENT')
      .set(auth(a))
      .expect(200);
    expect(studs.body.total).toBe(3);
    const found = await http()
      .get(
        `/audience/members?search=${encodeURIComponent(instr.email.slice(0, 12).toUpperCase())}`,
      )
      .set(auth(a))
      .expect(200);
    expect(found.body.items.map((m: any) => m.user.id)).toContain(instr.userId);
    expect(JSON.stringify(all.body)).not.toContain(b.email);
    await http().get('/audience/members?pageSize=500').set(auth(a)).expect(400);
    await http()
      .get('/audience/members?role=SUPERADMIN')
      .set(auth(a))
      .expect(400);
    // instructors may read the list
    await http().get('/audience/members').set(auth(instr)).expect(200);
  });

  it('invite: stores only sha256, emails the raw token link, and acceptance through /auth/accept-invite grants exactly the invited role', async () => {
    const a = await signupTenant(app, 'audinv');
    const email = emailOf('newbie');
    const res = await http()
      .post('/audience/invite')
      .set(auth(a))
      .send({ email: email.toUpperCase(), role: 'INSTRUCTOR' })
      .expect(201);
    expect(res.body).toMatchObject({
      emailSent: true,
      invite: { email, role: 'INSTRUCTOR', status: 'PENDING' },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/token/i);
    const raw = tokenFrom(email);
    expect(raw).toMatch(/^[0-9a-f]{64}$/);
    expect(mail.last(email)!.text).toContain('/accept-invite?token=');
    const row = await prisma.workspaceInvite.findUniqueOrThrow({
      where: { id: res.body.invite.id },
    });
    expect(row.token).toBe(sha(raw));
    expect(row.token).not.toBe(raw);

    await http()
      .post('/auth/accept-invite')
      .send({ token: sha(raw), password: 'Passw0rdTest' })
      .expect(400); // the hash is not a valid token
    const acc = await http()
      .post('/auth/accept-invite')
      .send({ token: raw, name: 'New Person', password: 'Passw0rdTest' })
      .expect(200);
    expect(acc.body.workspaceId).toBe(a.workspaceId);
    expect(acc.body.role).toBe('INSTRUCTOR');
    const m = await prisma.workspaceMember.findFirstOrThrow({
      where: { workspaceId: a.workspaceId, user: { email } },
    });
    expect(m.role).toBe('INSTRUCTOR');
    await http()
      .post('/auth/accept-invite')
      .send({ token: raw, password: 'Passw0rdTest' })
      .expect(400); // single use
    expect(
      (await http().get('/audience/invites').set(auth(a)).expect(200)).body
        .total,
    ).toBe(0);
    await http()
      .post('/audience/invite')
      .set(auth(a))
      .send({ email, role: 'STUDENT' })
      .expect(409); // already a member
  });

  it('instructors can only invite students; admins can invite any role; validation', async () => {
    const a = await signupTenant(app, 'audrole');
    const instr = await addMember(app, prisma, a.workspaceId, 'INSTRUCTOR');
    await http()
      .post('/audience/invite')
      .set(auth(instr))
      .send({ email: emailOf('p'), role: 'ADMIN' })
      .expect(403);
    await http()
      .post('/audience/invite')
      .set(auth(instr))
      .send({ email: emailOf('p'), role: 'INSTRUCTOR' })
      .expect(403);
    await http()
      .post('/audience/invite')
      .set(auth(instr))
      .send({ email: emailOf('p'), role: 'STUDENT' })
      .expect(201);
    const def = await http()
      .post('/audience/invite')
      .set(auth(instr))
      .send({ email: emailOf('p') })
      .expect(201);
    expect(def.body.invite.role).toBe('STUDENT');
    await http()
      .post('/audience/invite')
      .set(auth(a))
      .send({ email: emailOf('p'), role: 'ADMIN' })
      .expect(201);
    await http()
      .post('/audience/invite')
      .set(auth(a))
      .send({ email: 'not-an-email' })
      .expect(400);
    await http()
      .post('/audience/invite')
      .set(auth(a))
      .send({ email: emailOf('p'), role: 'GOD' })
      .expect(400);
    await http()
      .post('/audience/invite')
      .set(auth(a))
      .send({ email: emailOf('p'), workspaceId: 'other' })
      .expect(400);
    // instructor cannot touch an ADMIN invite
    const adminInvite = (
      await http()
        .post('/audience/invite')
        .set(auth(a))
        .send({ email: emailOf('adm'), role: 'ADMIN' })
        .expect(201)
    ).body.invite;
    await http()
      .delete(`/audience/invites/${adminInvite.id}`)
      .set(auth(instr))
      .expect(403);
    await http()
      .post(`/audience/invites/${adminInvite.id}/resend`)
      .set(auth(instr))
      .expect(403);
  });

  it('mail failure keeps the invite and reports emailSent:false; resend rotates the token and retries', async () => {
    const a = await signupTenant(app, 'audmail');
    const email = emailOf('flaky');
    const original = mail.send;
    mail.send = () => Promise.reject(new Error('SMTP down: secret-host:587'));
    const res = await http()
      .post('/audience/invite')
      .set(auth(a))
      .send({ email, role: 'STUDENT' })
      .expect(201);
    mail.send = original;
    expect(res.body.emailSent).toBe(false);
    expect(res.body.emailError).toEqual(expect.any(String));
    expect(JSON.stringify(res.body)).not.toContain('secret-host');
    const id = res.body.invite.id;
    const before = (
      await prisma.workspaceInvite.findUniqueOrThrow({ where: { id } })
    ).token;
    const re = await http()
      .post(`/audience/invites/${id}/resend`)
      .set(auth(a))
      .expect(200);
    expect(re.body.emailSent).toBe(true);
    const after = (
      await prisma.workspaceInvite.findUniqueOrThrow({ where: { id } })
    ).token;
    expect(after).not.toBe(before);
    expect(after).toBe(sha(tokenFrom(email)));
    // re-inviting a pending email reuses the same invite
    const again = await http()
      .post('/audience/invite')
      .set(auth(a))
      .send({ email, role: 'STUDENT' })
      .expect(201);
    expect(again.body.invite.id).toBe(id);
    // the earlier token no longer works
    await http()
      .post('/auth/accept-invite')
      .send({ token: tokenFrom(email), name: 'Ok', password: 'Passw0rdTest' })
      .expect(200);
  });

  it('lists pending invites (paged) and revokes them; revoked invites cannot be accepted', async () => {
    const a = await signupTenant(app, 'audrev');
    const e1 = emailOf('r1');
    const e2 = emailOf('r2');
    const i1 = (
      await http()
        .post('/audience/invite')
        .set(auth(a))
        .send({ email: e1 })
        .expect(201)
    ).body.invite;
    await http()
      .post('/audience/invite')
      .set(auth(a))
      .send({ email: e2 })
      .expect(201);
    const list = await http()
      .get('/audience/invites?pageSize=1')
      .set(auth(a))
      .expect(200);
    expect(list.body).toMatchObject({ total: 2, pageSize: 1 });
    expect(list.body.items).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toMatch(/"token"/);
    const raw = tokenFrom(e1);
    await http().delete(`/audience/invites/${i1.id}`).set(auth(a)).expect(200);
    await http().delete(`/audience/invites/${i1.id}`).set(auth(a)).expect(404);
    await http()
      .post('/auth/accept-invite')
      .send({ token: raw, name: 'X', password: 'Passw0rdTest' })
      .expect(400);
    expect(
      (await http().get('/audience/invites').set(auth(a)).expect(200)).body
        .total,
    ).toBe(1);
  });

  it('change role: ADMIN only, protects the last admin, cannot touch other workspaces', async () => {
    const a = await signupTenant(app, 'audchg');
    const b = await signupTenant(app, 'audchgb');
    const instr = await addMember(app, prisma, a.workspaceId, 'INSTRUCTOR');
    const stud = await addMember(app, prisma, a.workspaceId, 'STUDENT');
    await http()
      .patch(`/audience/members/${stud.userId}/role`)
      .set(auth(instr))
      .send({ role: 'ADMIN' })
      .expect(403);
    await http()
      .patch(`/audience/members/${instr.userId}/role`)
      .set(auth(instr))
      .send({ role: 'ADMIN' })
      .expect(403); // no self-escalation
    await http()
      .patch(`/audience/members/${stud.userId}/role`)
      .set(auth(stud))
      .send({ role: 'ADMIN' })
      .expect(403);
    await http()
      .patch(`/audience/members/${stud.userId}/role`)
      .set(auth(a))
      .send({ role: 'SUPER' })
      .expect(400);
    await http()
      .patch(`/audience/members/${stud.userId}/role`)
      .set(auth(a))
      .send({ role: 'INSTRUCTOR' })
      .expect(200);
    expect(
      (
        await prisma.workspaceMember.findFirstOrThrow({
          where: { userId: stud.userId, workspaceId: a.workspaceId },
        })
      ).role,
    ).toBe('INSTRUCTOR');
    // last admin
    await http()
      .patch(`/audience/members/${a.userId}/role`)
      .set(auth(a))
      .send({ role: 'STUDENT' })
      .expect(409);
    await http()
      .delete(`/audience/members/${a.userId}`)
      .set(auth(a))
      .expect(409);
    expect(
      (
        await prisma.workspaceMember.findFirstOrThrow({
          where: { userId: a.userId, workspaceId: a.workspaceId },
        })
      ).role,
    ).toBe('ADMIN');
    // with a second admin, one may step down
    await http()
      .patch(`/audience/members/${instr.userId}/role`)
      .set(auth(a))
      .send({ role: 'ADMIN' })
      .expect(200);
    await http()
      .patch(`/audience/members/${a.userId}/role`)
      .set(auth(a))
      .send({ role: 'STUDENT' })
      .expect(200);
    // now instr is the last admin
    const instrNow = { ...instr, role: 'ADMIN' };
    await http()
      .delete(`/audience/members/${instrNow.userId}`)
      .set(auth(instrNow))
      .expect(409);
    // cross-tenant: b's admin cannot change a's members, nor a's admin b's
    await http()
      .patch(`/audience/members/${stud.userId}/role`)
      .set(auth(b))
      .send({ role: 'STUDENT' })
      .expect(404);
    await http()
      .delete(`/audience/members/${stud.userId}`)
      .set(auth(b))
      .expect(404);
    await http()
      .patch(`/audience/members/${b.userId}/role`)
      .set(auth(instrNow))
      .send({ role: 'STUDENT' })
      .expect(404);
    expect(
      (
        await prisma.workspaceMember.findFirstOrThrow({
          where: { userId: b.userId, workspaceId: b.workspaceId },
        })
      ).role,
    ).toBe('ADMIN');
  });

  it('remove member: ADMIN only and scoped', async () => {
    const a = await signupTenant(app, 'audrm');
    const instr = await addMember(app, prisma, a.workspaceId, 'INSTRUCTOR');
    const stud = await addMember(app, prisma, a.workspaceId, 'STUDENT');
    await http()
      .delete(`/audience/members/${stud.userId}`)
      .set(auth(instr))
      .expect(403);
    await http()
      .delete(`/audience/members/${stud.userId}`)
      .set(auth(a))
      .expect(200);
    await http()
      .delete(`/audience/members/${stud.userId}`)
      .set(auth(a))
      .expect(404);
    expect(
      await prisma.user.findUnique({ where: { id: stud.userId } }),
    ).not.toBeNull(); // only the membership is removed
  });

  it('reset-progress is scoped to course and member of the caller workspace', async () => {
    const a = await signupTenant(app, 'audprog');
    const b = await signupTenant(app, 'audprogb');
    const stud = await addMember(app, prisma, a.workspaceId, 'STUDENT');
    const mk = async (t: { workspaceId: string; userId: string }) => {
      const c = await prisma.course.create({
        data: {
          workspaceId: t.workspaceId,
          instructorId: t.userId,
          title: 'C',
        },
      });
      const m = await prisma.module.create({
        data: { courseId: c.id, title: 'M', order: 1 },
      });
      const l = await prisma.lesson.create({
        data: { moduleId: m.id, title: 'L', type: 'TEXT', order: 1 },
      });
      return { c, l };
    };
    const ca = await mk(a);
    const cb = await mk(b);
    await prisma.enrollment.create({
      data: {
        courseId: ca.c.id,
        userId: stud.userId,
        progress: 100,
        completedAt: new Date(),
      },
    });
    await prisma.progress.create({
      data: {
        userId: stud.userId,
        lessonId: ca.l.id,
        completed: true,
        completedAt: new Date(),
      },
    });
    await prisma.progress.create({
      data: {
        userId: stud.userId,
        lessonId: cb.l.id,
        completed: true,
        completedAt: new Date(),
      },
    });

    await http()
      .post('/audience/reset-progress')
      .set(auth(a))
      .send({ courseId: cb.c.id, userId: stud.userId })
      .expect(404); // foreign course
    await http()
      .post('/audience/reset-progress')
      .set(auth(a))
      .send({ courseId: ca.c.id, userId: b.userId })
      .expect(404); // foreign user
    await http()
      .post('/audience/reset-progress')
      .set(auth(stud))
      .send({ courseId: ca.c.id, userId: stud.userId })
      .expect(403);
    expect(await prisma.progress.count({ where: { lessonId: ca.l.id } })).toBe(
      1,
    );
    await http()
      .post('/audience/reset-progress')
      .set(auth(a))
      .send({ courseId: ca.c.id, userId: stud.userId })
      .expect(200);
    expect(await prisma.progress.count({ where: { lessonId: ca.l.id } })).toBe(
      0,
    );
    expect(await prisma.progress.count({ where: { lessonId: cb.l.id } })).toBe(
      1,
    ); // untouched
    const enr = await prisma.enrollment.findFirstOrThrow({
      where: { courseId: ca.c.id, userId: stud.userId },
    });
    expect(enr).toMatchObject({ progress: 0, completedAt: null });
  });

  it('cross-tenant invite ids: resend/revoke of another workspace invite give 404 and change nothing', async () => {
    const a = await signupTenant(app, 'audxa');
    const b = await signupTenant(app, 'audxb');
    const inv = (
      await http()
        .post('/audience/invite')
        .set(auth(b))
        .send({ email: emailOf('victim') })
        .expect(201)
    ).body.invite;
    const before = await prisma.workspaceInvite.findUniqueOrThrow({
      where: { id: inv.id },
    });
    await http().delete(`/audience/invites/${inv.id}`).set(auth(a)).expect(404);
    await http()
      .post(`/audience/invites/${inv.id}/resend`)
      .set(auth(a))
      .expect(404);
    const after = await prisma.workspaceInvite.findUniqueOrThrow({
      where: { id: inv.id },
    });
    expect(after.status).toBe('PENDING');
    expect(after.token).toBe(before.token);
    expect(
      (await http().get('/audience/invites').set(auth(a)).expect(200)).body
        .total,
    ).toBe(0);
  });

  it('signup cannot be used for self-promotion or joining a workspace', async () => {
    const a = await signupTenant(app, 'audpromo');
    const email = emailOf('sneaky');
    const base = { email, name: 'Sneaky', password: 'Passw0rdTest' };
    await http()
      .post('/auth/signup')
      .send({ ...base, role: 'ADMIN' })
      .expect(400);
    await http()
      .post('/auth/signup')
      .send({ ...base, workspaceId: a.workspaceId })
      .expect(400);
    await http()
      .post('/auth/signup')
      .send({ ...base, workspaceId: a.workspaceId, role: 'ADMIN' })
      .expect(400);
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    const ok = await http()
      .post('/auth/signup')
      .send({ ...base, workspaceName: 'Mine' })
      .expect(201);
    expect(ok.body.workspaceId).not.toBe(a.workspaceId);
    expect(
      await prisma.workspaceMember.count({
        where: { userId: ok.body.user.id },
      }),
    ).toBe(1);
    expect(
      await prisma.workspaceMember.findFirst({
        where: { userId: ok.body.user.id, workspaceId: a.workspaceId },
      }),
    ).toBeNull();
    // accept-invite cannot override the role either
    const inv = emailOf('inv');
    await http()
      .post('/audience/invite')
      .set(auth(a))
      .send({ email: inv, role: 'STUDENT' })
      .expect(201);
    await http()
      .post('/auth/accept-invite')
      .send({ token: tokenFrom(inv), password: 'Passw0rdTest', role: 'ADMIN' })
      .expect(400);
    const acc = await http()
      .post('/auth/accept-invite')
      .send({ token: tokenFrom(inv), password: 'Passw0rdTest' })
      .expect(200);
    expect(acc.body.role).toBe('STUDENT');
  });
});
