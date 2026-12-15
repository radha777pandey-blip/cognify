-- Cognify Non-Destructive Migration Helper for Existing Databases
-- Note: Do NOT run destructive statements (DROP TABLE / TRUNCATE / DELETE).
-- The application's startup initDatabase() also checks and applies missing columns/indexes safely.
-- Use this file to inspect or align indexes and collations when migrating an existing `learnmate` database to TiDB Cloud.

-- 1. Convert table collations from MySQL 8.0 default (utf8mb4_0900_ai_ci) to TiDB-compatible utf8mb4_unicode_ci
--    (Safe to run on MySQL 8.0 before mysqldump, or ensure exported SQL replaces utf8mb4_0900_ai_ci with utf8mb4_unicode_ci)
-- ALTER TABLE users CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- ALTER TABLE questions CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- ALTER TABLE assessments CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- ALTER TABLE assessment_responses CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 2. Add performance indexes if not already present (MySQL 8.0 / TiDB)
-- Check existing indexes first with: SHOW INDEX FROM questions; SHOW INDEX FROM assessments; SHOW INDEX FROM assessment_responses;
-- CREATE INDEX idx_questions_skill ON questions (skill);
-- CREATE INDEX idx_assessments_user_created ON assessments (user_id, created_at);
-- CREATE INDEX idx_assessments_status ON assessments (status);
-- CREATE INDEX idx_responses_assessment_order ON assessment_responses (assessment_id, question_order);
