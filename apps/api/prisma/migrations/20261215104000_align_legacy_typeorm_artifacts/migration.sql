-- 对齐历史 TypeORM 产物与 Prisma schema：
--   1) 去掉 DB 侧默认值（id 的 uuid_generate_v4()、updated_at 的 now()；Prisma 客户端负责生成）
--   2) 把 TypeORM 自动命名的约束改回 Prisma 命名
-- 幂等：在 0_init 新建的库（已是目标状态）与旧 TypeORM 库上均可安全执行。

ALTER TABLE "projects" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "pages" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "projects" ALTER COLUMN "updated_at" DROP DEFAULT;
ALTER TABLE "pages" ALTER COLUMN "updated_at" DROP DEFAULT;
ALTER TABLE "ai_settings" ALTER COLUMN "updated_at" DROP DEFAULT;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'PK_6271df0a7aed1d6c0691ce6ac50' AND conrelid = 'public.projects'::regclass
  ) THEN
    ALTER TABLE "projects" RENAME CONSTRAINT "PK_6271df0a7aed1d6c0691ce6ac50" TO "projects_pkey";
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'PK_8f21ed625aa34c8391d636b7d3b' AND conrelid = 'public.pages'::regclass
  ) THEN
    ALTER TABLE "pages" RENAME CONSTRAINT "PK_8f21ed625aa34c8391d636b7d3b" TO "pages_pkey";
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'PK_b6c95e8fdde441f7e72e1d4f10c' AND conrelid = 'public.ai_settings'::regclass
  ) THEN
    ALTER TABLE "ai_settings" RENAME CONSTRAINT "PK_b6c95e8fdde441f7e72e1d4f10c" TO "ai_settings_pkey";
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'FK_25bc849b1383b42eb02bd4c58a6' AND conrelid = 'public.pages'::regclass
  ) THEN
    ALTER TABLE "pages" RENAME CONSTRAINT "FK_25bc849b1383b42eb02bd4c58a6" TO "pages_project_id_fkey";
  END IF;
END $$;
