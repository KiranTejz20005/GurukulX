import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, signupTenant, addMember, auth } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { NotificationsService } from '../src/notifications/notifications.service';

describe('Notifications (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let svc: NotificationsService;
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    svc = app.get(NotificationsService);
  });
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());
  const make = (workspaceId: string, n = 1, type = 'SYSTEM') =>
    Promise.all(
      Array.from({ length: n }, (_, i) =>
        svc.create({
          workspaceId,
          type,
          title: `T${i}`,
          message: `M${i}`,
          metadata: { i },
        }),
      ),
    );

  it('401 / 403 gates', async () => {
    const a = await signupTenant(app, 'nt');
    const stud = await addMember(app, prisma, a.workspaceId, 'STUDENT');
    await http().get('/notifications').expect(401);
    await http()
      .get('/notifications')
      .set('x-workspace-id', a.workspaceId)
      .expect(401);
    // Students have their own notifications but never see the ones shared by staff.
    await make(a.workspaceId, 1);
    const own = await http().get('/notifications').set(auth(stud)).expect(200);
    expect(own.body).toMatchObject({ total: 0, unreadCount: 0 });
    const [shared] = (
      await http().get('/notifications').set(auth(a)).expect(200)
    ).body.items;
    await http()
      .patch(`/notifications/${shared.id}/read`)
      .set(auth(stud))
      .expect(404);
    await http()
      .delete(`/notifications/${shared.id}`)
      .set(auth(stud))
      .expect(404);
    await http().delete('/notifications/clear-all').set(auth(stud)).expect(403);
  });

  it('create() keeps its contract (type is a free string, metadata JSON) and never throws', async () => {
    const a = await signupTenant(app, 'ntc');
    const n = await svc.create({
      workspaceId: a.workspaceId,
      type: 'SOMETHING_NEW',
      title: 'Hello',
      message: 'World',
      link: '/x',
      actorName: 'Bob',
      actorEmail: 'b@x.com',
      metadata: { k: 1 },
    });
    expect(n).toMatchObject({
      workspaceId: a.workspaceId,
      type: 'SOMETHING_NEW',
      read: false,
    });
    expect(
      await svc.create({
        workspaceId: 'does-not-exist',
        type: 'SYSTEM',
        title: 't',
        message: 'm',
      }),
    ).toBeNull();
    const list = await http().get('/notifications').set(auth(a)).expect(200);
    expect(list.body.items[0]).toMatchObject({
      title: 'Hello',
      metadata: { k: 1 },
      link: '/x',
    });
  });

  it('lists paginated per workspace (no demo seeding), counts unread, marks read', async () => {
    const a = await signupTenant(app, 'ntl');
    const b = await signupTenant(app, 'ntl2');
    expect(
      (await http().get('/notifications').set(auth(a)).expect(200)).body,
    ).toEqual({ items: [], total: 0, page: 1, pageSize: 20, unreadCount: 0 });
    await make(a.workspaceId, 5);
    await make(b.workspaceId, 3);
    const p = await http()
      .get('/notifications?pageSize=2&page=3')
      .set(auth(a))
      .expect(200);
    expect(p.body).toMatchObject({
      total: 5,
      page: 3,
      pageSize: 2,
      unreadCount: 5,
    });
    expect(p.body.items).toHaveLength(1);
    expect(
      (await http().get('/notifications/unread-count').set(auth(a)).expect(200))
        .body,
    ).toEqual({ count: 5 });
    const first = (await http().get('/notifications').set(auth(a)).expect(200))
      .body.items[0];
    await http()
      .patch(`/notifications/${first.id}/read`)
      .set(auth(a))
      .expect(200);
    await http()
      .patch(`/notifications/${first.id}/read`)
      .set(auth(a))
      .expect(200); // idempotent, not a toggle
    const seen = (await http().get('/notifications').set(auth(a)).expect(200))
      .body.items as { id: string; read: boolean }[];
    expect(seen.filter((n) => n.read).map((n) => n.id)).toEqual([first.id]);
    const unread = await http()
      .get('/notifications?unread=true')
      .set(auth(a))
      .expect(200);
    expect(unread.body.total).toBe(4);
    await http().get('/notifications?unread=maybe').set(auth(a)).expect(400);
    const all = await http()
      .patch('/notifications/mark-all-read')
      .set(auth(a))
      .expect(200);
    expect(all.body.updated).toBe(4);
    expect(
      (await http().get('/notifications/unread-count').set(auth(a)).expect(200))
        .body.count,
    ).toBe(0);
    expect(
      (await http().get('/notifications/unread-count').set(auth(b)).expect(200))
        .body.count,
    ).toBe(3); // untouched
  });

  it('cross-tenant: read/delete by id gives 404 and changes nothing; clear-all is ADMIN-only and scoped', async () => {
    const a = await signupTenant(app, 'ntx');
    const b = await signupTenant(app, 'ntx2');
    const instr = await addMember(app, prisma, a.workspaceId, 'INSTRUCTOR');
    const [theirs] = await make(b.workspaceId, 2);
    await http()
      .patch(`/notifications/${theirs!.id}/read`)
      .set(auth(a))
      .expect(404);
    await http()
      .delete(`/notifications/${theirs!.id}`)
      .set(auth(a))
      .expect(404);
    expect(
      (
        await prisma.notification.findUniqueOrThrow({
          where: { id: theirs!.id },
        })
      ).read,
    ).toBe(false);
    await make(a.workspaceId, 2);
    const mine = (await http().get('/notifications').set(auth(a)).expect(200))
      .body.items[0];
    await http()
      .delete(`/notifications/${mine.id}`)
      .set(auth(instr))
      .expect(200);
    await http().delete(`/notifications/${mine.id}`).set(auth(a)).expect(404);
    await http()
      .delete('/notifications/clear-all')
      .set(auth(instr))
      .expect(403);
    const cleared = await http()
      .delete('/notifications/clear-all')
      .set(auth(a))
      .expect(200);
    expect(cleared.body.deleted).toBe(1);
    expect(
      await prisma.notification.count({
        where: { workspaceId: b.workspaceId },
      }),
    ).toBe(2);
  });
});
