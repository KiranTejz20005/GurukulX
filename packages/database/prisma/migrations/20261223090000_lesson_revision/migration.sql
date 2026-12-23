-- Existing lessons start at revision 1.
ALTER TABLE "Lesson" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1;
