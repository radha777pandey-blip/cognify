const mysql = require('mysql2/promise');
const dotenv = require('dotenv');
const fs = require('fs');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '.env') });

function parseBooleanEnv(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const normalized = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'required', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off', 'disable', 'disabled'].includes(normalized)) return false;
  return undefined;
}

function resolveSslCa() {
  const inlineOrPath = process.env.DB_SSL_CA || process.env.DB_CA_CERT;
  if (!inlineOrPath) return undefined;

  const trimmed = inlineOrPath.trim();
  if (!trimmed) return undefined;

  if (trimmed.includes('-----BEGIN CERTIFICATE-----')) {
    return trimmed.replace(/\\n/g, '\n');
  }

  const resolvedPath = path.isAbsolute(trimmed) ? trimmed : path.resolve(__dirname, trimmed);
  if (fs.existsSync(resolvedPath)) {
    return fs.readFileSync(resolvedPath, 'utf8');
  }

  return undefined;
}

function buildDbConfig() {
  const databaseUrl = process.env.DATABASE_URL ? process.env.DATABASE_URL.trim() : '';

  let host = process.env.DB_HOST || 'localhost';
  let port = Number(process.env.DB_PORT) || 3306;
  let user = process.env.DB_USER || 'root';
  let password = process.env.DB_PASSWORD || '';
  let database = process.env.DB_NAME || 'learnmate';
  let urlSslHint;

  if (databaseUrl) {
    const parsed = new URL(databaseUrl);
    host = parsed.hostname || host;
    port = parsed.port ? Number(parsed.port) : port;
    user = parsed.username ? decodeURIComponent(parsed.username) : user;
    password = parsed.password ? decodeURIComponent(parsed.password) : password;
    const dbPath = parsed.pathname ? parsed.pathname.replace(/^\//, '') : '';
    if (dbPath) database = dbPath;

    const sslParam = parsed.searchParams.get('ssl') || parsed.searchParams.get('ssl-mode') || parsed.searchParams.get('sslaccept');
    if (sslParam) {
      const lower = sslParam.toLowerCase();
      if (['false', '0', 'disabled', 'disable'].includes(lower)) {
        urlSslHint = false;
      } else {
        urlSslHint = true;
      }
    }
  }

  const explicitSsl = parseBooleanEnv(process.env.DB_SSL);
  const sslCa = resolveSslCa();
  const isLocalHost = ['localhost', '127.0.0.1', '::1'].includes(String(host).toLowerCase());
  const isCloudTlsDefault = String(host).toLowerCase().includes('.tidbcloud.com');

  const useSsl =
    explicitSsl !== undefined
      ? explicitSsl
      : urlSslHint !== undefined
        ? urlSslHint
        : Boolean(sslCa) || (!isLocalHost && isCloudTlsDefault);

  const config = {
    host,
    port,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: Math.max(Number(process.env.DB_POOL_LIMIT) || 10, 1),
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
    connectTimeout: Math.max(Number(process.env.DB_CONNECT_TIMEOUT_MS) || 10000, 1000),
    charset: 'utf8mb4',
  };

  if (useSsl) {
    const rejectUnauthorized = parseBooleanEnv(process.env.DB_SSL_REJECT_UNAUTHORIZED);
    config.ssl = {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: rejectUnauthorized !== undefined ? rejectUnauthorized : true,
      ...(sslCa ? { ca: sslCa } : {}),
    };
  }

  return config;
}

const dbConfig = buildDbConfig();
const pool = mysql.createPool(dbConfig);

const rawPool = pool.pool || pool;
if (rawPool && typeof rawPool.on === 'function') {
  rawPool.on('error', (err) => {
    console.error('MySQL/TiDB pool error:', err.code || err.message);
  });
}

async function checkDatabaseConnection() {
  await pool.query('SELECT 1 AS ok');
  return true;
}

async function closeDatabase() {
  await pool.end();
}

const questionsCatalog = [
  // --- PYTHON ---
  ['Python', 'What is the correct file extension for Python files?', '.pyt', '.pt', '.python', '.py', 'd', 'Python source code files conventionally end with the .py extension.'],
  ['Python', 'Which keyword is used to define a function in Python?', 'function', 'func', 'def', 'define', 'c', 'In Python, the def keyword is used to declare and define a function.'],
  ['Python', 'Which of the following data structures in Python is immutable?', 'Set', 'List', 'Dictionary', 'Tuple', 'd', 'Tuples are immutable sequence types whose elements cannot be modified after creation.'],

  // --- JAVASCRIPT ---
  ['JavaScript', 'Which keyword declares a block-scoped variable in modern JavaScript?', 'set', 'let', 'var', 'define', 'b', 'let and const declare block-scoped variables in modern JavaScript (ES6+).'],
  ['JavaScript', 'What does the strict equality operator (===) check in JavaScript?', 'Memory reference only', 'Both value and type without coercion', 'Type only', 'Value only', 'b', 'The strict equality operator (===) checks both value and type without type coercion.'],
  ['JavaScript', 'Which method appends one or more elements to the end of an array in JavaScript?', 'append()', 'insert()', 'pop()', 'push()', 'd', 'push() appends elements to the end of an array and returns the new length.'],

  // --- SQL ---
  ['SQL', 'Which statement is used to query and retrieve data from a database in SQL?', 'EXTRACT', 'FETCH', 'GET', 'SELECT', 'd', 'The SELECT statement is used to retrieve data records from one or more tables.'],
  ['SQL', 'Which SQL clause is used to filter records based on a specified condition?', 'WHERE', 'GROUP BY', 'ORDER BY', 'HAVING', 'a', 'The WHERE clause filters rows before any grouping occurs.'],
  ['SQL', 'Which SQL clause is used to sort the retrieved results in ascending or descending order?', 'ORDER BY', 'ARRANGE BY', 'GROUP BY', 'SORT BY', 'a', 'ORDER BY sorts query results in ASC or DESC sequence.'],

  // --- HTML/CSS ---
  ['HTML/CSS', 'Which HTML element represents the top-level heading on a webpage?', '<heading>', '<h1>', '<head>', '<h6>', 'b', 'The <h1> element represents the highest rank heading in HTML.'],
  ['HTML/CSS', 'Which CSS display property creates a two-dimensional grid layout?', 'align: matrix', 'layout: table', 'display: grid', 'float: center', 'c', 'display: grid initializes a two-dimensional grid formatting context.'],
  ['HTML/CSS', 'Which CSS box-model property creates spacing outside the element border?', 'margin', 'padding', 'spacing', 'outline', 'a', 'Margin provides spacing outside the border of an element.'],

  // --- C++ ---
  ['C++', 'Which operator is used to allocate memory dynamically on the heap in C++?', 'new', 'alloc', 'create', 'malloc', 'a', 'In C++, the new operator dynamically allocates memory on the heap and calls constructors.'],
  ['C++', 'Which feature in C++ allows functions or classes to operate with generic data types?', 'Templates', 'Inheritance', 'Encapsulation', 'Polymorphism', 'a', 'Templates enable generic programming in C++ by allowing types to be specified as parameters.'],
  ['C++', 'What is the minimum size of an empty class in C++ according to the ISO standard?', '4 bytes', 'At least 1 byte', '8 bytes', '0 bytes', 'b', 'An empty class has a size of at least 1 byte to ensure that two distinct objects have unique memory addresses.'],

  // --- JAVA ---
  ['Java', 'Which keyword is used to prevent a method from being overridden in Java?', 'const', 'abstract', 'static', 'final', 'd', 'Marking a method as final prevents subclasses from overriding it.'],
  ['Java', 'What is the root superclass of every class in the Java language?', 'java.lang.Object', 'java.lang.Root', 'java.lang.System', 'java.lang.Class', 'a', 'java.lang.Object is the ultimate ancestor class for all Java classes.'],
  ['Java', 'Which Java collection class preserves elements in their insertion order?', 'HashSet', 'TreeSet', 'PriorityQueue', 'LinkedHashSet', 'd', 'LinkedHashSet maintains a doubly-linked running list through its elements to preserve insertion order.'],

  // --- NODE.JS ---
  ['Node.js', 'Which JavaScript engine powers execution inside Node.js?', 'Chakra', 'V8', 'JavaScriptCore', 'SpiderMonkey', 'b', 'Node.js runs on Google Chrome’s open-source V8 JavaScript engine.'],
  ['Node.js', 'Which built-in core module is used for reading and writing files in Node.js?', 'http', 'path', 'fs', 'os', 'c', 'The fs (File System) module provides APIs for interacting with the file system.'],
  ['Node.js', 'What underlying library handles asynchronous non-blocking I/O in Node.js?', 'Webpack', 'npm', 'libuv', 'Babel', 'c', 'libuv is the multi-platform C library that powers Node.js asynchronous event-driven I/O.'],

  // --- PYTHON DJANGO ---
  ['Python Django', 'Which architectural design pattern does Django primarily follow?', 'MVVM (Model-View-ViewModel)', 'Microservices', 'MVT (Model-View-Template)', 'MVC (Model-View-Controller)', 'c', 'Django follows the MVT pattern, where Django itself acts as the controller.'],
  ['Python Django', 'Which CLI command creates new migration files from detected model changes in Django?', 'python manage.py inspectdb', 'python manage.py makemigrations', 'python manage.py migrate', 'python manage.py sqlmigrate', 'b', 'makemigrations inspects models and packages changes into migration scripts.'],
  ['Python Django', 'Which file in a Django project stores database connections, installed apps, and middleware configuration?', 'wsgi.py', 'urls.py', 'models.py', 'settings.py', 'd', 'settings.py is the central configuration file for a Django project.'],

  // --- BASIC AI ---
  ['Basic AI', 'Which search algorithm always finds the shortest path in an unweighted graph?', 'Linear Search', 'Depth-Limited Search', 'Breadth-First Search (BFS)', 'Depth-First Search (DFS)', 'c', 'Breadth-First Search (BFS) explores all neighbors level by level, ensuring the shortest path in unweighted graphs.'],
  ['Basic AI', 'In heuristic search algorithms like A*, what does the heuristic function h(n) estimate?', 'The number of expanded nodes', 'The estimated cost from current node n to the goal', 'The exact cost from the start node', 'The branching factor', 'b', 'A heuristic function h(n) estimates the remaining cost to reach the goal state from node n.'],
  ['Basic AI', 'What was the Turing Test proposed to evaluate in an artificial system?', 'Network security', 'Computer memory and throughput', 'Graphics rendering speed', 'Whether a computer can exhibit human-indistinguishable intelligence', 'd', 'Alan Turing designed the Turing Test to assess whether a machine could exhibit intelligent behavior indistinguishable from a human.'],

  // --- MACHINE LEARNING ---
  ['Machine Learning', 'Which paradigm of machine learning trains models using labeled input-output pairs?', 'Unsupervised Learning', 'Supervised Learning', 'Reinforcement Learning', 'Self-Organizing Maps', 'b', 'Supervised learning algorithms learn mapping functions from labeled training data.'],
  ['Machine Learning', 'What describes overfitting in machine learning?', 'The learning rate is too low', 'Strong performance on training data but poor generalization to unseen test data', 'Training faster than expected', 'Poor performance on both train and test data', 'b', 'Overfitting occurs when a model captures noise and idiosyncrasies of training data instead of general patterns.'],
  ['Machine Learning', 'Which evaluation metric is best suited for assessing binary classifiers on heavily imbalanced datasets?', 'Accuracy', 'F1-Score', 'Mean Absolute Error', 'R-squared', 'b', 'F1-score computes the harmonic mean of precision and recall, balancing false positives and false negatives.'],

  // --- ADVANCED AI ---
  ['Advanced AI', 'What core attention mechanism enables Transformer architectures to process entire sequences concurrently?', 'Convolutional pooling', 'Recurrent cell gating', 'Dense feedforward routing', 'Self-Attention (Scaled Dot-Product)', 'd', 'Self-attention computes dynamic weights across all token pairs in parallel, capturing long-range context.'],
  ['Advanced AI', 'In Reinforcement Learning, what dilemma describes balancing maximizing known rewards versus finding new actions?', 'Precision vs. Recall', 'Bias vs. Variance', 'Exploration vs. Exploitation', 'Underfitting vs. Overfitting', 'c', 'The exploration-exploitation trade-off balances gathering new information against exploiting known high-reward choices.'],
  ['Advanced AI', 'Which technique aligns Large Language Models with human preference rankings?', 'RLHF (Reinforcement Learning from Human Feedback)', 'K-Means Quantization', 'TF-IDF Regularization', 'Principal Component Alignment', 'a', 'RLHF trains a reward model based on human rankings to fine-tune model generation policies.'],

  // --- DEEP LEARNING ---
  ['Deep Learning', 'Which activation function defined as f(x) = max(0, x) helps mitigate vanishing gradients in deep networks?', 'Sigmoid', 'Tanh', 'ReLU (Rectified Linear Unit)', 'LeakyReLU(0)', 'c', 'ReLU returns x for x > 0 and 0 otherwise, providing constant gradient for positive activations.'],
  ['Deep Learning', 'Which neural network layer is specifically engineered to extract spatial features from images?', 'Convolutional Layer (Conv2D)', 'Embedding Layer', 'Dense Linear Layer', 'Recurrent Layer', 'a', 'Convolutional layers apply localized kernels across receptive fields to detect hierarchical spatial patterns.'],
  ['Deep Learning', 'What regularization technique randomly sets a fraction of neuron outputs to zero during training?', 'Batch Normalization', 'Weight Decay', 'Dropout', 'Gradient Clipping', 'c', 'Dropout prevents co-adaptation of neurons by randomly setting a subset of activations to zero during training.'],

  // --- PROBLEM SOLVING ---
  ['Problem Solving', 'What is the worst-case time complexity of Binary Search on a sorted array of n elements?', 'O(n log n)', 'O(1)', 'O(log n)', 'O(n)', 'c', 'Binary search divides the search space in half each step, yielding logarithmic O(log n) time complexity.'],
  ['Problem Solving', 'Which algorithm technique solves problems with optimal substructure and overlapping subproblems using memoization or tabulation?', 'Dynamic Programming', 'Greedy Approach', 'Brute Force', 'Divide and Conquer', 'a', 'Dynamic Programming avoids redundant computations by caching solutions to overlapping subproblems.'],
  ['Problem Solving', 'Which data structure follows Last-In, First-Out (LIFO) and is ideal for matching brackets and evaluating postfix expressions?', 'Heap', 'Queue', 'Stack', 'Linked List', 'c', 'A Stack operates on LIFO order, making it the ideal structure for syntax parsing, parentheses matching, and expression evaluation.'],

  // --- PATTERN RECOGNITION ---
  ['Pattern Recognition', 'Which clustering algorithm partitions observations into k clusters by iteratively updating centroids?', 'K-Nearest Neighbors (KNN)', 'Naive Bayes', 'Random Forest', 'K-Means Clustering', 'd', 'K-Means groups data into k clusters by assigning samples to the nearest centroid and recomputing centroids.'],
  ['Pattern Recognition', 'What is the primary objective of Principal Component Analysis (PCA)?', 'Dimensionality reduction while maximizing variance retention', 'Training recurrent networks', 'Generating pseudo-random samples', 'Supervised classification', 'a', 'PCA projects high-dimensional data onto orthogonal axes that maximize variance, reducing dimensionality.'],
  ['Pattern Recognition', 'What phenomenon in pattern recognition describes exponential sparsity of data points as the number of features grows?', 'Bayesian Drift', 'The Curse of Dimensionality', 'The Central Limit Theorem', 'The Law of Large Numbers', 'b', 'The Curse of Dimensionality describes how space volume grows exponentially with dimensions, causing data to become sparse.']
];

async function ensureIndex(connection, tableName, indexName, columnsSql) {
  const [indexes] = await connection.query(`SHOW INDEX FROM \`${tableName}\` WHERE Key_name = ?`, [indexName]);
  if (indexes.length === 0) {
    await connection.query(`CREATE INDEX \`${indexName}\` ON \`${tableName}\` (${columnsSql})`);
  }
}

async function initDatabase() {
  const connection = await pool.getConnection();
  try {
    // 1. users table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        full_name VARCHAR(100) NOT NULL,
        email VARCHAR(100) NOT NULL UNIQUE,
        password VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 2. questions table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS questions (
        id INT AUTO_INCREMENT PRIMARY KEY,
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
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_questions_skill (skill)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Ensure columns exist on existing table
    const [cols] = await connection.query('DESCRIBE questions');
    const existingCols = new Set(cols.map((c) => c.Field));
    if (!existingCols.has('concept')) {
      await connection.query("ALTER TABLE questions ADD COLUMN concept VARCHAR(100) DEFAULT 'General'");
    }
    if (!existingCols.has('difficulty')) {
      await connection.query("ALTER TABLE questions ADD COLUMN difficulty VARCHAR(50) DEFAULT 'basic'");
    }
    if (!existingCols.has('is_ai_generated')) {
      await connection.query('ALTER TABLE questions ADD COLUMN is_ai_generated BOOLEAN DEFAULT FALSE');
    }
    await ensureIndex(connection, 'questions', 'idx_questions_skill', 'skill');

    // 3. assessments table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS assessments (
        id INT AUTO_INCREMENT PRIMARY KEY,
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
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        completed_at TIMESTAMP NULL,
        INDEX idx_assessments_user_created (user_id, created_at),
        INDEX idx_assessments_status (status),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Ensure columns exist on existing assessments table
    const [assCols] = await connection.query('DESCRIBE assessments');
    const assColMap = new Map(assCols.map((c) => [c.Field, c]));

    // Modify status from legacy enum to VARCHAR(50) only if needed
    const statusCol = assColMap.get('status');
    if (statusCol && !String(statusCol.Type).toLowerCase().startsWith('varchar(50)')) {
      await connection.query("ALTER TABLE assessments MODIFY COLUMN status VARCHAR(50) DEFAULT 'in_progress'");
    }

    if (!assColMap.has('stage')) {
      await connection.query("ALTER TABLE assessments ADD COLUMN stage VARCHAR(50) DEFAULT 'gatekeeper'");
    }
    if (!assColMap.has('max_questions')) {
      await connection.query('ALTER TABLE assessments ADD COLUMN max_questions INT DEFAULT 10');
    }
    if (!assColMap.has('gatekeeper_passed')) {
      await connection.query('ALTER TABLE assessments ADD COLUMN gatekeeper_passed BOOLEAN DEFAULT FALSE');
    }
    if (!assColMap.has('stopped_reason')) {
      await connection.query('ALTER TABLE assessments ADD COLUMN stopped_reason VARCHAR(255) NULL');
    }
    if (!assColMap.has('starting_recommendation')) {
      await connection.query('ALTER TABLE assessments ADD COLUMN starting_recommendation TEXT NULL');
    }
    if (!assColMap.has('adaptive_history')) {
      await connection.query('ALTER TABLE assessments ADD COLUMN adaptive_history JSON NULL');
    }
    if (!assColMap.has('skill_level')) {
      await connection.query('ALTER TABLE assessments ADD COLUMN skill_level VARCHAR(50) NULL');
    }
    if (!assColMap.has('concept_analysis')) {
      await connection.query('ALTER TABLE assessments ADD COLUMN concept_analysis JSON NULL');
    }
    if (!assColMap.has('personalized_recommendation')) {
      await connection.query('ALTER TABLE assessments ADD COLUMN personalized_recommendation JSON NULL');
    }
    await ensureIndex(connection, 'assessments', 'idx_assessments_user_created', 'user_id, created_at');
    await ensureIndex(connection, 'assessments', 'idx_assessments_status', 'status');

    // 4. assessment_responses table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS assessment_responses (
        id INT AUTO_INCREMENT PRIMARY KEY,
        assessment_id INT NOT NULL,
        question_id INT NOT NULL,
        question_order INT NOT NULL,
        selected_option VARCHAR(10) NULL,
        is_correct BOOLEAN NOT NULL DEFAULT FALSE,
        time_taken_seconds INT NULL,
        answered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_responses_assessment_order (assessment_id, question_order),
        FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE,
        FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await ensureIndex(connection, 'assessment_responses', 'idx_responses_assessment_order', 'assessment_id, question_order');

    // Check existing skills in questions table to seed missing ones
    const [existingRows] = await connection.query('SELECT DISTINCT skill FROM questions');
    const existingSkills = new Set(existingRows.map((r) => r.skill));

    let seededCount = 0;
    for (const q of questionsCatalog) {
      if (!existingSkills.has(q[0])) {
        await connection.query(
          'INSERT INTO questions (skill, question_text, option_a, option_b, option_c, option_d, correct_option, explanation) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          q
        );
        seededCount++;
      }
    }

    if (seededCount > 0) {
      console.log(`Successfully seeded ${seededCount} new questions into the database.`);
    }
  } catch (error) {
    console.error('Error during initDatabase:', error.code || error.message);
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = {
  pool,
  initDatabase,
  checkDatabaseConnection,
  closeDatabase,
};
