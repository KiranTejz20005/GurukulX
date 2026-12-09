/**
 * Idempotent demo seed. Safe to run any number of times: every row is keyed on a unique field
 * (email, slug, certificate number, ...) or looked up by a natural key before creation.
 *
 * Env:
 *   SEED_ADMIN_PASSWORD  password for ALL demo users (required in production, defaults to a dev value otherwise)
 *   SEED_DEMO=true       required to seed demo users when NODE_ENV=production
 *   SEED_API_KEY         optional: creates a demo API key with this exact value (must start with gk_live_)
 */
import { createHash } from 'node:crypto';
import { PrismaClient, Role, CourseType, LessonType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const isProd = process.env.NODE_ENV === 'production';
if (isProd && process.env.SEED_DEMO !== 'true') {
  console.error('Refusing to seed demo users with NODE_ENV=production (set SEED_DEMO=true to override).');
  process.exit(1);
}
const password = process.env.SEED_ADMIN_PASSWORD ?? (isProd ? '' : 'Password123!');
if (!password || password.length < 8) {
  console.error('SEED_ADMIN_PASSWORD must be set (min 8 chars).');
  process.exit(1);
}

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const daysAgo = (n: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d;
};
const ymd = (d: Date) => d.toISOString().slice(0, 10);

async function upsertUser(email: string, name: string, passwordHash: string) {
  return prisma.user.upsert({
    where: { email },
    update: { name },
    create: { email, name, passwordHash, emailVerifiedAt: new Date() },
  });
}

async function upsertMember(userId: string, workspaceId: string, role: Role) {
  return prisma.workspaceMember.upsert({
    where: { userId_workspaceId: { userId, workspaceId } },
    update: { role },
    create: { userId, workspaceId, role },
  });
}

async function seedWorkspace(opts: {
  slug: string;
  name: string;
  admin: { id: string };
  instructor: { id: string };
  student: { id: string };
  courseTitles: [string, string];
  salt: string;
}) {
  const { slug, name, admin, instructor, student } = opts;
  const workspace = await prisma.workspace.upsert({
    where: { slug },
    update: { name },
    create: { slug, name, branding: JSON.stringify({ primaryColor: '#2563eb', theme: 'dark' }) },
  });
  await upsertMember(admin.id, workspace.id, 'ADMIN');
  await upsertMember(instructor.id, workspace.id, 'INSTRUCTOR');
  await upsertMember(student.id, workspace.id, 'STUDENT');

  // Tags
  let group = await prisma.tagGroup.findFirst({ where: { workspaceId: workspace.id, name: 'Difficulty' } });
  group ??= await prisma.tagGroup.create({
    data: { workspaceId: workspace.id, name: 'Difficulty', selectionMode: 'SINGLE' },
  });
  const tagIds: string[] = [];
  for (const [tag, color] of [['Beginner', '#10b981'], ['Advanced', '#8b5cf6']] as const) {
    let t = await prisma.tag.findFirst({ where: { workspaceId: workspace.id, name: tag } });
    t ??= await prisma.tag.create({ data: { workspaceId: workspace.id, groupId: group.id, name: tag, color } });
    tagIds.push(t.id);
  }

  // Courses
  const courses = [];
  for (const [i, title] of opts.courseTitles.entries()) {
    let course = await prisma.course.findFirst({ where: { workspaceId: workspace.id, title } });
    course ??= await prisma.course.create({
      data: {
        workspaceId: workspace.id,
        instructorId: instructor.id,
        title,
        description: `${title}: demo course for ${name}.`,
        type: i === 1 ? CourseType.COMPLIANCE : CourseType.SELF_PACED,
        published: true,
      },
    });
    await prisma.courseTag.upsert({
      where: { courseId_tagId: { courseId: course.id, tagId: tagIds[i] } },
      update: {},
      create: { courseId: course.id, tagId: tagIds[i] },
    });
    courses.push(course);
  }

  // Module + lessons (course 1)
  const main = courses[0];
  let mod = await prisma.module.findFirst({ where: { courseId: main.id, order: 1 } });
  mod ??= await prisma.module.create({ data: { courseId: main.id, title: 'Module 1: Getting started', order: 1 } });

  const lessonDefs: Array<{ order: number; title: string; type: LessonType; content?: string }> = [
    { order: 1, title: 'Welcome', type: 'TEXT', content: '### Welcome\nThis is the first lesson.' },
    { order: 2, title: 'Knowledge check', type: 'QUIZ' },
    { order: 3, title: 'Assignment', type: 'ASSIGNMENT' },
  ];
  const lessons = [];
  for (const def of lessonDefs) {
    let lesson = await prisma.lesson.findFirst({ where: { moduleId: mod.id, order: def.order } });
    lesson ??= await prisma.lesson.create({ data: { moduleId: mod.id, isPublished: true, ...def } });
    lessons.push(lesson);
  }
  await prisma.quiz.upsert({
    where: { lessonId: lessons[1].id },
    update: {},
    create: {
      lessonId: lessons[1].id,
      passingScore: 70,
      questions: JSON.stringify([
        { id: 'q1', question: 'Which database backs GurukulX?', options: ['PostgreSQL', 'SQLite'], correctAnswer: 'PostgreSQL', points: 100 },
      ]),
    },
  });
  await prisma.assignment.upsert({
    where: { lessonId: lessons[2].id },
    update: {},
    create: { lessonId: lessons[2].id, prompt: 'Describe what you learned in one paragraph.' },
  });

  // Enrollment + progress + certificate
  await prisma.enrollment.upsert({
    where: { userId_courseId: { userId: student.id, courseId: main.id } },
    update: {},
    create: { userId: student.id, courseId: main.id, progress: 33 },
  });
  await prisma.progress.upsert({
    where: { userId_lessonId: { userId: student.id, lessonId: lessons[0].id } },
    update: {},
    create: { userId: student.id, lessonId: lessons[0].id, completed: true, completedAt: new Date() },
  });
  await prisma.certificate.upsert({
    where: { certificateNumber: `CERT-${opts.salt}-001` },
    update: {},
    create: { workspaceId: workspace.id, userId: student.id, courseId: main.id, certificateNumber: `CERT-${opts.salt}-001` },
  });
  await prisma.courseCompletionRecord.upsert({
    where: { courseId_userId_cycleNumber: { courseId: courses[1].id, userId: student.id, cycleNumber: 1 } },
    update: {},
    create: { courseId: courses[1].id, userId: student.id, status: 'in_progress' },
  });

  // Program, forum, media, widget
  let program = await prisma.program.findFirst({ where: { workspaceId: workspace.id, title: `${name} Track` } });
  program ??= await prisma.program.create({
    data: { workspaceId: workspace.id, title: `${name} Track`, published: true },
  });
  for (const [i, c] of courses.entries()) {
    await prisma.programCourse.upsert({
      where: { programId_courseId: { programId: program.id, courseId: c.id } },
      update: {},
      create: { programId: program.id, courseId: c.id, order: i + 1 },
    });
  }
  let forum = await prisma.forum.findFirst({ where: { workspaceId: workspace.id, title: 'General' } });
  forum ??= await prisma.forum.create({ data: { workspaceId: workspace.id, title: 'General', description: 'Ask anything.' } });
  if (!(await prisma.forumPost.findFirst({ where: { forumId: forum.id } }))) {
    await prisma.forumPost.create({ data: { forumId: forum.id, userId: student.id, content: `Hello from ${name}!` } });
  }
  await prisma.media.upsert({
    where: { storageKey: `seed/${slug}/syllabus.pdf` },
    update: {},
    create: {
      workspaceId: workspace.id,
      storageKey: `seed/${slug}/syllabus.pdf`,
      filename: 'syllabus.pdf',
      mimeType: 'application/pdf',
      size: 180000,
      status: 'READY',
      uploadedById: instructor.id,
    },
  });
  if (!(await prisma.widget.findFirst({ where: { workspaceId: workspace.id, name: 'Featured courses' } }))) {
    const widget = await prisma.widget.create({ data: { workspaceId: workspace.id, name: 'Featured courses' } });
    await prisma.widgetCourse.create({ data: { widgetId: widget.id, courseId: main.id, order: 1 } });
  }

  // Deterministic 14-day analytics rollups
  for (let i = 13; i >= 0; i--) {
    const date = ymd(daysAgo(i));
    const base = (i % 5) + 1;
    await prisma.analyticsOrgDaily.upsert({
      where: { workspaceId_date: { workspaceId: workspace.id, date } },
      update: {},
      create: {
        workspaceId: workspace.id, date,
        landingViews: 40 + base * 3, coursePageViews: 20 + base * 2, uniqueVisitors: 30 + base, enrollments: base, completions: base > 3 ? 1 : 0,
      },
    });
    await prisma.analyticsCourseDaily.upsert({
      where: { courseId_date: { courseId: main.id, date } },
      update: {},
      create: { workspaceId: workspace.id, courseId: main.id, date, views: 10 + base, enrollments: base, completions: base > 3 ? 1 : 0 },
    });
    await prisma.analyticsCountryDaily.upsert({
      where: { workspaceId_date_country: { workspaceId: workspace.id, date, country: 'IN' } },
      update: {},
      create: { workspaceId: workspace.id, date, country: 'IN', views: 15 + base, enrollments: base },
    });
  }

  // Optional demo API key (value provided by the operator, only its hash is stored)
  const rawKey = process.env.SEED_API_KEY;
  if (rawKey && slug === 'gurukulx') {
    if (!rawKey.startsWith('gk_live_') || rawKey.length < 24) throw new Error('SEED_API_KEY must start with gk_live_ and be >= 24 chars');
    const keyPrefix = rawKey.slice(0, 16);
    await prisma.apiKey.upsert({
      where: { keyPrefix },
      update: {},
      create: { workspaceId: workspace.id, name: 'Seeded demo key', keyPrefix, keyHash: sha256(rawKey), scopes: [] },
    });
  }
  return workspace;
}

async function main() {
  const passwordHash = await bcrypt.hash(password, 12);
  const admin = await upsertUser('admin@gurukulx.dev', 'GurukulX Admin', passwordHash);
  const instructor = await upsertUser('instructor@gurukulx.dev', 'Sarah Instructor', passwordHash);
  const student = await upsertUser('student@gurukulx.dev', 'Kiran Student', passwordHash);
  const admin2 = await upsertUser('admin@globex.dev', 'Globex Admin', passwordHash);
  const instructor2 = await upsertUser('instructor@globex.dev', 'Globex Instructor', passwordHash);
  const student2 = await upsertUser('student@globex.dev', 'Globex Student', passwordHash);

  const a = await seedWorkspace({
    slug: 'gurukulx', name: 'GurukulX Academy', admin, instructor, student, salt: 'GKX',
    courseTitles: ['Fullstack Foundations', 'Security & Compliance 2026'],
  });
  const b = await seedWorkspace({
    slug: 'globex', name: 'Globex Learning', admin: admin2, instructor: instructor2, student: student2, salt: 'GLX',
    courseTitles: ['Globex Onboarding', 'Globex Safety Training'],
  });
  // One user in both tenants (exercises workspace switching): student@gurukulx.dev is a STUDENT of Globex too.
  await upsertMember(student.id, b.id, 'STUDENT');

  console.log(`Seeded workspaces: ${a.slug}, ${b.slug}. Demo users: admin|instructor|student @gurukulx.dev / @globex.dev`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
