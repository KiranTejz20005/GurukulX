import { INestApplication } from '@nestjs/common';
import { api, auth, Ctx, setupCtx } from './lms-helpers';
import { addMember } from './helpers';

describe('Forums (e2e)', () => {
  let c: Ctx;
  let app: INestApplication;
  beforeAll(async () => {
    c = await setupCtx();
    app = c.app;
  });
  afterAll(() => app.close());

  it('401 / role / validation', async () => {
    await api(app).get('/forums').expect(401);
    await api(app)
      .post('/forums')
      .set(auth(c.student))
      .send({ title: 'x' })
      .expect(403);
    await api(app).post('/forums').set(auth(c.admin)).send({}).expect(400);
    const f = (
      await api(app)
        .post('/forums')
        .set(auth(c.admin))
        .send({ title: 'General' })
        .expect(201)
    ).body;
    await api(app)
      .post(`/forums/${f.id}/posts`)
      .set(auth(c.student))
      .send({})
      .expect(400);
    await api(app)
      .post(`/forums/${f.id}/posts`)
      .set(auth(c.student))
      .send({ content: 'hi', userId: 'someone-else' })
      .expect(400);
  });

  it('posting uses the token user, never leaks email, paginates, and replies are posts', async () => {
    const f = (
      await api(app)
        .post('/forums')
        .set(auth(c.instructor))
        .send({ title: 'Q&A', description: 'ask' })
        .expect(201)
    ).body;
    const p1 = (
      await api(app)
        .post(`/forums/${f.id}/posts`)
        .set(auth(c.student))
        .send({ content: 'Question?' })
        .expect(201)
    ).body;
    expect(p1.userId).toBe(c.student.userId);
    expect(p1.user.email).toBeUndefined();
    await api(app)
      .post(`/forums/${f.id}/posts`)
      .set(auth(c.instructor))
      .send({ content: 'Answer.' })
      .expect(201);
    const page = (
      await api(app)
        .get(`/forums/${f.id}?pageSize=1`)
        .set(auth(c.student))
        .expect(200)
    ).body;
    expect(page.posts).toHaveLength(1);
    expect(page.postsTotal).toBe(2);
    expect(JSON.stringify(page)).not.toContain('@example.com');
    const list = (
      await api(app).get('/forums').set(auth(c.student)).expect(200)
    ).body;
    expect(list.find((x: any) => x.id === f.id)._count.posts).toBe(2);
    expect(
      (
        await api(app)
          .get(`/forums/${f.id}/posts`)
          .set(auth(c.student))
          .expect(200)
      ).body.total,
    ).toBe(2);
  });

  it('replies: nested one level, same forum only, cascade on delete, cross-tenant blocked', async () => {
    const f = (
      await api(app)
        .post('/forums')
        .set(auth(c.admin))
        .send({ title: 'Replies' })
        .expect(201)
    ).body;
    const f2 = (
      await api(app)
        .post('/forums')
        .set(auth(c.admin))
        .send({ title: 'Other forum' })
        .expect(201)
    ).body;
    const root = (
      await api(app)
        .post(`/forums/${f.id}/posts`)
        .set(auth(c.student))
        .send({ content: 'root' })
        .expect(201)
    ).body;
    const rep = (
      await api(app)
        .post(`/forums/${f.id}/posts`)
        .set(auth(c.instructor))
        .send({ content: 'reply', parentId: root.id })
        .expect(201)
    ).body;
    expect(rep.parentId).toBe(root.id);
    await api(app)
      .post(`/forums/${f.id}/posts`)
      .set(auth(c.student))
      .send({ content: 'deep', parentId: rep.id })
      .expect(400);
    await api(app)
      .post(`/forums/${f2.id}/posts`)
      .set(auth(c.student))
      .send({ content: 'x', parentId: root.id })
      .expect(404);
    await api(app)
      .post(`/forums/${f.id}/posts`)
      .set(auth(c.student))
      .send({ content: 'x', parentId: 'nope' })
      .expect(404);
    const B = c.other;
    await api(app)
      .post(`/forums/${f.id}/posts`)
      .set(auth(B))
      .send({ content: 'x', parentId: root.id })
      .expect(404);
    const view = (
      await api(app).get(`/forums/${f.id}`).set(auth(c.student)).expect(200)
    ).body;
    expect(view.postsTotal).toBe(1);
    expect(view.posts[0].replies.map((r: any) => r.content)).toEqual(['reply']);
    expect(JSON.stringify(view)).not.toContain('@example.com');
    await api(app)
      .delete(`/forums/posts/${root.id}`)
      .set(auth(c.instructor))
      .expect(200);
    expect(await c.prisma.forumPost.count({ where: { forumId: f.id } })).toBe(
      0,
    );
  });

  it('delete post: author or moderator only', async () => {
    const f = (
      await api(app)
        .post('/forums')
        .set(auth(c.admin))
        .send({ title: 'Mod' })
        .expect(201)
    ).body;
    const other = await addMember(
      app,
      c.prisma,
      c.admin.workspaceId,
      'STUDENT',
      'stu2',
    );
    const mine = (
      await api(app)
        .post(`/forums/${f.id}/posts`)
        .set(auth(c.student))
        .send({ content: 'mine' })
        .expect(201)
    ).body;
    await api(app)
      .delete(`/forums/posts/${mine.id}`)
      .set(auth(other))
      .expect(403);
    await api(app)
      .delete(`/forums/posts/${mine.id}`)
      .set(auth(c.student))
      .expect(200);
    const second = (
      await api(app)
        .post(`/forums/${f.id}/posts`)
        .set(auth(c.student))
        .send({ content: 'again' })
        .expect(201)
    ).body;
    await api(app)
      .delete(`/forums/posts/${second.id}`)
      .set(auth(c.instructor))
      .expect(200);
    await api(app)
      .delete(`/forums/posts/${second.id}`)
      .set(auth(c.instructor))
      .expect(404);
    expect(await c.prisma.forumPost.count({ where: { forumId: f.id } })).toBe(
      0,
    );
  });

  it('CROSS-TENANT: B cannot see, post to, moderate or delete A forums/posts', async () => {
    const f = (
      await api(app)
        .post('/forums')
        .set(auth(c.admin))
        .send({ title: 'A forum' })
        .expect(201)
    ).body;
    const post = (
      await api(app)
        .post(`/forums/${f.id}/posts`)
        .set(auth(c.student))
        .send({ content: 'A post' })
        .expect(201)
    ).body;
    const B = c.other;
    await api(app).get(`/forums/${f.id}`).set(auth(B)).expect(404);
    await api(app).get(`/forums/${f.id}/posts`).set(auth(B)).expect(404);
    await api(app)
      .post(`/forums/${f.id}/posts`)
      .set(auth(B))
      .send({ content: 'intrusion' })
      .expect(404);
    await api(app)
      .patch(`/forums/${f.id}`)
      .set(auth(B))
      .send({ title: 'x' })
      .expect(404);
    await api(app).delete(`/forums/${f.id}`).set(auth(B)).expect(404);
    await api(app).delete(`/forums/posts/${post.id}`).set(auth(B)).expect(404); // B is ADMIN of its own workspace
    expect(
      (await api(app).get('/forums').set(auth(B)).expect(200)).body.find(
        (x: any) => x.id === f.id,
      ),
    ).toBeUndefined();
    expect(await c.prisma.forumPost.count({ where: { forumId: f.id } })).toBe(
      1,
    );
    expect(
      (await c.prisma.forum.findUnique({ where: { id: f.id } }))?.title,
    ).toBe('A forum');
  });
});
