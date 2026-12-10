import type { PrismaService } from '../prisma/prisma.service';
import {
  completedLessonsByEnrollment,
  lessonTotalsByCourse,
} from './progress.util';

const prismaReturning = (rows: unknown[]) => {
  const queryRaw = jest.fn<Promise<unknown[]>, [{ values: unknown[] }]>();
  queryRaw.mockResolvedValue(rows);
  return {
    prisma: { $queryRaw: queryRaw } as unknown as PrismaService,
    queryRaw,
  };
};

describe('lessonTotalsByCourse', () => {
  it('maps grouped rows by course id', async () => {
    const { prisma } = prismaReturning([
      { courseId: 'a', n: 3 },
      { courseId: 'b', n: 0 },
    ]);
    const totals = await lessonTotalsByCourse(prisma, 'ws1');
    expect(totals.get('a')).toBe(3);
    expect(totals.get('b')).toBe(0);
    expect(totals.get('missing')).toBeUndefined();
  });

  it('scopes the query to the workspace and the requested courses', async () => {
    const { prisma, queryRaw } = prismaReturning([]);
    await lessonTotalsByCourse(prisma, 'ws1', ['c1', 'c2']);
    const sql = queryRaw.mock.calls[0][0];
    expect(sql.values).toEqual(expect.arrayContaining(['ws1', 'c1', 'c2']));
  });

  it('does not produce invalid SQL for an empty course list', async () => {
    const { prisma, queryRaw } = prismaReturning([]);
    await expect(lessonTotalsByCourse(prisma, 'ws1', [])).resolves.toEqual(
      new Map(),
    );
    expect(queryRaw.mock.calls[0][0].values).toContain('');
  });
});

describe('completedLessonsByEnrollment', () => {
  it('keys counts by course and user', async () => {
    const { prisma } = prismaReturning([
      { courseId: 'a', userId: 'u1', n: 2 },
      { courseId: 'a', userId: 'u2', n: 5 },
    ]);
    const done = await completedLessonsByEnrollment(prisma, 'ws1');
    expect(done.get('a:u1')).toBe(2);
    expect(done.get('a:u2')).toBe(5);
    expect(done.get('a:u3')).toBeUndefined();
  });
});
