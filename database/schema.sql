-- Cognify Cloud-Ready Relational Schema (MySQL 8.0 & TiDB Cloud Starter Compatible)
-- Safe, non-destructive DDL: uses CREATE TABLE IF NOT EXISTS and utf8mb4_unicode_ci.

CREATE TABLE IF NOT EXISTS users (
  id INT NOT NULL AUTO_INCREMENT,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(100) NOT NULL,
  password VARCHAR(255) NOT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS questions (
  id INT NOT NULL AUTO_INCREMENT,
  skill VARCHAR(50) NOT NULL,
  question_text TEXT NOT NULL,
  option_a TEXT NOT NULL,
  option_b TEXT NOT NULL,
  option_c TEXT NOT NULL,
  option_d TEXT NOT NULL,
  correct_option VARCHAR(10) NOT NULL,
  explanation TEXT,
  concept VARCHAR(100) DEFAULT 'General',
  difficulty VARCHAR(50) DEFAULT 'basic',
  is_ai_generated BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_questions_skill (skill)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assessments (
  id INT NOT NULL AUTO_INCREMENT,
  user_id INT NULL,
  skill VARCHAR(50) NOT NULL,
  total_questions INT NOT NULL DEFAULT 3,
  current_question_index INT NOT NULL DEFAULT 0,
  score INT NOT NULL DEFAULT 0,
  status VARCHAR(50) DEFAULT 'in_progress',
  stage VARCHAR(50) DEFAULT 'gatekeeper',
  max_questions INT DEFAULT 10,
  gatekeeper_passed BOOLEAN DEFAULT FALSE,
  stopped_reason VARCHAR(255) NULL,
  starting_recommendation TEXT NULL,
  adaptive_history JSON NULL,
  question_ids JSON NULL,
  skill_level VARCHAR(50) NULL,
  concept_analysis JSON NULL,
  personalized_recommendation JSON NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_assessments_user_created (user_id, created_at),
  KEY idx_assessments_status (status),
  CONSTRAINT fk_assessments_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assessment_responses (
  id INT NOT NULL AUTO_INCREMENT,
  assessment_id INT NOT NULL,
  question_id INT NOT NULL,
  question_order INT NOT NULL,
  selected_option VARCHAR(10) NULL,
  is_correct BOOLEAN NOT NULL DEFAULT FALSE,
  time_taken_seconds INT NULL,
  answered_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_responses_assessment_order (assessment_id, question_order),
  KEY idx_responses_question_id (question_id),
  CONSTRAINT fk_responses_assessment
    FOREIGN KEY (assessment_id) REFERENCES assessments (id) ON DELETE CASCADE,
  CONSTRAINT fk_responses_question
    FOREIGN KEY (question_id) REFERENCES questions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
