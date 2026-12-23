import { createHmac } from 'crypto';
import { createServer, IncomingHttpHeaders, Server } from 'http';
import { AddressInfo } from 'net';
import { api, auth, Ctx, mkCourse, setupCtx } from './lms-helpers';
import { drain } from './helpers';

interface Received {
  headers: IncomingHttpHeaders;
  body: string;
}

describe('webhooks (real HTTP receiver)', () => {
  let c: Ctx;
  let server: Server;
  let base: string;
  let received: Received[] = [];
  let answer = 200;

  beforeAll(async () => {
    c = await setupCtx();
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        received.push({ headers: req.headers, body });
        res.statusCode = answer;
        res.setHeader('Location', 'http://127.0.0.1:1/');
        res.end('ok');
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
  });
  afterAll(async () => {
    await c.app.close();
    await new Promise((r) => server.close(r));
  });
  beforeEach(async () => {
    await drain(c.app);
    received = [];
    answer = 200;
  });

  const create = async (events: string[], who = c.admin) =>
    (
      await api(c.app)
        .post('/webhooks')
        .set(auth(who))
        .send({ url: base, events })
        .expect(201)
    ).body as { id: string; secret: string };
  const deliveries = async (id: string) =>
    (
      await api(c.app)
        .get(`/webhooks/${id}/deliveries`)
        .set(auth(c.admin))
        .expect(200)
    ).body.items;
  const remove = (id: string) =>
    api(c.app).delete(`/webhooks/${id}`).set(auth(c.admin)).expect(200);

  it('is ADMIN only, validates events and the URL', async () => {
    await api(c.app).get('/webhooks').set(auth(c.instructor)).expect(403);
    const post = (body: object) =>
      api(c.app).post('/webhooks').set(auth(c.admin)).send(body);
    await post({ url: base, events: [] }).expect(400);
    await post({ url: base, events: ['nope'] }).expect(400);
    await post({ url: 'file:///etc/passwd', events: ['member.joined'] }).expect(
      400,
    );
    process.env.WEBHOOK_ALLOW_PRIVATE = 'false';
    try {
      await post({ url: base, events: ['member.joined'] }).expect(400);
      await post({
        url: 'https://169.254.169.254/latest',
        events: ['member.joined'],
      }).expect(400);
    } finally {
      process.env.WEBHOOK_ALLOW_PRIVATE = 'true';
    }
  });

  it('delivers a signed enrollment event once, to subscribed webhooks of that workspace only', async () => {
    const hook = await create(['enrollment.created']);
    const unrelated = await create(['course.completed']);
    const foreign = await create(['enrollment.created'], c.other);
    const course = await mkCourse(c.app, c.instructor, { published: true });
    for (let i = 0; i < 2; i++)
      await api(c.app)
        .post(`/courses/${course.id}/enroll`)
        .set(auth(c.student))
        .expect(200);
    await drain(c.app);
    expect(received).toHaveLength(1);
    const { headers, body } = received[0];
    const event = JSON.parse(body);
    expect(event).toMatchObject({
      type: 'enrollment.created',
      workspace: { id: c.admin.workspaceId },
      data: {
        user: { id: c.student.userId, email: c.student.email },
        course: { id: course.id, title: course.title },
      },
    });
    expect(headers['x-gurukulx-event']).toBe('enrollment.created');
    const [, t, v1] = /^t=(\d+),v1=([0-9a-f]+)$/.exec(
      headers['x-gurukulx-signature'] as string,
    )!;
    expect(v1).toBe(
      createHmac('sha256', hook.secret).update(`${t}.${body}`).digest('hex'),
    );
    expect(await deliveries(hook.id)).toMatchObject([
      { status: 'SUCCESS', attempts: 1, responseStatus: 200, error: null },
    ]);
    expect(await deliveries(unrelated.id)).toEqual([]);
    await api(c.app)
      .get(`/webhooks/${foreign.id}/deliveries`)
      .set(auth(c.admin))
      .expect(404);
    await api(c.app)
      .delete(`/webhooks/${hook.id}`)
      .set(auth(c.other))
      .expect(404);
    await remove(hook.id);
    await remove(unrelated.id);
  });

  it('retries a failing receiver with backoff, then gives up; redelivery works', async () => {
    const hook = await create(['course.published']);
    answer = 500;
    await mkCourse(c.app, c.instructor, { published: true });
    await drain(c.app);
    const [first] = await deliveries(hook.id);
    expect(first).toMatchObject({
      status: 'PENDING',
      attempts: 1,
      responseStatus: 500,
    });
    const job = await c.prisma.job.findFirstOrThrow({
      where: {
        type: 'webhook.deliver',
        payload: { path: ['deliveryId'], equals: first.id },
      },
    });
    expect(job.status).toBe('PENDING');
    expect(job.runAt.getTime()).toBeGreaterThan(Date.now() + 20_000);
    await drain(c.app);
    expect(received).toHaveLength(1); // not due yet
    for (let i = 0; i < 5; i++) {
      await c.prisma.job.update({
        where: { id: job.id },
        data: { runAt: new Date(0) },
      });
      await drain(c.app);
    }
    expect(received).toHaveLength(6);
    expect((await deliveries(hook.id))[0]).toMatchObject({
      status: 'FAILED',
      attempts: 6,
    });
    answer = 204;
    await api(c.app)
      .post(`/webhooks/${hook.id}/deliveries/${first.id}/redeliver`)
      .set(auth(c.admin))
      .expect(201);
    await drain(c.app);
    expect(received[6].body).toBe(received[0].body);
    expect((await deliveries(hook.id))[0].status).toBe('SUCCESS');
    await remove(hook.id);
  });

  it('does not follow redirects', async () => {
    const hook = await create(['course.published']);
    answer = 302;
    await api(c.app)
      .post(`/webhooks/${hook.id}/test`)
      .set(auth(c.admin))
      .expect(201);
    await drain(c.app);
    expect(received).toHaveLength(1);
    expect((await deliveries(hook.id))[0]).toMatchObject({
      status: 'PENDING',
      responseStatus: 302,
    });
    await remove(hook.id);
  });

  it('a paused webhook receives nothing; rotating the secret changes the signature key', async () => {
    const hook = await create(['course.published']);
    const patch = (body: object) =>
      api(c.app).patch(`/webhooks/${hook.id}`).set(auth(c.admin)).send(body);
    const list = (
      await api(c.app).get('/webhooks').set(auth(c.admin)).expect(200)
    ).body;
    expect(JSON.stringify(list)).not.toContain('whsec_'); // shown only on creation and rotation
    await patch({ active: false }).expect(200);
    await mkCourse(c.app, c.instructor, { published: true });
    await drain(c.app);
    expect(received).toHaveLength(0);
    await api(c.app)
      .post(`/webhooks/${hook.id}/test`)
      .set(auth(c.admin))
      .expect(409);
    const rotated = await api(c.app)
      .post(`/webhooks/${hook.id}/rotate-secret`)
      .set(auth(c.admin))
      .expect(200);
    expect(rotated.body.secret).not.toBe(hook.secret);
    await patch({ active: null }).expect(400);
    await remove(hook.id);
  });
});

describe('job queue', () => {
  let c: Ctx;
  beforeAll(async () => {
    c = await setupCtx();
    await drain(c.app);
  });
  afterAll(() => c.app.close());

  it('two workers never run the same job, and an event lost to a rollback never fires', async () => {
    const { JobsService } = jest.requireActual<
      typeof import('../src/jobs/jobs.service')
    >('../src/jobs/jobs.service');
    const runs: string[] = [];
    const worker = () => {
      const w = new JobsService(c.prisma);
      w.register('test.once', {
        run: async (p: { n: string }) => {
          runs.push(p.n);
          await new Promise((r) => setTimeout(r, 5));
        },
      });
      return w;
    };
    const [a, b] = [worker(), worker()];
    for (let i = 0; i < 40; i++) await a.enqueue('test.once', { n: `${i}` });
    await c.prisma
      .$transaction(async (tx) => {
        await a.enqueue('test.once', { n: 'rolled-back' }, { tx });
        throw new Error('undo');
      })
      .catch(() => undefined);
    await Promise.all([a.drain(), b.drain()]);
    expect(runs).toHaveLength(40);
    expect(new Set(runs).size).toBe(40);
    expect(runs).not.toContain('rolled-back');
  });

  it('takes over a job whose worker died, and an atomic job leaves nothing behind when it fails', async () => {
    const { JobsService } = jest.requireActual<
      typeof import('../src/jobs/jobs.service')
    >('../src/jobs/jobs.service');
    const w = new JobsService(c.prisma);
    let ran = 0;
    w.register('test.stale', { run: () => Promise.resolve(void ran++) });
    w.register('test.atomic', {
      atomic: async (tx) => {
        await tx.tag.create({
          data: { workspaceId: c.admin.workspaceId, name: 'ghost' },
        });
        throw new Error('boom');
      },
    });
    const stale = await c.prisma.job.create({
      data: {
        type: 'test.stale',
        payload: {},
        status: 'RUNNING',
        attempts: 1,
        lockedAt: new Date(Date.now() - 3_600_000),
      },
    });
    await w.enqueue('test.atomic', {}, { maxAttempts: 1 });
    await w.drain();
    expect(ran).toBe(1);
    expect(
      (await c.prisma.job.findUniqueOrThrow({ where: { id: stale.id } }))
        .status,
    ).toBe('DONE');
    expect(await c.prisma.tag.count({ where: { name: 'ghost' } })).toBe(0);
    expect(
      await c.prisma.job.findFirst({
        where: { type: 'test.atomic' },
        orderBy: { createdAt: 'desc' },
      }),
    ).toMatchObject({ status: 'FAILED', lastError: 'boom' });
  });

  it('a new job runs at once even when the clock of this process is behind', async () => {
    const { JobsService } = jest.requireActual<
      typeof import('../src/jobs/jobs.service')
    >('../src/jobs/jobs.service');
    const w = new JobsService(c.prisma);
    let ran = 0;
    w.register('test.clock', { run: () => Promise.resolve(void ran++) });
    await drain(c.app); // jobs of other types are not for this worker
    const real = Date.now();
    jest.useFakeTimers({
      now: real - 60_000,
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
    try {
      await w.enqueue('test.clock', {});
      await w.drain();
    } finally {
      jest.useRealTimers();
    }
    expect(ran).toBe(1);
  });
});
