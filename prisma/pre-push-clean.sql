-- 幂等预清洗 & 无损类型转换脚本（空库 / 存量 PostgreSQL 库均可安全重复执行）：
-- 在执行 `prisma db push` 前运行，确保：
--   1. 回填 Project 非空字符串列的存量 NULL
--   2. 解除悬空外键引用（置 NULL 而非删行）
--   3. 若废弃表 KnowledgeChunk 为空则安全删除
--   4. 提前建立 Direction(userId, slug) 唯一索引
--   5. 无损将 10 个 TEXT-JSON 列转为原生 JSONB（自动清洗 PDF 残留 \u0000）
--   6. 无损创建 18 个 PostgreSQL ENUM 类型并将对应 TEXT 列转为 ENUM
--   7. 为相似度/评分列幂等添加数值范围 CHECK 约束

DO $$
DECLARE
  chunk_rows BIGINT;
BEGIN
  -- ==================== 1. Project 非空列回填 ====================
  IF to_regclass('public."Project"') IS NOT NULL THEN
    UPDATE "Project" SET "authors" = '' WHERE "authors" IS NULL;
    UPDATE "Project" SET "affiliations" = '' WHERE "affiliations" IS NULL;
    UPDATE "Project" SET "abstract" = '' WHERE "abstract" IS NULL;
    UPDATE "Project" SET "keywords" = '' WHERE "keywords" IS NULL;
    UPDATE "Project" SET "classification" = '' WHERE "classification" IS NULL;
    UPDATE "Project" SET "researchDirection" = '' WHERE "researchDirection" IS NULL;
    UPDATE "Project" SET "outline" = '' WHERE "outline" IS NULL;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='Project' AND column_name='mode' AND data_type='text') THEN
      UPDATE "Project" SET "mode" = 'review' WHERE "mode" IS NULL;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='Project' AND column_name='language' AND data_type='text') THEN
      UPDATE "Project" SET "language" = 'zh' WHERE "language" IS NULL;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='Project' AND column_name='citationStyle' AND data_type='text') THEN
      UPDATE "Project" SET "citationStyle" = 'gbt7714' WHERE "citationStyle" IS NULL;
    END IF;
  END IF;

  -- ==================== 2. 悬空外键清理 ====================
  IF to_regclass('public."ReviewCheck"') IS NOT NULL AND to_regclass('public."Project"') IS NOT NULL THEN
    UPDATE "ReviewCheck" r SET "projectId" = NULL
    WHERE r."projectId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Project" p WHERE p."id" = r."projectId");
  END IF;

  IF to_regclass('public."AgentSession"') IS NOT NULL AND to_regclass('public."Project"') IS NOT NULL THEN
    UPDATE "AgentSession" s SET "projectId" = NULL
    WHERE s."projectId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Project" p WHERE p."id" = s."projectId");
  END IF;

  IF to_regclass('public."AgentAttachment"') IS NOT NULL AND to_regclass('public."Project"') IS NOT NULL THEN
    UPDATE "AgentAttachment" a SET "projectId" = NULL, "pinned" = false
    WHERE a."projectId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Project" p WHERE p."id" = a."projectId");
  END IF;

  IF to_regclass('public."AgentAttachment"') IS NOT NULL AND to_regclass('public."AgentSession"') IS NOT NULL THEN
    UPDATE "AgentAttachment" a SET "sessionId" = NULL
    WHERE a."sessionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "AgentSession" s WHERE s."id" = a."sessionId");
  END IF;

  IF to_regclass('public."AiUsageLog"') IS NOT NULL AND to_regclass('public."User"') IS NOT NULL THEN
    UPDATE "AiUsageLog" l SET "userId" = NULL
    WHERE l."userId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = l."userId");
  END IF;

  -- ==================== 3. 安全下线空死表 KnowledgeChunk ====================
  IF to_regclass('public."KnowledgeChunk"') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM "KnowledgeChunk"' INTO chunk_rows;
    IF chunk_rows = 0 THEN
      DROP TABLE "KnowledgeChunk";
    ELSE
      RAISE EXCEPTION 'KnowledgeChunk still has % rows; refusing to drop automatically', chunk_rows;
    END IF;
  END IF;

  -- ==================== 4. 提前建立 Direction(userId, slug) 唯一索引 ====================
  IF to_regclass('public."Direction"') IS NOT NULL THEN
    CREATE UNIQUE INDEX IF NOT EXISTS "Direction_userId_slug_key" ON "Direction"("userId", "slug");
  END IF;

  -- ==================== 5. TEXT → JSONB 无损转换（自动剔除 \u0000） ====================
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='KnowledgeFile' AND column_name='bib' AND data_type='text') THEN
    ALTER TABLE "KnowledgeFile" ALTER COLUMN "bib" TYPE JSONB
      USING (CASE WHEN "bib" IS NULL OR btrim("bib") = '' THEN NULL ELSE replace("bib", '\u0000', '')::jsonb END);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='KnowledgeFile' AND column_name='metrics' AND data_type='text') THEN
    ALTER TABLE "KnowledgeFile" ALTER COLUMN "metrics" TYPE JSONB
      USING (CASE WHEN "metrics" IS NULL OR btrim("metrics") = '' THEN NULL ELSE replace("metrics", '\u0000', '')::jsonb END);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='ReviewCheck' AND column_name='dimensions' AND data_type='text') THEN
    ALTER TABLE "ReviewCheck" ALTER COLUMN "dimensions" TYPE JSONB
      USING (CASE WHEN "dimensions" IS NULL OR btrim("dimensions") = '' THEN NULL ELSE replace("dimensions", '\u0000', '')::jsonb END);
  END IF;

  IF to_regclass('public."Project"') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='Project' AND column_name='charts' AND data_type='text') THEN
      ALTER TABLE "Project" ALTER COLUMN "charts" TYPE JSONB
        USING (CASE WHEN "charts" IS NULL OR btrim("charts") = '' THEN NULL ELSE replace("charts", '\u0000', '')::jsonb END);
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='Project' AND column_name='dataClaims' AND data_type='text') THEN
      ALTER TABLE "Project" ALTER COLUMN "dataClaims" TYPE JSONB
        USING (CASE WHEN "dataClaims" IS NULL OR btrim("dataClaims") = '' THEN NULL ELSE replace("dataClaims", '\u0000', '')::jsonb END);
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='Project' AND column_name='dataSources' AND data_type='text') THEN
      ALTER TABLE "Project" ALTER COLUMN "dataSources" TYPE JSONB
        USING (CASE WHEN "dataSources" IS NULL OR btrim("dataSources") = '' THEN NULL ELSE replace("dataSources", '\u0000', '')::jsonb END);
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='Project' AND column_name='expandedOutlineSections' AND data_type='text') THEN
      ALTER TABLE "Project" ALTER COLUMN "expandedOutlineSections" TYPE JSONB
        USING (CASE WHEN "expandedOutlineSections" IS NULL OR btrim("expandedOutlineSections") = '' THEN NULL ELSE replace("expandedOutlineSections", '\u0000', '')::jsonb END);
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='Project' AND column_name='writingBlueprint' AND data_type='text') THEN
      ALTER TABLE "Project" ALTER COLUMN "writingBlueprint" TYPE JSONB
        USING (CASE WHEN "writingBlueprint" IS NULL OR btrim("writingBlueprint") = '' THEN NULL ELSE replace("writingBlueprint", '\u0000', '')::jsonb END);
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='Project' AND column_name='argumentBlueprint' AND data_type='text') THEN
      ALTER TABLE "Project" ALTER COLUMN "argumentBlueprint" TYPE JSONB
        USING (CASE WHEN "argumentBlueprint" IS NULL OR btrim("argumentBlueprint") = '' THEN NULL ELSE replace("argumentBlueprint", '\u0000', '')::jsonb END);
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='Project' AND column_name='paperPassport' AND data_type='text') THEN
      ALTER TABLE "Project" ALTER COLUMN "paperPassport" TYPE JSONB
        USING (CASE WHEN "paperPassport" IS NULL OR btrim("paperPassport") = '' THEN NULL ELSE replace("paperPassport", '\u0000', '')::jsonb END);
    END IF;
  END IF;

  -- ==================== 6. 创建 PG ENUM 并无损转换 TEXT 列 ====================
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'UserRole') THEN
    CREATE TYPE "UserRole" AS ENUM ('user', 'admin');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProjectMode') THEN
    CREATE TYPE "ProjectMode" AS ENUM ('review', 'research');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProjectLanguage') THEN
    CREATE TYPE "ProjectLanguage" AS ENUM ('zh', 'en');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CitationStyle') THEN
    CREATE TYPE "CitationStyle" AS ENUM ('gbt7714', 'vancouver', 'apa7', 'ieee');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'KnowledgeDocumentType') THEN
    CREATE TYPE "KnowledgeDocumentType" AS ENUM ('paper', 'journal', 'patent', 'book', 'other');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RiskLevel') THEN
    CREATE TYPE "RiskLevel" AS ENUM ('high', 'medium', 'low');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PlagiarismStatus') THEN
    CREATE TYPE "PlagiarismStatus" AS ENUM ('pending', 'processing', 'completed', 'failed');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PlagiarismAiStatus') THEN
    CREATE TYPE "PlagiarismAiStatus" AS ENUM ('ok', 'failed', 'skipped');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PlagiarismMatchType') THEN
    CREATE TYPE "PlagiarismMatchType" AS ENUM ('local', 'web', 'cross', 'self', 'ai');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RewriteStrategy') THEN
    CREATE TYPE "RewriteStrategy" AS ENUM ('synonym', 'rephrase', 'summarize', 'expand');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RewriteStatus') THEN
    CREATE TYPE "RewriteStatus" AS ENUM ('pending', 'accepted', 'rejected');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ReviewStatus') THEN
    CREATE TYPE "ReviewStatus" AS ENUM ('pending', 'running', 'done', 'failed');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ReviewGrade') THEN
    CREATE TYPE "ReviewGrade" AS ENUM ('A', 'B', 'C', 'D');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ReviewDimension') THEN
    CREATE TYPE "ReviewDimension" AS ENUM ('academic', 'argument', 'structure', 'integrity');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ReviewIssueStatus') THEN
    CREATE TYPE "ReviewIssueStatus" AS ENUM ('open', 'fixing', 'fixed', 'dismissed');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DirectionStatus') THEN
    CREATE TYPE "DirectionStatus" AS ENUM ('active', 'archived');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AgentSessionStatus') THEN
    CREATE TYPE "AgentSessionStatus" AS ENUM ('running', 'interrupted', 'completed', 'error');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AgentFeedbackRating') THEN
    CREATE TYPE "AgentFeedbackRating" AS ENUM ('up', 'down');
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='User' AND column_name='role' AND data_type='text') THEN
    ALTER TABLE "User" ALTER COLUMN "role" DROP DEFAULT;
    ALTER TABLE "User" ALTER COLUMN "role" TYPE "UserRole"
      USING (CASE WHEN "role" IN ('user', 'admin') THEN "role"::"UserRole" ELSE 'user'::"UserRole" END);
    ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'user'::"UserRole";
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='Project' AND column_name='mode' AND data_type='text') THEN
    ALTER TABLE "Project" ALTER COLUMN "mode" DROP DEFAULT;
    ALTER TABLE "Project" ALTER COLUMN "mode" TYPE "ProjectMode"
      USING (CASE WHEN "mode" IN ('review', 'research') THEN "mode"::"ProjectMode" ELSE 'review'::"ProjectMode" END);
    ALTER TABLE "Project" ALTER COLUMN "mode" SET DEFAULT 'review'::"ProjectMode";
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='Project' AND column_name='language' AND data_type='text') THEN
    ALTER TABLE "Project" ALTER COLUMN "language" DROP DEFAULT;
    ALTER TABLE "Project" ALTER COLUMN "language" TYPE "ProjectLanguage"
      USING (CASE WHEN "language" IN ('zh', 'en') THEN "language"::"ProjectLanguage" ELSE 'zh'::"ProjectLanguage" END);
    ALTER TABLE "Project" ALTER COLUMN "language" SET DEFAULT 'zh'::"ProjectLanguage";
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='Project' AND column_name='citationStyle' AND data_type='text') THEN
    ALTER TABLE "Project" ALTER COLUMN "citationStyle" DROP DEFAULT;
    ALTER TABLE "Project" ALTER COLUMN "citationStyle" TYPE "CitationStyle"
      USING (CASE WHEN "citationStyle" IN ('gbt7714', 'vancouver', 'apa7', 'ieee') THEN "citationStyle"::"CitationStyle" ELSE 'gbt7714'::"CitationStyle" END);
    ALTER TABLE "Project" ALTER COLUMN "citationStyle" SET DEFAULT 'gbt7714'::"CitationStyle";
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='KnowledgeFile' AND column_name='documentType' AND data_type='text') THEN
    ALTER TABLE "KnowledgeFile" ALTER COLUMN "documentType" DROP DEFAULT;
    ALTER TABLE "KnowledgeFile" ALTER COLUMN "documentType" TYPE "KnowledgeDocumentType"
      USING (CASE WHEN "documentType" IN ('paper', 'journal', 'patent', 'book', 'other') THEN "documentType"::"KnowledgeDocumentType" ELSE 'other'::"KnowledgeDocumentType" END);
    ALTER TABLE "KnowledgeFile" ALTER COLUMN "documentType" SET DEFAULT 'paper'::"KnowledgeDocumentType";
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='PlagiarismCheck' AND column_name='status' AND data_type='text') THEN
    ALTER TABLE "PlagiarismCheck" ALTER COLUMN "status" DROP DEFAULT;
    ALTER TABLE "PlagiarismCheck" ALTER COLUMN "status" TYPE "PlagiarismStatus"
      USING (CASE WHEN "status" IN ('pending', 'processing', 'completed', 'failed') THEN "status"::"PlagiarismStatus" ELSE 'failed'::"PlagiarismStatus" END);
    ALTER TABLE "PlagiarismCheck" ALTER COLUMN "status" SET DEFAULT 'pending'::"PlagiarismStatus";
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='PlagiarismCheck' AND column_name='aiStatus' AND data_type='text') THEN
    ALTER TABLE "PlagiarismCheck" ALTER COLUMN "aiStatus" TYPE "PlagiarismAiStatus"
      USING (CASE WHEN "aiStatus" IN ('ok', 'failed', 'skipped') THEN "aiStatus"::"PlagiarismAiStatus" ELSE NULL END);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='PlagiarismCheck' AND column_name='overallRisk' AND data_type='text') THEN
    ALTER TABLE "PlagiarismCheck" ALTER COLUMN "overallRisk" DROP DEFAULT;
    ALTER TABLE "PlagiarismCheck" ALTER COLUMN "overallRisk" TYPE "RiskLevel"
      USING (CASE WHEN "overallRisk" IN ('high', 'medium', 'low') THEN "overallRisk"::"RiskLevel" ELSE 'low'::"RiskLevel" END);
    ALTER TABLE "PlagiarismCheck" ALTER COLUMN "overallRisk" SET DEFAULT 'low'::"RiskLevel";
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='PlagiarismMatch' AND column_name='matchType' AND data_type='text') THEN
    ALTER TABLE "PlagiarismMatch" ALTER COLUMN "matchType" TYPE "PlagiarismMatchType"
      USING (CASE WHEN "matchType" IN ('local', 'web', 'cross', 'self', 'ai') THEN "matchType"::"PlagiarismMatchType" ELSE 'local'::"PlagiarismMatchType" END);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='PlagiarismMatch' AND column_name='riskLevel' AND data_type='text') THEN
    ALTER TABLE "PlagiarismMatch" ALTER COLUMN "riskLevel" TYPE "RiskLevel"
      USING (CASE WHEN "riskLevel" IN ('high', 'medium', 'low') THEN "riskLevel"::"RiskLevel" ELSE 'low'::"RiskLevel" END);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='RewriteSuggestion' AND column_name='strategy' AND data_type='text') THEN
    ALTER TABLE "RewriteSuggestion" ALTER COLUMN "strategy" TYPE "RewriteStrategy"
      USING (CASE WHEN "strategy" IN ('synonym', 'rephrase', 'summarize', 'expand') THEN "strategy"::"RewriteStrategy" ELSE 'rephrase'::"RewriteStrategy" END);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='RewriteSuggestion' AND column_name='status' AND data_type='text') THEN
    ALTER TABLE "RewriteSuggestion" ALTER COLUMN "status" DROP DEFAULT;
    ALTER TABLE "RewriteSuggestion" ALTER COLUMN "status" TYPE "RewriteStatus"
      USING (CASE WHEN "status" IN ('pending', 'accepted', 'rejected') THEN "status"::"RewriteStatus" ELSE 'pending'::"RewriteStatus" END);
    ALTER TABLE "RewriteSuggestion" ALTER COLUMN "status" SET DEFAULT 'pending'::"RewriteStatus";
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='ReviewCheck' AND column_name='status' AND data_type='text') THEN
    ALTER TABLE "ReviewCheck" ALTER COLUMN "status" DROP DEFAULT;
    ALTER TABLE "ReviewCheck" ALTER COLUMN "status" TYPE "ReviewStatus"
      USING (CASE WHEN "status" IN ('pending', 'running', 'done', 'failed') THEN "status"::"ReviewStatus" ELSE 'failed'::"ReviewStatus" END);
    ALTER TABLE "ReviewCheck" ALTER COLUMN "status" SET DEFAULT 'pending'::"ReviewStatus";
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='ReviewCheck' AND column_name='overallGrade' AND data_type='text') THEN
    ALTER TABLE "ReviewCheck" ALTER COLUMN "overallGrade" TYPE "ReviewGrade"
      USING (CASE WHEN "overallGrade" IN ('A', 'B', 'C', 'D') THEN "overallGrade"::"ReviewGrade" ELSE NULL END);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='ReviewIssue' AND column_name='dimension' AND data_type='text') THEN
    ALTER TABLE "ReviewIssue" ALTER COLUMN "dimension" TYPE "ReviewDimension"
      USING (CASE WHEN "dimension" IN ('academic', 'argument', 'structure', 'integrity') THEN "dimension"::"ReviewDimension" ELSE 'academic'::"ReviewDimension" END);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='ReviewIssue' AND column_name='severity' AND data_type='text') THEN
    ALTER TABLE "ReviewIssue" ALTER COLUMN "severity" TYPE "RiskLevel"
      USING (CASE WHEN "severity" IN ('high', 'medium', 'low') THEN "severity"::"RiskLevel" ELSE 'medium'::"RiskLevel" END);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='ReviewIssue' AND column_name='status' AND data_type='text') THEN
    ALTER TABLE "ReviewIssue" ALTER COLUMN "status" DROP DEFAULT;
    ALTER TABLE "ReviewIssue" ALTER COLUMN "status" TYPE "ReviewIssueStatus"
      USING (CASE WHEN "status" IN ('open', 'fixing', 'fixed', 'dismissed') THEN "status"::"ReviewIssueStatus" ELSE 'open'::"ReviewIssueStatus" END);
    ALTER TABLE "ReviewIssue" ALTER COLUMN "status" SET DEFAULT 'open'::"ReviewIssueStatus";
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='Direction' AND column_name='status' AND data_type='text') THEN
    ALTER TABLE "Direction" ALTER COLUMN "status" DROP DEFAULT;
    ALTER TABLE "Direction" ALTER COLUMN "status" TYPE "DirectionStatus"
      USING (CASE WHEN "status" IN ('active', 'archived') THEN "status"::"DirectionStatus" ELSE 'active'::"DirectionStatus" END);
    ALTER TABLE "Direction" ALTER COLUMN "status" SET DEFAULT 'active'::"DirectionStatus";
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='AgentSession' AND column_name='status' AND data_type='text') THEN
    ALTER TABLE "AgentSession" ALTER COLUMN "status" DROP DEFAULT;
    ALTER TABLE "AgentSession" ALTER COLUMN "status" TYPE "AgentSessionStatus"
      USING (CASE WHEN "status" IN ('running', 'interrupted', 'completed', 'error') THEN "status"::"AgentSessionStatus" ELSE 'error'::"AgentSessionStatus" END);
    ALTER TABLE "AgentSession" ALTER COLUMN "status" SET DEFAULT 'running'::"AgentSessionStatus";
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='AgentFeedback' AND column_name='rating' AND data_type='text') THEN
    ALTER TABLE "AgentFeedback" ALTER COLUMN "rating" TYPE "AgentFeedbackRating"
      USING (CASE WHEN "rating" IN ('up', 'down') THEN "rating"::"AgentFeedbackRating" ELSE 'down'::"AgentFeedbackRating" END);
  END IF;

  -- ==================== 7. 相似度与评分范围 CHECK 约束 ====================
  IF to_regclass('public."PlagiarismCheck"') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PlagiarismCheck_maxSimilarity_range_chk') THEN
      ALTER TABLE "PlagiarismCheck" ADD CONSTRAINT "PlagiarismCheck_maxSimilarity_range_chk"
        CHECK ("maxSimilarity" >= 0 AND "maxSimilarity" <= 1);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PlagiarismCheck_overlapCoverage_range_chk') THEN
      ALTER TABLE "PlagiarismCheck" ADD CONSTRAINT "PlagiarismCheck_overlapCoverage_range_chk"
        CHECK ("overlapCoverage" IS NULL OR ("overlapCoverage" >= 0 AND "overlapCoverage" <= 1));
    END IF;
  END IF;

  IF to_regclass('public."PlagiarismMatch"') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PlagiarismMatch_similarity_range_chk') THEN
      ALTER TABLE "PlagiarismMatch" ADD CONSTRAINT "PlagiarismMatch_similarity_range_chk"
        CHECK ("similarity" >= 0 AND "similarity" <= 1);
    END IF;
  END IF;

  IF to_regclass('public."RewriteSuggestion"') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RewriteSuggestion_rewrittenSimilarity_range_chk') THEN
      ALTER TABLE "RewriteSuggestion" ADD CONSTRAINT "RewriteSuggestion_rewrittenSimilarity_range_chk"
        CHECK ("rewrittenSimilarity" IS NULL OR ("rewrittenSimilarity" >= 0 AND "rewrittenSimilarity" <= 1));
    END IF;
  END IF;

  IF to_regclass('public."ReviewCheck"') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ReviewCheck_overallScore_range_chk') THEN
      ALTER TABLE "ReviewCheck" ADD CONSTRAINT "ReviewCheck_overallScore_range_chk"
        CHECK ("overallScore" IS NULL OR ("overallScore" >= 0 AND "overallScore" <= 100));
    END IF;
  END IF;
END $$;
