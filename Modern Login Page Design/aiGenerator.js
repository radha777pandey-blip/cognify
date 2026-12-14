// Cognify Phase 3 - AI Question Generator & Adaptive Engine
// Supports 3-Question Gatekeeper, Dynamic Single-Question Generation, Concept-Wise Adaptation, and De-duplication

const dotenv = require('dotenv');
const path = require('path');
dotenv.config({ path: path.join(__dirname, '.env') });

/**
 * Validates a structured JSON response for 3 gatekeeper questions
 */
function validateQuestionsResponse(data, skill) {
  if (!data || typeof data !== 'object') {
    return { valid: false, reason: 'Root output is not a JSON object.' };
  }

  if (!Array.isArray(data.questions)) {
    return { valid: false, reason: 'Missing "questions" array in response.' };
  }

  if (data.questions.length !== 3) {
    return {
      valid: false,
      reason: `Expected exactly 3 questions, got ${data.questions.length}.`,
    };
  }

  for (let i = 0; i < data.questions.length; i++) {
    const qVal = validateSingleQuestion(data.questions[i], i + 1);
    if (!qVal.valid) return qVal;
  }

  return { valid: true };
}

/**
 * Validates a single question structure
 */
function validateSingleQuestion(q, qNum = 1) {
  if (!q || typeof q !== 'object') {
    return { valid: false, reason: `Question #${qNum} is not an object.` };
  }

  if (typeof q.question !== 'string' || q.question.trim().length < 8) {
    return {
      valid: false,
      reason: `Question #${qNum} has an invalid or too short question prompt.`,
    };
  }

  if (!q.options || typeof q.options !== 'object') {
    return { valid: false, reason: `Question #${qNum} is missing an options object.` };
  }

  const optKeys = Object.keys(q.options).map((k) => k.toUpperCase().trim());
  const hasA = optKeys.includes('A');
  const hasB = optKeys.includes('B');
  const hasC = optKeys.includes('C');
  const hasD = optKeys.includes('D');

  if (!hasA || !hasB || !hasC || !hasD) {
    return {
      valid: false,
      reason: `Question #${qNum} does not contain all 4 required options (A, B, C, D).`,
    };
  }

  const textA = String(q.options.A || q.options.a || '').trim();
  const textB = String(q.options.B || q.options.b || '').trim();
  const textC = String(q.options.C || q.options.c || '').trim();
  const textD = String(q.options.D || q.options.d || '').trim();

  if (!textA || !textB || !textC || !textD) {
    return {
      valid: false,
      reason: `Question #${qNum} contains one or more empty option choices.`,
    };
  }

  const uniqueOptions = new Set([textA, textB, textC, textD]);
  if (uniqueOptions.size < 4) {
    return {
      valid: false,
      reason: `Question #${qNum} contains duplicate option values.`,
    };
  }

  if (typeof q.correct_answer !== 'string') {
    return {
      valid: false,
      reason: `Question #${qNum} has an invalid or missing correct_answer.`,
    };
  }

  const normalizedCorrect = q.correct_answer.toUpperCase().trim();
  if (!['A', 'B', 'C', 'D'].includes(normalizedCorrect)) {
    return {
      valid: false,
      reason: `Question #${qNum} correct_answer "${q.correct_answer}" is not one of [A, B, C, D].`,
    };
  }

  if (typeof q.explanation !== 'string' || q.explanation.trim().length < 5) {
    return {
      valid: false,
      reason: `Question #${qNum} is missing a descriptive explanation.`,
    };
  }

  if (typeof q.concept !== 'string' || q.concept.trim().length === 0) {
    return {
      valid: false,
      reason: `Question #${qNum} is missing a concept identifier.`,
    };
  }

  const diff = String(q.difficulty || '').toLowerCase().trim();
  if (!['basic', 'intermediate', 'advanced'].includes(diff)) {
    q.difficulty = 'basic';
  }

  return { valid: true };
}

/**
 * Normalizes question object into standard application format
 */
function normalizeQuestion(q) {
  const normKey = (key) => q.options[key.toUpperCase()] || q.options[key.toLowerCase()] || '';
  const diff = String(q.difficulty || 'basic').toLowerCase().trim();
  const validDiff = ['basic', 'intermediate', 'advanced'].includes(diff) ? diff : 'basic';

  return {
    questionText: q.question.trim(),
    options: {
      a: normKey('A').trim(),
      b: normKey('B').trim(),
      c: normKey('C').trim(),
      d: normKey('D').trim(),
    },
    correctOption: q.correct_answer.toLowerCase().trim(),
    explanation: q.explanation.trim(),
    concept: (q.concept || 'General').trim(),
    difficulty: validDiff,
    adaptiveReasoning: q.adaptive_reasoning || null,
  };
}

/**
 * Checks whether a candidate question is substantially duplicated against past questions in the session
 */
function isQuestionDuplicated(candidateText, previousQuestionTexts = []) {
  if (!candidateText || !Array.isArray(previousQuestionTexts) || previousQuestionTexts.length === 0) {
    return false;
  }

  const clean = (str) =>
    String(str)
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const cleanCandidate = clean(candidateText);
  const candidateWords = new Set(cleanCandidate.split(' ').filter((w) => w.length > 2));

  for (const prev of previousQuestionTexts) {
    const cleanPrev = clean(prev);
    if (cleanCandidate === cleanPrev) return true;

    const prevWords = new Set(cleanPrev.split(' ').filter((w) => w.length > 2));
    if (candidateWords.size === 0 || prevWords.size === 0) continue;

    let overlap = 0;
    for (const word of candidateWords) {
      if (prevWords.has(word)) overlap++;
    }

    const similarity = overlap / Math.min(candidateWords.size, prevWords.size);
    if (similarity >= 0.75) return true;
  }

  return false;
}

function shuffleArray(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
/**
 * Fallback generator for gatekeeper: 3 basic questions
 */
function generateFallbackQuestions(skill, seenQuestionTexts = []) {
  const pool = dynamicSkillPools[skill] || dynamicSkillPools['Problem Solving'];
  const basicPool = pool.filter((q) => q.difficulty === 'basic');
  const seenSet = new Set((seenQuestionTexts || []).map((t) => String(t).trim().toLowerCase()));

  const unseen = basicPool.filter((q) => !seenSet.has(q.question.trim().toLowerCase()));
  const candidate = unseen.length >= 3 ? unseen : (basicPool.length >= 3 ? basicPool : pool);

  const shuffled = shuffleArray(candidate);
  return shuffled.slice(0, 3).map(normalizeQuestion);
}

/**
 * Curated Multi-Tier Question Banks (Basic, Intermediate, Advanced) across all 14 Skills
 */
const dynamicSkillPools = {
  Python: [
    // BASIC
    {
      question: 'What is the correct file extension for Python source files?',
      options: {
        A: '.py',
        B: '.pyt',
        C: '.python',
        D: '.pt',
      },
      correct_answer: 'A',
      explanation: 'Python files conventionally use the .py file extension.',
      concept: 'Syntax & Setup',
      difficulty: 'basic',
    },
    {
      question: 'Which reserved keyword is used to define a function in Python?',
      options: {
        A: 'function',
        B: 'define',
        C: 'def',
        D: 'func',
      },
      correct_answer: 'C',
      explanation: 'In Python, the def keyword begins a function definition.',
      concept: 'Functions',
      difficulty: 'basic',
    },
    {
      question: 'Which of the following data structures in Python is ordered and immutable?',
      options: {
        A: 'Tuple',
        B: 'Dictionary',
        C: 'Set',
        D: 'List',
      },
      correct_answer: 'A',
      explanation: 'Tuples are ordered and immutable collections in Python.',
      concept: 'Data Types',
      difficulty: 'basic',
    },
    {
      question: 'Which operator is used to calculate floor division in Python?',
      options: {
        A: '%',
        B: '//',
        C: '/',
        D: '**',
      },
      correct_answer: 'B',
      explanation: '// divides two numbers and rounds down to the nearest integer.',
      concept: 'Operators',
      difficulty: 'basic',
    },
    {
      question: 'How do you insert a single-line comment in Python code?',
      options: {
        A: '// comment',
        B: '/* comment */',
        C: '# comment',
        D: '<!-- comment -->',
      },
      correct_answer: 'C',
      explanation: 'The hash symbol (#) marks the remainder of the line as a comment in Python.',
      concept: 'Syntax & Setup',
      difficulty: 'basic',
    },
    {
      question: 'What will be the output of the following code?\n\nx = 10\nprint(x // 3)',
      options: {
        A: '4',
        B: '3.33',
        C: '1',
        D: '3',
      },
      correct_answer: 'D',
      explanation: 'The // operator performs floor division. 10 // 3 gives 3.',
      concept: 'Operators',
      difficulty: 'basic',
    },
    {
      question: 'Which of the following is used to insert a single-line comment in Python?',
      options: {
        A: '/* comment */',
        B: '// comment',
        C: '# comment',
        D: '<!-- comment -->',
      },
      correct_answer: 'C',
      explanation: 'The hash symbol (#) marks the remainder of the line as a comment in Python.',
      concept: 'Syntax & Setup',
      difficulty: 'basic',
    },
    {
      question: 'What will be the output of the following code?\n\nx = [1, 2, 3]\nx.append(4)\nprint(len(x))',
      options: {
        A: '3',
        B: '5',
        C: 'Error',
        D: '4',
      },
      correct_answer: 'D',
      explanation: 'append() adds an element to the end of the list. The list contains four elements.',
      concept: 'Lists',
      difficulty: 'basic',
    },
    {
      question: 'What will be the output of the following code?\n\nfor i in range(1, 5):\n    print(i, end=" ")',
      options: {
        A: '1 2 3 4 5',
        B: '1 2 3 4',
        C: '2 3 4 5',
        D: '0 1 2 3 4',
      },
      correct_answer: 'B',
      explanation: 'range(1, 5) generates numbers from 1 to 4. The ending value 5 is excluded.',
      concept: 'Loops & Iteration',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What will be the output of the following code?\n\nx = "Python"\nprint(x[::-1])',
      options: {
        A: 'nohtyP',
        B: 'P',
        C: 'Error',
        D: 'Python',
      },
      correct_answer: 'A',
      explanation: 'The slicing operation [::-1] reverses a string by traversing it from the end.',
      concept: 'String Manipulation',
      difficulty: 'intermediate',
    },
    // BASIC
    {
      question: 'What will be the output of the following code?\n\nx = 5\nif x > 3 and x < 10:\n    print("Yes")\nelse:\n    print("No")',
      options: {
        A: 'Yes',
        B: 'True',
        C: 'No',
        D: 'Error',
      },
      correct_answer: 'A',
      explanation: 'Both conditions are true because 5 is greater than 3 and less than 10. Therefore, the if block executes.',
      concept: 'Conditional Logic',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What will be the output of the following code?\n\ncount = 0\nfor i in range(1, 6):\n    if i % 2 == 0:\n        count += 1\nprint(count)',
      options: {
        A: '1',
        B: '5',
        C: '3',
        D: '2',
      },
      correct_answer: 'D',
      explanation: 'The even numbers between 1 and 5 are 2 and 4. Therefore, count becomes 2.',
      concept: 'Loops & Logical Counting',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output of the following code?\n\na = [10, 20, 30, 40]\nprint(a[1:3])',
      options: {
        A: '[10, 20, 30]',
        B: '[20, 30]',
        C: '[20, 30, 40]',
        D: '[10, 20]',
      },
      correct_answer: 'B',
      explanation: 'List slicing includes the starting index but excludes the ending index. Therefore, indices 1 and 2 are selected.',
      concept: 'List Slicing',
      difficulty: 'intermediate',
    },
    // BASIC
    {
      question: 'Which data structure stores unique elements and automatically removes duplicates?',
      options: {
        A: 'Tuple',
        B: 'Set',
        C: 'Dictionary',
        D: 'List',
      },
      correct_answer: 'B',
      explanation: 'A set stores unique elements and does not allow duplicate values.',
      concept: 'Data Structures',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What will be the output of the following code?\n\ndef calculate(n):\n    if n == 0:\n        return 1\n    return n * calculate(n - 1)\n\nprint(calculate(4))',
      options: {
        A: '10',
        B: '120',
        C: '16',
        D: '24',
      },
      correct_answer: 'D',
      explanation: 'This recursive function calculates factorial. calculate(4) = 4 × 3 × 2 × 1 = 24.',
      concept: 'Recursion & Problem Solving',
      difficulty: 'intermediate',
    },
    {
      question: 'What does the *args parameter allow in a Python function definition?',
      options: {
        A: 'Multiplying the arguments by a scalar',
        B: 'Enforcing keyword-only arguments',
        C: 'Accepting an arbitrary number of positional arguments as a tuple',
        D: 'Restricting arguments to integer types only',
      },
      correct_answer: 'C',
      explanation: '*args gathers remaining positional arguments into an immutable tuple.',
      concept: 'Functions',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the primary difference between shallow copy and deep copy in Python?',
      options: {
        A: 'Shallow copy duplicates the outer collection but references nested objects; deep copy recursively clones all nested objects',
        B: 'Deep copy converts lists into immutable tuples',
        C: 'Shallow copy only works on dictionary data structures',
        D: 'Shallow copy duplicates nested objects; deep copy copies top-level references only',
      },
      correct_answer: 'A',
      explanation: 'copy.copy() creates a shallow container reference, whereas copy.deepcopy() recursively clones inner structures.',
      concept: 'Data Types',
      difficulty: 'intermediate',
    },
    {
      question: 'What does a generator function return when called in Python?',
      options: {
        A: 'A dictionary of states',
        B: 'A fully evaluated list',
        C: 'None',
        D: 'A generator iterator object',
      },
      correct_answer: 'D',
      explanation: 'A function containing yield returns a generator iterator that produces values on demand via next().',
      concept: 'Iteration & Generators',
      difficulty: 'intermediate',
    },
    {
      question: 'How does the "finally" block execute in a Python try-except-finally statement?',
      options: {
        A: 'Only if explicitly invoked by return',
        B: 'Always, regardless of whether an exception occurred or was handled',
        C: 'Only if an exception was caught in the except block',
        D: 'Only when no exceptions were raised',
      },
      correct_answer: 'B',
      explanation: 'The finally block executes unconditionally before the try-except statement completes.',
      concept: 'Error Handling',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output of the following code?\n\nx = [1, 2, 3]\ny = x\nx.append(4)\nprint(y)',
      options: {
        A: '[4]',
        B: 'Error',
        C: '[1, 2, 3, 4]',
        D: '[1, 2, 3]',
      },
      correct_answer: 'C',
      explanation: 'Both x and y refer to the same list object. Modifying x also changes the list accessed through y.',
      concept: 'List References',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output of the following code?\n\nresult = 0\nfor i in range(1, 5):\n    result += i * i\nprint(result)',
      options: {
        A: '40',
        B: '20',
        C: '35',
        D: '30',
      },
      correct_answer: 'D',
      explanation: 'The loop calculates 1² + 2² + 3² + 4² = 1 + 4 + 9 + 16 = 30.',
      concept: 'Loops & Mathematical Logic',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output of the following code?\n\ntext = "programming"\nprint(text.count("m"))',
      options: {
        A: '3',
        B: '2',
        C: '4',
        D: '1',
      },
      correct_answer: 'B',
      explanation: 'The character m appears twice in the string programming.',
      concept: 'String Methods',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output of the following code?\n\nnumbers = [5, 2, 8, 1, 9]\nprint(numbers[-2])',
      options: {
        A: '8',
        B: '1',
        C: '9',
        D: '2',
      },
      correct_answer: 'A',
      explanation: 'Negative indexing starts from the end. Index -1 is 9 and index -2 is 8.',
      concept: 'List Indexing',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output of the following code?\n\ndef add(a, b=5):\n    return a + b\n\nprint(add(10))',
      options: {
        A: '10',
        B: 'Error',
        C: '15',
        D: '5',
      },
      correct_answer: 'C',
      explanation: 'Since b is not provided, its default value 5 is used. Therefore, 10 + 5 = 15.',
      concept: 'Functions & Default Arguments',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output of the following code?\n\nnumbers = [1, 2, 3, 4, 5, 6]\nresult = [x for x in numbers if x % 2 == 0]\nprint(result)',
      options: {
        A: '[2, 3, 4, 5]',
        B: '[2, 4, 6]',
        C: '[1, 3, 5]',
        D: '[1, 2, 3]',
      },
      correct_answer: 'B',
      explanation: 'The list comprehension selects only numbers divisible by 2.',
      concept: 'List Comprehension',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output of the following code?\n\nx = {1, 2, 3}\ny = {3, 4, 5}\nprint(x.intersection(y))',
      options: {
        A: '{4, 5}',
        B: '{1, 2, 3, 4, 5}',
        C: '{3}',
        D: '{1, 2}',
      },
      correct_answer: 'C',
      explanation: 'intersection() returns elements common to both sets. The only common element is 3.',
      concept: 'Set Operations',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output of the following code?\n\ntext = "Python"\nresult = ""\nfor ch in text:\n    result = ch + result\nprint(result)',
      options: {
        A: 'nohtyP',
        B: 'Error',
        C: 'Ptohny',
        D: 'Python',
      },
      correct_answer: 'A',
      explanation: 'Each character is added to the beginning of result, reversing the original string.',
      concept: 'String Logic',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output of the following code?\n\nx = 10\ny = 3\nprint(x % y + x // y)',
      options: {
        A: '6',
        B: '4',
        C: '5',
        D: '3',
      },
      correct_answer: 'C',
      explanation: '10 % 3 = 1 and 10 // 3 = 3. Therefore, 1 + 3 = 4.',
      concept: 'Arithmetic Operators',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output of the following code?\n\nnumbers = [10, 20, 30, 40]\nnumbers.pop(1)\nprint(numbers)',
      options: {
        A: '[20, 30, 40]',
        B: '[10, 30, 40]',
        C: '[10, 20, 30]',
        D: '[10, 20, 40]',
      },
      correct_answer: 'B',
      explanation: 'pop(1) removes the element at index 1, which is 20.',
      concept: 'List Manipulation',
      difficulty: 'intermediate',
    },
    // ADVANCED
    {
      question: 'What will be the output of the following code?\n\ndef func(x, lst=[]):\n    lst.append(x)\n    return lst\n\nprint(func(1))\nprint(func(2))',
      options: {
        A: '[1] then [2]',
        B: 'Error',
        C: '[1, 2] then [1, 2]',
        D: '[1] then [1, 2]',
      },
      correct_answer: 'D',
      explanation: 'Default mutable arguments are created only once when the function is defined. Both calls share the same list.',
      concept: 'Mutable Default Arguments',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output of the following code?\n\nx = [1, 2, 3, 4, 5]\nprint(x[::2])',
      options: {
        A: '[5, 3, 1]',
        B: '[1, 3, 5]',
        C: '[1, 2, 3]',
        D: '[2, 4]',
      },
      correct_answer: 'B',
      explanation: 'The slicing step is 2, so elements at indices 0, 2, and 4 are selected.',
      concept: 'Advanced Slicing',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output of the following code?\n\na = [1, 2, 3]\nb = a.copy()\na[0] = 100\nprint(b)',
      options: {
        A: 'Error',
        B: '[100, 2, 3]',
        C: '[1, 2, 3]',
        D: '[100]',
      },
      correct_answer: 'C',
      explanation: 'copy() creates a shallow copy of the list. Changing a top-level element in a does not change b.',
      concept: 'Shallow Copy',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output of the following code?\n\nx = [1, 2, 3, 4]\nresult = list(map(lambda n: n * 2, filter(lambda n: n % 2 == 0, x)))\nprint(result)',
      options: {
        A: '[4, 8]',
        B: '[2, 4, 6, 8]',
        C: '[1, 3]',
        D: '[2, 6]',
      },
      correct_answer: 'A',
      explanation: 'filter() selects even numbers 2 and 4. map() doubles them, producing [4, 8].',
      concept: 'Lambda, Map & Filter',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output of the following code?\n\nx = [1, 2, 3]\nprint([i for i in x if i > 1 for j in range(2)])',
      options: {
        A: '[1, 1, 2, 2, 3, 3]',
        B: '[2, 3, 2, 3]',
        C: '[2, 2, 3, 3]',
        D: '[2, 3]',
      },
      correct_answer: 'C',
      explanation: 'The outer condition selects 2 and 3. For each selected number, the inner loop runs twice.',
      concept: 'Nested List Comprehension',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output of the following code?\n\nx = (1, 2, [3, 4])\nx[2].append(5)\nprint(x)',
      options: {
        A: '(1, 2, [3, 4])',
        B: '(1, 2, [3, 4, 5])',
        C: 'Error because tuples are immutable',
        D: '(1, 2, 5)',
      },
      correct_answer: 'B',
      explanation: 'A tuple cannot have its elements reassigned, but a mutable object stored inside it can still be modified.',
      concept: 'Tuple Immutability & Mutability',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output of the following code?\n\ndef outer():\n    x = 10\n    def inner():\n        nonlocal x\n        x += 5\n    inner()\n    return x\n\nprint(outer())',
      options: {
        A: '15',
        B: '5',
        C: 'Error',
        D: '10',
      },
      correct_answer: 'A',
      explanation: 'nonlocal allows inner() to modify the variable x from the enclosing function scope. Its value becomes 15.',
      concept: 'Scope & Closures',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output of the following code?\n\nnumbers = [1, 2, 3, 4, 5]\nresult = [numbers.pop(0) for i in range(3)]\nprint(result, numbers)',
      options: {
        A: '[1, 2, 3] [1, 2, 3, 4, 5]',
        B: '[1, 2, 3] [4, 5]',
        C: 'Error',
        D: '[3, 2, 1] [4, 5]',
      },
      correct_answer: 'B',
      explanation: 'pop(0) removes and returns the first element on each iteration. After three iterations, [1, 2, 3] is returned and [4, 5] remains.',
      concept: 'List Mutation & Comprehension',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output of the following code?\n\nx = {\'a\': 1, \'b\': 2}\ny = {\'b\': 3, \'c\': 4}\nx.update(y)\nprint(x)',
      options: {
        A: '{\'a\': 1, \'b\': 2, \'c\': 4}',
        B: 'Error',
        C: '{\'b\': 3, \'c\': 4}',
        D: '{\'a\': 1, \'b\': 3, \'c\': 4}',
      },
      correct_answer: 'D',
      explanation: 'update() merges the dictionaries. The value of the duplicate key b is overwritten by the value from y.',
      concept: 'Dictionary Operations',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output of the following code?\n\nx = [1, 2, 3, 4, 5]\nresult = []\nfor i in range(len(x)):\n    if x[i] % 2 != 0:\n        result.append(x[i] ** 2)\nprint(sum(result))',
      options: {
        A: '20',
        B: '55',
        C: '30',
        D: '35',
      },
      correct_answer: 'D',
      explanation: 'The odd numbers are 1, 3, and 5. Their squares are 1, 9, and 25. Their sum is 35.',
      concept: 'Arrays & Logical Problem Solving',
      difficulty: 'advanced',
    },
    {
      question: 'What is the purpose of functools.wraps in a custom Python decorator?',
      options: {
        A: 'To compile Python code to C bytecode',
        B: 'To encrypt the decorated function body',
        C: 'To preserve the original function metadata (__name__, __doc__, and signature)',
        D: 'To execute the function on multiple threads concurrently',
      },
      correct_answer: 'C',
      explanation: '@functools.wraps copies function attributes (__name__, __doc__) from the original function to the wrapper.',
      concept: 'Functions',
      difficulty: 'advanced',
    },
    {
      question: 'What does defining __slots__ in a Python class accomplish?',
      options: {
        A: 'Automatically serializes class instances to JSON',
        B: 'Forces all class methods to run asynchronously',
        C: 'Allows dynamic addition of arbitrary instance attributes at runtime',
        D: 'Prevents creation of the default __dict__ per instance, optimizing memory footprint',
      },
      correct_answer: 'D',
      explanation: '__slots__ reserves space for a declared set of attributes, eliminating __dict__ overhead and saving RAM.',
      concept: 'Memory & OOP',
      difficulty: 'advanced',
    },
    {
      question: 'What is the role of the Global Interpreter Lock (GIL) in CPython?',
      options: {
        A: 'A mutex that prevents multiple native threads from executing CPython bytecodes concurrently',
        B: 'Secures network sockets from external access',
        C: 'Locks variables from being modified across functions',
        D: 'Prevents recursion depth from exceeding 1000',
      },
      correct_answer: 'A',
      explanation: 'The CPython GIL ensures thread-safety by allowing only one native thread to execute Python bytecode at a time.',
      concept: 'Concurrency & GIL',
      difficulty: 'advanced',
    },
    {
      question: 'Which special dunder methods must an object implement to act as a Python context manager (with statement)?',
      options: {
        A: '__open__ and __close__',
        B: '__init__ and __del__',
        C: '__enter__ and __exit__',
        D: '__start__ and __stop__',
      },
      correct_answer: 'C',
      explanation: 'Context managers implement __enter__() for setup and __exit__() for cleanup/teardown.',
      concept: 'Context Managers',
      difficulty: 'advanced',
    },
  ],

  JavaScript: [
    // BASIC
    {
      question: 'Which keyword declares a block-scoped variable in modern JavaScript?',
      options: {
        A: 'define',
        B: 'let',
        C: 'var',
        D: 'set',
      },
      correct_answer: 'B',
      explanation: 'let and const declare block-scoped variables in modern JavaScript (ES6+).',
      concept: 'Variables & Scope',
      difficulty: 'basic',
    },
    {
      question: 'What does the strict equality operator (===) check in JavaScript?',
      options: {
        A: 'Value only',
        B: 'Memory address only',
        C: 'Both value and type without coercion',
        D: 'Type only',
      },
      correct_answer: 'C',
      explanation: '=== checks for equality of both value and type without implicit coercion.',
      concept: 'Operators',
      difficulty: 'basic',
    },
    {
      question: 'Which array method adds one or more elements to the end of an array in JavaScript?',
      options: {
        A: 'push()',
        B: 'insert()',
        C: 'pop()',
        D: 'append()',
      },
      correct_answer: 'A',
      explanation: 'push() appends elements to the end of an array and returns its new length.',
      concept: 'Arrays',
      difficulty: 'basic',
    },
    {
      question: 'What is the primitive type returned by typeof null in JavaScript?',
      options: {
        A: '"undefined"',
        B: '"object"',
        C: '"boolean"',
        D: '"null"',
      },
      correct_answer: 'B',
      explanation: 'Due to a legacy implementation in JavaScript, typeof null returns "object".',
      concept: 'Data Types',
      difficulty: 'basic',
    },
    {
      question: 'Which keyword is used to declare a block-scoped variable that cannot be reassigned?',
      options: {
        A: 'let',
        B: 'static',
        C: 'var',
        D: 'const',
      },
      correct_answer: 'D',
      explanation: 'const declares a block-scoped variable that cannot be reassigned after initialization.',
      concept: 'Variables & Data Types',
      difficulty: 'basic',
    },
    {
      question: 'What will be the output?\n\nconsole.log(typeof "Hello");',
      options: {
        A: 'string',
        B: 'object',
        C: 'text',
        D: 'undefined',
      },
      correct_answer: 'A',
      explanation: 'The typeof operator returns string for a string value.',
      concept: 'Data Types',
      difficulty: 'basic',
    },
    {
      question: 'Which symbol is used for strict equality in JavaScript?',
      options: {
        A: '==',
        B: '=',
        C: '===',
        D: '!=',
      },
      correct_answer: 'C',
      explanation: '=== compares both value and data type without performing type conversion.',
      concept: 'Operators',
      difficulty: 'basic',
    },
    {
      question: 'What will be the output?\n\nlet x = 10;\nx += 5;\nconsole.log(x);',
      options: {
        A: '10',
        B: '15',
        C: '105',
        D: '5',
      },
      correct_answer: 'B',
      explanation: 'The += operator adds 5 to the existing value of x.',
      concept: 'Assignment Operators',
      difficulty: 'basic',
    },
    {
      question: 'Which method adds an element to the end of an array?',
      options: {
        A: 'shift()',
        B: 'unshift()',
        C: 'pop()',
        D: 'push()',
      },
      correct_answer: 'D',
      explanation: 'push() inserts one or more elements at the end of an array.',
      concept: 'Arrays',
      difficulty: 'basic',
    },
    {
      question: 'What will be the output?\n\nconsole.log(10 % 3);',
      options: {
        A: '3',
        B: '0',
        C: '1',
        D: '3.33',
      },
      correct_answer: 'C',
      explanation: 'The modulus operator (%) returns the remainder. 10 divided by 3 leaves remainder 1.',
      concept: 'Arithmetic Operators',
      difficulty: 'basic',
    },
    {
      question: 'Which statement is used to execute code when an if condition is false?',
      options: {
        A: 'break',
        B: 'for',
        C: 'while',
        D: 'else',
      },
      correct_answer: 'D',
      explanation: 'The else block executes when the associated if condition is false.',
      concept: 'Conditional Statements',
      difficulty: 'basic',
    },
    {
      question: 'What will be the output?\n\nlet arr = [10, 20, 30];\nconsole.log(arr.length);',
      options: {
        A: '2',
        B: '30',
        C: '3',
        D: '4',
      },
      correct_answer: 'C',
      explanation: 'The length property returns the total number of elements in an array.',
      concept: 'Arrays',
      difficulty: 'basic',
    },
    {
      question: 'Which loop executes its body at least once, even if the condition is initially false?',
      options: {
        A: 'do...while',
        B: 'for',
        C: 'for...in',
        D: 'while',
      },
      correct_answer: 'A',
      explanation: 'A do...while loop checks its condition after executing the loop body.',
      concept: 'Loops',
      difficulty: 'basic',
    },
    {
      question: 'What will be the output?\n\nlet x = "5";\nconsole.log(typeof Number(x));',
      options: {
        A: 'string',
        B: 'number',
        C: 'object',
        D: 'boolean',
      },
      correct_answer: 'B',
      explanation: 'Number() converts the numeric string "5" into the number 5.',
      concept: 'Type Conversion',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What will be the output?\n\nconsole.log(2 + "3" + 4);',
      options: {
        A: 'Error',
        B: '9',
        C: '234',
        D: '54',
      },
      correct_answer: 'C',
      explanation: 'JavaScript performs string concatenation from left to right. 2 + "3" becomes "23", then + 4 becomes "234".',
      concept: 'Type Coercion',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output?\n\nlet x = 10;\nfunction test() {\n  let x = 20;\n  console.log(x);\n}\ntest();\nconsole.log(x);',
      options: {
        A: '10 20',
        B: '20 10',
        C: '10 10',
        D: '20 20',
      },
      correct_answer: 'B',
      explanation: 'The local x inside test() is 20. The outer x remains 10 because let is block-scoped.',
      concept: 'Variable Scope',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output?\n\nlet arr = [1, 2, 3];\nlet result = arr.map(x => x * 2);\nconsole.log(result);',
      options: {
        A: '[1, 4, 9]',
        B: '[1, 2, 3]',
        C: 'Error',
        D: '[2, 4, 6]',
      },
      correct_answer: 'D',
      explanation: 'map() creates a new array by applying the callback function to every element.',
      concept: 'Array Methods',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output?\n\nconsole.log(0 == false);\nconsole.log(0 === false);',
      options: {
        A: 'true false',
        B: 'false false',
        C: 'true true',
        D: 'false true',
      },
      correct_answer: 'A',
      explanation: '== performs type coercion, so 0 == false is true. === checks type and value, so 0 === false is false.',
      concept: 'Equality Operators',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output?\n\nlet x = [1, 2, 3, 4];\nlet result = x.filter(n => n > 2);\nconsole.log(result);',
      options: {
        A: '[4]',
        B: '[1, 2]',
        C: '[2, 3, 4]',
        D: '[3, 4]',
      },
      correct_answer: 'D',
      explanation: 'filter() returns a new array containing only elements that satisfy the given condition.',
      concept: 'Array Filtering',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output?\n\nconsole.log(typeof null);',
      options: {
        A: 'undefined',
        B: 'object',
        C: 'null',
        D: 'number',
      },
      correct_answer: 'B',
      explanation: 'typeof null returns object due to a historical JavaScript language quirk.',
      concept: 'JavaScript Data Types',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output?\n\nlet x = 5;\nconsole.log(x++);\nconsole.log(x);',
      options: {
        A: '6 6',
        B: '5 5',
        C: '5 6',
        D: '6 5',
      },
      correct_answer: 'C',
      explanation: 'Post-increment returns the original value first, then increases x by 1.',
      concept: 'Increment Operators',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output?\n\nlet obj = { a: 10, b: 20 };\nlet { a, b } = obj;\nconsole.log(a + b);',
      options: {
        A: 'Error',
        B: '10',
        C: '20',
        D: '30',
      },
      correct_answer: 'D',
      explanation: 'Object destructuring extracts a and b into variables. Their sum is 30.',
      concept: 'Object Destructuring',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output?\n\nconsole.log(Boolean("false"));',
      options: {
        A: 'true',
        B: 'undefined',
        C: 'Error',
        D: 'false',
      },
      correct_answer: 'A',
      explanation: 'A non-empty string is truthy in JavaScript, even when its content is "false".',
      concept: 'Truthy & Falsy Values',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output?\n\nlet arr = [1, 2, 3];\narr.splice(1, 1);\nconsole.log(arr);',
      options: {
        A: '[1, 2]',
        B: '[2, 3]',
        C: '[1, 3]',
        D: '[1, 2, 3]',
      },
      correct_answer: 'C',
      explanation: 'splice(1, 1) removes one element starting at index 1, which is 2. It modifies the original array.',
      concept: 'Array Manipulation',
      difficulty: 'intermediate',
    },
    {
      question: 'What is a "closure" in JavaScript?',
      options: {
        A: 'A method that removes all event listeners from the DOM',
        B: 'The combination of a function bundled with references to its surrounding lexical environment',
        C: 'A function that closes the browser window',
        D: 'An object whose properties cannot be modified',
      },
      correct_answer: 'B',
      explanation: 'A closure allows an inner function to retain access to its outer enclosing scope even after the outer function has executed.',
      concept: 'Closures & Scope',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the difference between Function Declaration and Function Expression in JavaScript regarding hoisting?',
      options: {
        A: 'Function declarations are fully hoisted with their implementation; function expressions are not hoisted until evaluated',
        B: 'Function expressions are hoisted with body; function declarations are not',
        C: 'Neither is hoisted',
        D: 'Both behave identically in all environments',
      },
      correct_answer: 'A',
      explanation: 'Function declarations are hoisted to the top of their scope, allowing calls before declaration.',
      concept: 'Functions',
      difficulty: 'intermediate',
    },
    {
      question: 'What does Promise.all() do when one of the passed promises rejects?',
      options: {
        A: 'It ignores the rejection and resolves the remaining promises',
        B: 'It retries the rejected promise 3 times',
        C: 'It immediately rejects with the reason of the first rejected promise',
        D: 'It pauses until all promises settle',
      },
      correct_answer: 'C',
      explanation: 'Promise.all() rejects immediately (fail-fast) upon the first rejection encountered.',
      concept: 'Asynchronous JS',
      difficulty: 'intermediate',
    },
    // ADVANCED
    {
      question: 'What will be the output?\n\nconsole.log(a);\nvar a = 10;',
      options: {
        A: 'null',
        B: 'undefined',
        C: '10',
        D: 'ReferenceError',
      },
      correct_answer: 'B',
      explanation: 'var declarations are hoisted and initialized with undefined before their assignment executes.',
      concept: 'Hoisting',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output?\n\nconsole.log(a);\nlet a = 10;',
      options: {
        A: 'ReferenceError',
        B: 'null',
        C: '10',
        D: 'undefined',
      },
      correct_answer: 'A',
      explanation: 'let declarations are hoisted but remain in the temporal dead zone until initialization.',
      concept: 'Temporal Dead Zone',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output?\n\nfor (var i = 0; i < 3; i++) {\n  setTimeout(() => console.log(i), 0);\n}',
      options: {
        A: '0 1 2',
        B: '1 2 3',
        C: 'undefined undefined undefined',
        D: '3 3 3',
      },
      correct_answer: 'D',
      explanation: 'var is function-scoped. The loop completes before the callbacks execute, so all callbacks access the final value 3.',
      concept: 'Closures & Event Loop',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output?\n\nconsole.log([] + []);\nconsole.log([] + {});',
      options: {
        A: '[] {}',
        B: '"" "[object Object]"',
        C: '0 NaN',
        D: 'Error Error',
      },
      correct_answer: 'B',
      explanation: 'Arrays and objects are converted to primitive values during string concatenation. An empty array becomes an empty string, while an ordinary object becomes "[object Object]".',
      concept: 'Type Coercion & Objects',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output?\n\nconst obj = { a: 1 };\nobj.a = 2;\nconsole.log(obj.a);',
      options: {
        A: 'TypeError',
        B: '1',
        C: '2',
        D: 'undefined',
      },
      correct_answer: 'C',
      explanation: 'const prevents reassignment of the object variable, but its existing properties can still be modified.',
      concept: 'Const & Object Mutability',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output?\n\nconsole.log(1);\nsetTimeout(() => console.log(2), 0);\nPromise.resolve().then(() => console.log(3));\nconsole.log(4);',
      options: {
        A: '1 3 4 2',
        B: '1 2 3 4',
        C: '1 4 2 3',
        D: '1 4 3 2',
      },
      correct_answer: 'D',
      explanation: 'Synchronous code runs first (1, 4), then Promise microtasks (3), and finally the timer callback (2).',
      concept: 'Event Loop & Asynchronous JavaScript',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output?\n\nfunction test() {\n  return\n  {\n    value: 10\n  };\n}\nconsole.log(test());',
      options: {
        A: 'undefined',
        B: '10',
        C: '{ value: 10 }',
        D: 'SyntaxError',
      },
      correct_answer: 'A',
      explanation: 'Automatic semicolon insertion places a semicolon after return because the object literal starts on the next line. The function returns undefined.',
      concept: 'Automatic Semicolon Insertion',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output?\n\nconst a = [1, 2];\nconst b = a;\nb.push(3);\nconsole.log(a);',
      options: {
        A: '[1, 2]',
        B: '[1, 2, 3]',
        C: 'Error',
        D: '[3]',
      },
      correct_answer: 'B',
      explanation: 'Both variables refer to the same array in memory. Modifying the array through b also affects a.',
      concept: 'References & Memory',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output?\n\nconsole.log(NaN === NaN);\nconsole.log(Object.is(NaN, NaN));',
      options: {
        A: 'false false',
        B: 'true false',
        C: 'false true',
        D: 'true true',
      },
      correct_answer: 'C',
      explanation: 'NaN is not equal to itself using ===. Object.is() correctly identifies two NaN values as the same.',
      concept: 'Strict Equality & Object.is',
      difficulty: 'advanced',
    },
    {
      question: 'What will be the output?\n\nasync function test() {\n  return 10;\n}\ntest().then(result => console.log(result));',
      options: {
        A: '10',
        B: 'Error',
        C: 'undefined',
        D: 'Promise { 10 }',
      },
      correct_answer: 'A',
      explanation: 'An async function always returns a Promise. The then() callback receives the resolved value, which is 10.',
      concept: 'Async/Await & Promises',
      difficulty: 'advanced',
    },
    {
      question: 'In the JavaScript Event Loop, how is the microtask queue processed relative to the macrotask (task) queue?',
      options: {
        A: 'Microtasks and macrotasks alternate execution in equal turns',
        B: 'Macrotasks are prioritized before any microtasks run',
        C: 'All microtasks in the microtask queue are drained completely before the next macrotask is executed',
        D: 'Microtasks only run during web worker threads',
      },
      correct_answer: 'C',
      explanation: 'The event loop empties the entire microtask queue (Promises, queueMicrotask) after each callback and before the next task.',
      concept: 'Event Loop',
      difficulty: 'advanced',
    },
    {
      question: 'What is the primary difference between a Map and a WeakMap in JavaScript?',
      options: {
        A: 'WeakMap can only store up to 100 entries',
        B: 'WeakMap supports forEach iteration, while Map does not',
        C: 'Map keys must be integers only',
        D: 'WeakMap keys must be objects and are held weakly, allowing garbage collection when unreferenced elsewhere',
      },
      correct_answer: 'D',
      explanation: 'WeakMap keys must be objects and do not prevent garbage collection of their keys, preventing memory leaks.',
      concept: 'Memory & Garbage Collection',
      difficulty: 'advanced',
    },
  ],

  SQL: [
    // BASIC
    {
      question: 'Which SQL command is used to retrieve data from a database?',
      options: {
        A: 'DELETE',
        B: 'SELECT',
        C: 'INSERT',
        D: 'UPDATE',
      },
      correct_answer: 'B',
      explanation: 'SELECT is used to retrieve records from one or more database tables.',
      concept: 'SQL Commands',
      difficulty: 'basic',
    },
    {
      question: 'Which SQL command is used to insert a new record into a table?',
      options: {
        A: 'ADD',
        B: 'CREATE',
        C: 'INSERT INTO',
        D: 'UPDATE',
      },
      correct_answer: 'C',
      explanation: 'INSERT INTO adds new records to an existing table.',
      concept: 'DML Commands',
      difficulty: 'basic',
    },
    {
      question: 'Which clause is used to filter records based on a condition?',
      options: {
        A: 'GROUP BY',
        B: 'SELECT',
        C: 'ORDER BY',
        D: 'WHERE',
      },
      correct_answer: 'D',
      explanation: 'WHERE filters records according to the specified condition.',
      concept: 'Filtering Data',
      difficulty: 'basic',
    },
    {
      question: 'Which SQL command removes an entire table structure along with its data?',
      options: {
        A: 'DELETE',
        B: 'DROP',
        C: 'TRUNCATE',
        D: 'REMOVE',
      },
      correct_answer: 'B',
      explanation: 'DROP TABLE removes the table definition and its data from the database.',
      concept: 'DDL Commands',
      difficulty: 'basic',
    },
    {
      question: 'Which constraint uniquely identifies each record in a table?',
      options: {
        A: 'DEFAULT',
        B: 'NOT NULL',
        C: 'PRIMARY KEY',
        D: 'FOREIGN KEY',
      },
      correct_answer: 'C',
      explanation: 'A PRIMARY KEY uniquely identifies every row and does not allow NULL values.',
      concept: 'Constraints',
      difficulty: 'basic',
    },
    {
      question: 'Which SQL function counts the total number of rows?',
      options: {
        A: 'TOTAL()',
        B: 'SUM()',
        C: 'NUMBER()',
        D: 'COUNT()',
      },
      correct_answer: 'D',
      explanation: 'COUNT(*) returns the total number of rows in a table or result set.',
      concept: 'Aggregate Functions',
      difficulty: 'basic',
    },
    {
      question: 'Which clause is used to sort query results in ascending or descending order?',
      options: {
        A: 'SORT BY',
        B: 'ORDER BY',
        C: 'WHERE',
        D: 'GROUP BY',
      },
      correct_answer: 'B',
      explanation: 'ORDER BY sorts records. ASC specifies ascending order and DESC specifies descending order.',
      concept: 'Sorting',
      difficulty: 'basic',
    },
    {
      question: 'Which operator is used to search for a specific pattern in a column?',
      options: {
        A: 'LIKE',
        B: 'IN',
        C: 'BETWEEN',
        D: 'EXISTS',
      },
      correct_answer: 'A',
      explanation: 'LIKE is used for pattern matching. For example, LIKE "A%" finds values starting with A.',
      concept: 'Pattern Matching',
      difficulty: 'basic',
    },
    {
      question: 'Which SQL command modifies existing records in a table?',
      options: {
        A: 'ALTER',
        B: 'INSERT',
        C: 'UPDATE',
        D: 'CREATE',
      },
      correct_answer: 'C',
      explanation: 'UPDATE modifies existing records. The WHERE clause can specify which rows to update.',
      concept: 'DML Commands',
      difficulty: 'basic',
    },
    {
      question: 'Which keyword removes duplicate rows from the query result?',
      options: {
        A: 'DISTINCT',
        B: 'UNIQUE',
        C: 'DIFFERENT',
        D: 'REMOVE',
      },
      correct_answer: 'A',
      explanation: 'DISTINCT returns only unique combinations of selected column values.',
      concept: 'Duplicate Records',
      difficulty: 'basic',
    },
    {
      question: 'Which SQL statement is used to retrieve data from a database table?',
      options: {
        A: 'EXTRACT',
        B: 'GET',
        C: 'FETCH',
        D: 'SELECT',
      },
      correct_answer: 'D',
      explanation: 'The SELECT statement is used to query and retrieve data records.',
      concept: 'Query Basics',
      difficulty: 'basic',
    },
    {
      question: 'Which SQL clause is used to filter records based on a condition?',
      options: {
        A: 'GROUP BY',
        B: 'ORDER BY',
        C: 'WHERE',
        D: 'HAVING',
      },
      correct_answer: 'C',
      explanation: 'The WHERE clause filters rows before grouping or ordering.',
      concept: 'Filtering',
      difficulty: 'basic',
    },
    {
      question: 'Which SQL clause sorts query results in ascending or descending order?',
      options: {
        A: 'ORDER BY',
        B: 'ARRANGE BY',
        C: 'SORT BY',
        D: 'GROUP BY',
      },
      correct_answer: 'A',
      explanation: 'ORDER BY sorts the returned records by one or more columns.',
      concept: 'Sorting',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What will the following query return?\n\nSELECT COUNT(*) FROM Employee WHERE salary > 30000;',
      options: {
        A: 'Sum of salaries above 30000',
        B: 'Number of employees earning above 30000',
        C: 'Highest salary above 30000',
        D: 'All employee records',
      },
      correct_answer: 'B',
      explanation: 'COUNT(*) counts all rows satisfying the WHERE condition.',
      concept: 'Aggregate Functions & Filtering',
      difficulty: 'intermediate',
    },
    {
      question: 'Which JOIN returns only records that have matching values in both tables?',
      options: {
        A: 'RIGHT JOIN',
        B: 'LEFT JOIN',
        C: 'INNER JOIN',
        D: 'FULL OUTER JOIN',
      },
      correct_answer: 'C',
      explanation: 'INNER JOIN returns rows where the join condition matches in both tables.',
      concept: 'SQL Joins',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the difference between WHERE and HAVING?',
      options: {
        A: 'WHERE sorts rows, HAVING filters rows',
        B: 'Both work only with GROUP BY',
        C: 'There is no difference',
        D: 'WHERE filters rows before grouping, HAVING filters groups after grouping',
      },
      correct_answer: 'D',
      explanation: 'WHERE filters individual rows before grouping. HAVING filters grouped results, commonly using aggregate functions.',
      concept: 'WHERE vs HAVING',
      difficulty: 'intermediate',
    },
    {
      question: 'What will be the output of the following query?\n\nSELECT MAX(salary) FROM Employee;',
      options: {
        A: 'Highest salary',
        B: 'Average salary',
        C: 'Total salary',
        D: 'Minimum salary',
      },
      correct_answer: 'A',
      explanation: 'MAX() returns the maximum value from the specified column.',
      concept: 'Aggregate Functions',
      difficulty: 'intermediate',
    },
    {
      question: 'Which constraint establishes a relationship between two tables?',
      options: {
        A: 'CHECK',
        B: 'PRIMARY KEY',
        C: 'DEFAULT',
        D: 'FOREIGN KEY',
      },
      correct_answer: 'D',
      explanation: 'A FOREIGN KEY references a candidate key, commonly a primary key, in another table and enforces referential integrity.',
      concept: 'Foreign Key Constraints',
      difficulty: 'intermediate',
    },
    {
      question: 'What will the following query return?\n\nSELECT department, COUNT(*) FROM Employee GROUP BY department;',
      options: {
        A: 'Number of employees in each department',
        B: 'Total salary of each department',
        C: 'All employee names',
        D: 'Highest salary in each department',
      },
      correct_answer: 'A',
      explanation: 'GROUP BY groups employees by department, and COUNT(*) counts the employees in each group.',
      concept: 'GROUP BY',
      difficulty: 'intermediate',
    },
    {
      question: 'Which SQL operator checks whether a value matches any value in a specified list?',
      options: {
        A: 'LIKE',
        B: 'BETWEEN',
        C: 'IN',
        D: 'IS NULL',
      },
      correct_answer: 'C',
      explanation: 'IN checks whether a value matches any value in the specified list or subquery result.',
      concept: 'SQL Operators',
      difficulty: 'intermediate',
    },
    {
      question: 'What will the following query return?\n\nSELECT * FROM Employee WHERE salary BETWEEN 20000 AND 40000;',
      options: {
        A: 'Only employees earning exactly 20000',
        B: 'Employees earning between 20000 and 40000, including both limits',
        C: 'Employees earning above 40000',
        D: 'Employees earning less than 20000',
      },
      correct_answer: 'B',
      explanation: 'BETWEEN includes both boundary values, so salaries of 20000 and 40000 are also included.',
      concept: 'Range Filtering',
      difficulty: 'intermediate',
    },
    {
      question: 'Which SQL command is used to add a new column to an existing table?',
      options: {
        A: 'ALTER TABLE',
        B: 'INSERT COLUMN',
        C: 'UPDATE TABLE',
        D: 'MODIFY DATABASE',
      },
      correct_answer: 'A',
      explanation: 'ALTER TABLE modifies the structure of an existing table. ADD COLUMN can add a new column.',
      concept: 'DDL & Table Modification',
      difficulty: 'intermediate',
    },
    {
      question: 'What does the following query return?\n\nSELECT DISTINCT department FROM Employee;',
      options: {
        A: 'Duplicate department names',
        B: 'All employee records',
        C: 'Unique department names',
        D: 'Total departments as a number',
      },
      correct_answer: 'C',
      explanation: 'DISTINCT eliminates duplicate department values from the result.',
      concept: 'DISTINCT & Data Retrieval',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the key distinction between WHERE and HAVING clauses in SQL?',
      options: {
        A: 'WHERE filters aggregated groups; HAVING filters individual rows',
        B: 'WHERE only works on strings; HAVING works on numbers',
        C: 'They are identical and can be used interchangeably',
        D: 'WHERE filters rows before aggregation; HAVING filters aggregated groups created by GROUP BY',
      },
      correct_answer: 'D',
      explanation: 'WHERE filters individual records prior to grouping, while HAVING applies conditions to aggregated group results.',
      concept: 'Grouping & Aggregates',
      difficulty: 'intermediate',
    },
    {
      question: 'Which JOIN returns all rows from the left table, and matching rows from the right table (filling NULL for non-matches)?',
      options: {
        A: 'RIGHT JOIN',
        B: 'LEFT JOIN',
        C: 'INNER JOIN',
        D: 'CROSS JOIN',
      },
      correct_answer: 'B',
      explanation: 'LEFT JOIN (or LEFT OUTER JOIN) preserves all records from the left relation.',
      concept: 'Joins',
      difficulty: 'intermediate',
    },
    // ADVANCED
    {
      question: 'Consider an Employee table with salary values 20000, 30000, 30000, 40000. What will this query return?\n\nSELECT COUNT(DISTINCT salary) FROM Employee;',
      options: {
        A: '2',
        B: '1',
        C: '4',
        D: '3',
      },
      correct_answer: 'D',
      explanation: 'DISTINCT selects unique salary values: 20000, 30000, and 40000. COUNT returns 3.',
      concept: 'COUNT & DISTINCT',
      difficulty: 'advanced',
    },
    {
      question: 'Which SQL query finds the second-highest distinct salary from an Employee table?',
      options: {
        A: 'SELECT MIN(salary) FROM Employee;',
        B: 'SELECT MAX(salary) FROM Employee WHERE salary < (SELECT MAX(salary) FROM Employee);',
        C: 'SELECT MAX(salary) FROM Employee;',
        D: 'SELECT salary FROM Employee LIMIT 2;',
      },
      correct_answer: 'B',
      explanation: 'The subquery finds the highest salary. The outer query finds the maximum salary below that value, giving the second-highest distinct salary.',
      concept: 'Nested Subqueries',
      difficulty: 'advanced',
    },
    {
      question: 'What is the main purpose of database normalization?',
      options: {
        A: 'Increase the number of tables without reason',
        B: 'Delete all foreign keys',
        C: 'Reduce data redundancy and improve data integrity',
        D: 'Increase duplicate data',
      },
      correct_answer: 'C',
      explanation: 'Normalization organizes data into related tables to reduce redundancy and prevent insertion, update, and deletion anomalies.',
      concept: 'Database Normalization',
      difficulty: 'advanced',
    },
    {
      question: 'What will the following query return?\n\nSELECT department, AVG(salary) FROM Employee GROUP BY department HAVING AVG(salary) > 50000;',
      options: {
        A: 'Departments with average salary above 50000',
        B: 'Departments with minimum salary above 50000',
        C: 'All departments',
        D: 'Employees earning above 50000',
      },
      correct_answer: 'A',
      explanation: 'GROUP BY creates department groups, AVG calculates the average salary, and HAVING filters groups whose average exceeds 50000.',
      concept: 'GROUP BY & HAVING',
      difficulty: 'advanced',
    },
    {
      question: 'Which SQL command removes all rows from a table while keeping the table structure?',
      options: {
        A: 'CREATE',
        B: 'ALTER',
        C: 'DROP',
        D: 'TRUNCATE',
      },
      correct_answer: 'D',
      explanation: 'TRUNCATE TABLE removes all rows while retaining the table definition. Its transaction and identity-reset behavior depends on the database system.',
      concept: 'TRUNCATE vs DROP vs DELETE',
      difficulty: 'advanced',
    },
    {
      question: 'What is the purpose of an INDEX in a database?',
      options: {
        A: 'Increase duplicate records',
        B: 'Speed up data retrieval',
        C: 'Delete unused tables',
        D: 'Automatically normalize data',
      },
      correct_answer: 'B',
      explanation: 'Indexes help the database locate records more efficiently, although they require storage and can add overhead to data modifications.',
      concept: 'Database Indexing',
      difficulty: 'advanced',
    },
    {
      question: 'What will the following query return if the subquery returns at least one row?\n\nSELECT * FROM Employee WHERE EXISTS (SELECT 1 FROM Department WHERE Department.id = Employee.department_id);',
      options: {
        A: 'All employees regardless of department',
        B: 'Employees with NULL department_id only',
        C: 'Employees whose department_id matches an existing department id',
        D: 'Only departments without employees',
      },
      correct_answer: 'C',
      explanation: 'EXISTS checks whether the correlated subquery returns at least one matching row for each employee.',
      concept: 'Correlated Subqueries & EXISTS',
      difficulty: 'advanced',
    },
    {
      question: 'Which ACID property ensures that a transaction is completed entirely or not executed at all?',
      options: {
        A: 'Consistency',
        B: 'Atomicity',
        C: 'Isolation',
        D: 'Durability',
      },
      correct_answer: 'B',
      explanation: 'Atomicity guarantees all-or-nothing execution of a transaction.',
      concept: 'ACID Properties',
      difficulty: 'advanced',
    },
    {
      question: 'What is the purpose of the ROW_NUMBER() window function?',
      options: {
        A: 'Assign a sequential number to rows within a result set or partition',
        B: 'Count all rows in a table',
        C: 'Calculate the average of rows',
        D: 'Remove duplicate rows automatically',
      },
      correct_answer: 'A',
      explanation: 'ROW_NUMBER() assigns a unique sequential number to each row according to the specified ORDER BY, restarting within each partition when PARTITION BY is used.',
      concept: 'Window Functions',
      difficulty: 'advanced',
    },
    {
      question: 'Which normal form requires that the database is in 2NF and has no transitive dependency of non-key attributes on a candidate key?',
      options: {
        A: '4NF',
        B: '1NF',
        C: '2NF',
        D: '3NF',
      },
      correct_answer: 'D',
      explanation: 'Third Normal Form (3NF) requires 2NF and eliminates transitive dependencies of non-prime attributes on candidate keys.',
      concept: 'Advanced Normalization',
      difficulty: 'advanced',
    },
    {
      question: 'What does the ROW_NUMBER() OVER (PARTITION BY dept_id ORDER BY salary DESC) window function accomplish?',
      options: {
        A: 'Permanently alters the primary key sequence of the table',
        B: 'Deletes duplicate rows based on dept_id',
        C: 'Assigns a sequential ranking integer to each row within each dept_id partition based on salary',
        D: 'Sums the salaries of each department into a single scalar row',
      },
      correct_answer: 'C',
      explanation: 'Window functions calculate values across a set of table rows related to the current row without collapsing them.',
      concept: 'Window Functions',
      difficulty: 'advanced',
    },
    {
      question: 'What is the difference between a Clustered Index and a Non-Clustered Index in relational databases?',
      options: {
        A: 'A clustered index physically orders the data rows in the table; non-clustered index stores pointers to physical rows',
        B: 'Tables can have multiple clustered indexes, but only one non-clustered index',
        C: 'Clustered indexes only work on foreign keys',
        D: 'Non-clustered indexes delete the underlying table data',
      },
      correct_answer: 'A',
      explanation: 'A clustered index determines the physical storage layout of table data; only one clustered index can exist per table.',
      concept: 'Indexing & Performance',
      difficulty: 'advanced',
    },
  ],

  'C++': [
    // BASIC
    {
      question: 'What is the output of the following code?\n\nint x = 10;\ncout << x;',
      options: {
        A: '0',
        B: 'Error',
        C: 'Garbage value',
        D: '10',
      },
      correct_answer: 'D',
      explanation: 'The variable x is initialized with 10, so cout displays 10.',
      concept: 'Variables & Output',
      difficulty: 'basic',
    },
    {
      question: 'Which header file is required to use cout and cin?',
      options: {
        A: '<iostream>',
        B: '<stdlib.h>',
        C: '<stdio.h>',
        D: '<string>',
      },
      correct_answer: 'A',
      explanation: 'The iostream header provides standard input and output stream objects such as cin and cout.',
      concept: 'Header Files',
      difficulty: 'basic',
    },
    {
      question: 'Which operator is used to access the value stored at a pointer address?',
      options: {
        A: '->',
        B: '&',
        C: '*',
        D: '%',
      },
      correct_answer: 'C',
      explanation: 'The dereference operator (*) accesses the value stored at the memory address held by a pointer.',
      concept: 'Pointers',
      difficulty: 'basic',
    },
    {
      question: 'What is the output of the following code?\n\nint a = 5;\ncout << a++;',
      options: {
        A: '5',
        B: 'Error',
        C: '6',
        D: '4',
      },
      correct_answer: 'A',
      explanation: 'Post-increment returns the original value first and increments the variable afterward.',
      concept: 'Increment Operators',
      difficulty: 'basic',
    },
    {
      question: 'Which loop is guaranteed to execute at least once?',
      options: {
        A: 'None',
        B: 'for',
        C: 'do-while',
        D: 'while',
      },
      correct_answer: 'C',
      explanation: 'A do-while loop checks its condition after executing the loop body.',
      concept: 'Loops',
      difficulty: 'basic',
    },
    {
      question: 'What is the index of the first element in a C++ array?',
      options: {
        A: '1',
        B: '0',
        C: 'Depends on array size',
        D: '-1',
      },
      correct_answer: 'B',
      explanation: 'C++ arrays use zero-based indexing, so the first element is at index 0.',
      concept: 'Arrays',
      difficulty: 'basic',
    },
    {
      question: 'Which keyword is used to create a class in C++?',
      options: {
        A: 'object',
        B: 'define',
        C: 'struct',
        D: 'class',
      },
      correct_answer: 'D',
      explanation: 'The class keyword declares a user-defined class containing data members and member functions.',
      concept: 'Classes & Objects',
      difficulty: 'basic',
    },
    {
      question: 'What is the output of the following code?\n\nint a = 10, b = 3;\ncout << a % b;',
      options: {
        A: '0',
        B: '1',
        C: '3.33',
        D: '3',
      },
      correct_answer: 'B',
      explanation: 'The modulus operator returns the remainder. 10 divided by 3 leaves a remainder of 1.',
      concept: 'Arithmetic Operators',
      difficulty: 'basic',
    },
    {
      question: 'Which access specifier allows class members to be accessed from anywhere?',
      options: {
        A: 'public',
        B: 'private',
        C: 'protected',
        D: 'internal',
      },
      correct_answer: 'A',
      explanation: 'Public members can be accessed from outside the class through an appropriate object or reference.',
      concept: 'Access Specifiers',
      difficulty: 'basic',
    },
    {
      question: 'What is the default return type of the standard C++ main() function?',
      options: {
        A: 'void',
        B: 'float',
        C: 'char',
        D: 'int',
      },
      correct_answer: 'D',
      explanation: 'The standard C++ main function has a return type of int.',
      concept: 'Functions & Syntax',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What is the output of the following code?\n\nint a = 5;\nint b = ++a;\ncout << a << " " << b;',
      options: {
        A: '6 6',
        B: '5 5',
        C: '6 5',
        D: '5 6',
      },
      correct_answer: 'A',
      explanation: 'Pre-increment increases a to 6 before assigning its value to b.',
      concept: 'Pre-Increment',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following code?\n\nint x = 10;\nif (x > 5)\n    cout << "A";\nelse\n    cout << "B";',
      options: {
        A: 'B',
        B: 'Error',
        C: 'AB',
        D: 'A',
      },
      correct_answer: 'D',
      explanation: 'Since 10 is greater than 5, the if block executes.',
      concept: 'Conditional Statements',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following code?\n\nint arr[] = {2, 4, 6, 8};\ncout << arr[2];',
      options: {
        A: '4',
        B: '6',
        C: '8',
        D: '2',
      },
      correct_answer: 'B',
      explanation: 'Array indexing starts at zero. arr[2] refers to the third element, which is 6.',
      concept: 'Array Indexing',
      difficulty: 'intermediate',
    },
    {
      question: 'Which OOP concept allows the same function name to have different implementations based on parameters?',
      options: {
        A: 'Abstraction',
        B: 'Inheritance',
        C: 'Function Overloading',
        D: 'Encapsulation',
      },
      correct_answer: 'C',
      explanation: 'Function overloading allows multiple functions with the same name but different parameter lists.',
      concept: 'Polymorphism',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following code?\n\nint x = 3;\ncout << x * 2 + 4;',
      options: {
        A: '11',
        B: '10',
        C: '14',
        D: '20',
      },
      correct_answer: 'B',
      explanation: 'Multiplication has higher precedence than addition. 3 * 2 + 4 = 10.',
      concept: 'Operator Precedence',
      difficulty: 'intermediate',
    },
    {
      question: 'What happens when a derived class inherits a base class using public inheritance?',
      options: {
        A: 'Public members remain public and protected members remain protected',
        B: 'All members become public',
        C: 'Inheritance is disabled',
        D: 'All members become private',
      },
      correct_answer: 'A',
      explanation: 'With public inheritance, public and protected access levels are preserved in the derived class.',
      concept: 'Inheritance',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following code?\n\nint x = 10;\nint* p = &x;\ncout << *p;',
      options: {
        A: 'Error',
        B: '0',
        C: 'Address of x',
        D: '10',
      },
      correct_answer: 'D',
      explanation: 'The pointer p stores the address of x, and *p dereferences it to retrieve the value 10.',
      concept: 'Pointers & Dereferencing',
      difficulty: 'intermediate',
    },
    {
      question: 'Which data structure follows the LIFO principle?',
      options: {
        A: 'Queue',
        B: 'Stack',
        C: 'Linked List',
        D: 'Tree',
      },
      correct_answer: 'B',
      explanation: 'A stack follows Last In, First Out. The most recently inserted element is removed first.',
      concept: 'Data Structures',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following code?\n\nint sum = 0;\nfor(int i = 1; i <= 4; i++)\n    sum += i;\ncout << sum;',
      options: {
        A: '15',
        B: '6',
        C: '10',
        D: '4',
      },
      correct_answer: 'C',
      explanation: 'The loop adds 1 + 2 + 3 + 4, resulting in 10.',
      concept: 'Loops & Accumulation',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the purpose of a constructor in C++?',
      options: {
        A: 'Initialize an object when it is created',
        B: 'Destroy an object',
        C: 'Allocate only global memory',
        D: 'Return an integer value',
      },
      correct_answer: 'A',
      explanation: 'A constructor is a special member function automatically called when an object is initialized.',
      concept: 'Constructors',
      difficulty: 'intermediate',
    },
    // ADVANCED
    {
      question: 'What is the output of the following code?\n\nint a = 5;\ncout << a++ + 2;',
      options: {
        A: '9',
        B: '8',
        C: '7',
        D: '5',
      },
      correct_answer: 'C',
      explanation: 'Post-increment supplies the original value 5 to the addition. Therefore, 5 + 2 = 7.',
      concept: 'Expression Evaluation',
      difficulty: 'advanced',
    },
    {
      question: 'What happens when a virtual function is overridden in a derived class and called through a base class pointer pointing to a derived object?',
      options: {
        A: 'Both versions execute automatically',
        B: 'Base class version always executes',
        C: 'Compilation always fails',
        D: 'Derived class overridden version executes',
      },
      correct_answer: 'D',
      explanation: 'Virtual functions support runtime polymorphism. The overridden function is selected according to the actual object type.',
      concept: 'Runtime Polymorphism',
      difficulty: 'advanced',
    },
    {
      question: 'What is the time complexity of binary search on a sorted array?',
      options: {
        A: 'O(log n)',
        B: 'O(n²)',
        C: 'O(1)',
        D: 'O(n)',
      },
      correct_answer: 'A',
      explanation: 'Binary search halves the search interval in each iteration, resulting in logarithmic time complexity.',
      concept: 'Searching Algorithms',
      difficulty: 'advanced',
    },
    {
      question: 'What is the output of the following code?\n\nint x = 10;\nint& ref = x;\nref = 20;\ncout << x;',
      options: {
        A: 'Compilation error',
        B: '20',
        C: '0',
        D: '10',
      },
      correct_answer: 'B',
      explanation: 'A reference is an alias for x. Assigning 20 through ref modifies the original variable.',
      concept: 'References',
      difficulty: 'advanced',
    },
    {
      question: 'What is the primary purpose of a virtual destructor in a polymorphic base class?',
      options: {
        A: 'Prevent inheritance',
        B: 'Make constructors virtual',
        C: 'Increase object size intentionally',
        D: 'Ensure proper destruction of derived objects through base pointers',
      },
      correct_answer: 'D',
      explanation: 'A virtual destructor ensures that deleting a derived object through a base pointer invokes the derived destructor before the base destructor.',
      concept: 'Virtual Destructors',
      difficulty: 'advanced',
    },
    {
      question: 'What is the time complexity of inserting an element at the beginning of a singly linked list when the head pointer is available?',
      options: {
        A: 'O(1)',
        B: 'O(log n)',
        C: 'O(n)',
        D: 'O(n log n)',
      },
      correct_answer: 'A',
      explanation: 'Insertion at the beginning requires updating the new node pointer and head pointer, which takes constant time.',
      concept: 'Linked Lists',
      difficulty: 'advanced',
    },
    {
      question: 'What does the const keyword prevent when applied to a member function declaration?',
      options: {
        A: 'Returning values',
        B: 'Modifying non-mutable data members through the implicit object',
        C: 'Calling the function',
        D: 'Creating objects of the class',
      },
      correct_answer: 'B',
      explanation: 'A const member function cannot modify ordinary non-mutable data members of the object.',
      concept: 'Const Correctness',
      difficulty: 'advanced',
    },
    {
      question: 'What is the output of the following code?\n\nint arr[] = {1, 2, 3, 4};\ncout << sizeof(arr) / sizeof(arr[0]);',
      options: {
        A: '8',
        B: '2',
        C: '4',
        D: '16',
      },
      correct_answer: 'C',
      explanation: 'For an actual array in this scope, sizeof(arr) gives the total array size in bytes and sizeof(arr[0]) gives one element size. Their ratio is 4.',
      concept: 'Array Memory & sizeof',
      difficulty: 'advanced',
    },
    {
      question: 'Which C++ smart pointer represents exclusive ownership of a dynamically allocated object?',
      options: {
        A: 'auto_ptr',
        B: 'unique_ptr',
        C: 'shared_ptr',
        D: 'weak_ptr',
      },
      correct_answer: 'B',
      explanation: 'std::unique_ptr provides exclusive ownership and cannot be copied, although ownership can be transferred using move semantics.',
      concept: 'Smart Pointers',
      difficulty: 'advanced',
    },
    {
      question: 'What is the worst-case time complexity of merge sort?',
      options: {
        A: 'O(n²)',
        B: 'O(n)',
        C: 'O(n log n)',
        D: 'O(log n)',
      },
      correct_answer: 'C',
      explanation: 'Merge sort divides the input into halves and merges them in linear time at each of approximately log n levels.',
      concept: 'Sorting Algorithms',
      difficulty: 'advanced',
    },
  ],

  Java: [
    // BASIC
    {
      question: 'Which method is the entry point of a standard Java application?',
      options: {
        A: 'init()',
        B: 'main()',
        C: 'start()',
        D: 'run()',
      },
      correct_answer: 'B',
      explanation: 'The standard Java application entry point is public static void main(String[] args).',
      concept: 'Java Entry Point',
      difficulty: 'basic',
    },
    {
      question: 'Which keyword is used to create an object in Java?',
      options: {
        A: 'object',
        B: 'class',
        C: 'new',
        D: 'this',
      },
      correct_answer: 'C',
      explanation: 'The new keyword creates an object and invokes its constructor.',
      concept: 'Object Creation',
      difficulty: 'basic',
    },
    {
      question: 'Which of the following is not a primitive data type in Java?',
      options: {
        A: 'char',
        B: 'boolean',
        C: 'int',
        D: 'String',
      },
      correct_answer: 'D',
      explanation: 'String is a class in Java, not a primitive data type.',
      concept: 'Data Types',
      difficulty: 'basic',
    },
    {
      question: 'What is the output of the following code?\n\nint x = 10;\nSystem.out.println(x);',
      options: {
        A: 'Error',
        B: '10',
        C: 'null',
        D: '0',
      },
      correct_answer: 'B',
      explanation: 'The variable x stores 10, which is printed using println().',
      concept: 'Variables & Output',
      difficulty: 'basic',
    },
    {
      question: 'Which keyword is used to inherit a class in Java?',
      options: {
        A: 'super',
        B: 'inherits',
        C: 'implements',
        D: 'extends',
      },
      correct_answer: 'D',
      explanation: 'The extends keyword establishes class inheritance in Java.',
      concept: 'Inheritance',
      difficulty: 'basic',
    },
    {
      question: 'Which operator checks equality between two primitive values?',
      options: {
        A: '==',
        B: 'equals',
        C: '!=',
        D: '=',
      },
      correct_answer: 'A',
      explanation: 'The == operator compares primitive values for equality.',
      concept: 'Operators',
      difficulty: 'basic',
    },
    {
      question: 'What is the default value of an instance variable of type int in Java?',
      options: {
        A: 'Undefined',
        B: '0',
        C: 'null',
        D: '1',
      },
      correct_answer: 'B',
      explanation: 'Instance variables of primitive int type are initialized to 0 by default.',
      concept: 'Default Values',
      difficulty: 'basic',
    },
    {
      question: 'Which package is automatically imported in every Java source file?',
      options: {
        A: 'java.lang',
        B: 'java.io',
        C: 'java.util',
        D: 'java.net',
      },
      correct_answer: 'A',
      explanation: 'The java.lang package is automatically imported and provides classes such as String, Math, and Object.',
      concept: 'Java Packages',
      difficulty: 'basic',
    },
    {
      question: 'Which loop is suitable when the number of iterations is known?',
      options: {
        A: 'switch',
        B: 'while',
        C: 'for',
        D: 'do-while',
      },
      correct_answer: 'C',
      explanation: 'A for loop conveniently combines initialization, condition checking, and updating.',
      concept: 'Loops',
      difficulty: 'basic',
    },
    {
      question: 'Which keyword prevents a class from being inherited?',
      options: {
        A: 'final',
        B: 'private',
        C: 'protected',
        D: 'static',
      },
      correct_answer: 'A',
      explanation: 'A final class cannot be extended by another class.',
      concept: 'Final Keyword',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What is the output of the following code?\n\nint a = 5;\nSystem.out.println(a++ + ++a);',
      options: {
        A: '10',
        B: '12',
        C: '13',
        D: '11',
      },
      correct_answer: 'C',
      explanation: 'Post-increment contributes 5 and changes a to 6. Pre-increment changes it to 7 and contributes 7. The result is 12.',
      concept: 'Increment Operators',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following code?\n\nString s1 = "Java";\nString s2 = "Java";\nSystem.out.println(s1 == s2);',
      options: {
        A: 'false',
        B: 'Compilation error',
        C: 'null',
        D: 'true',
      },
      correct_answer: 'D',
      explanation: 'Identical string literals are generally interned and share the same String object in the string pool.',
      concept: 'String Pool & References',
      difficulty: 'intermediate',
    },
    {
      question: 'Which collection does not allow duplicate elements?',
      options: {
        A: 'LinkedList',
        B: 'HashSet',
        C: 'ArrayList',
        D: 'Vector',
      },
      correct_answer: 'B',
      explanation: 'HashSet stores unique elements and does not permit duplicates.',
      concept: 'Java Collections',
      difficulty: 'intermediate',
    },
    {
      question: 'What is method overloading in Java?',
      options: {
        A: 'Same method name with different parameter lists',
        B: 'Same method name and identical parameters in unrelated classes',
        C: 'Changing a method return value at runtime',
        D: 'Hiding all methods of a parent class',
      },
      correct_answer: 'A',
      explanation: 'Method overloading allows multiple methods with the same name but different parameter lists.',
      concept: 'Compile-Time Polymorphism',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following code?\n\nint[] arr = {10, 20, 30};\nSystem.out.println(arr.length);',
      options: {
        A: '30',
        B: '2',
        C: '3',
        D: 'Error',
      },
      correct_answer: 'C',
      explanation: 'The length property returns the total number of elements in an array.',
      concept: 'Arrays',
      difficulty: 'intermediate',
    },
    {
      question: 'Which exception occurs when an array is accessed using an invalid index?',
      options: {
        A: 'ArithmeticException',
        B: 'NullPointerException',
        C: 'IOException',
        D: 'ArrayIndexOutOfBoundsException',
      },
      correct_answer: 'D',
      explanation: 'ArrayIndexOutOfBoundsException occurs when an array is accessed outside its valid index range.',
      concept: 'Exception Handling',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the purpose of the super keyword in Java?',
      options: {
        A: 'Create a new object',
        B: 'Access parent class members or constructors',
        C: 'Declare an interface',
        D: 'Destroy an object',
      },
      correct_answer: 'B',
      explanation: 'The super keyword refers to the immediate parent class and can access its members and constructor.',
      concept: 'Inheritance & super',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following code?\n\nString s = "Hello";\ns.concat(" World");\nSystem.out.println(s);',
      options: {
        A: 'Hello World',
        B: 'World',
        C: 'Hello',
        D: 'Compilation error',
      },
      correct_answer: 'C',
      explanation: 'Strings are immutable. concat() returns a new String, but its result is not assigned back to s.',
      concept: 'String Immutability',
      difficulty: 'intermediate',
    },
    {
      question: 'Which keyword is used to implement an interface in Java?',
      options: {
        A: 'implements',
        B: 'abstract',
        C: 'interface',
        D: 'extends',
      },
      correct_answer: 'A',
      explanation: 'A class uses implements to provide implementations for an interface.',
      concept: 'Interfaces',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the primary purpose of a constructor?',
      options: {
        A: 'Override methods',
        B: 'Initialize objects',
        C: 'Handle exceptions',
        D: 'Return a value',
      },
      correct_answer: 'B',
      explanation: 'Constructors initialize objects when they are created.',
      concept: 'Constructors',
      difficulty: 'intermediate',
    },
    // ADVANCED
    {
      question: 'What is the output of the following code?\n\nString a = new String("Java");\nString b = new String("Java");\nSystem.out.println(a == b);',
      options: {
        A: 'Compilation error',
        B: 'true',
        C: 'false',
        D: 'Java',
      },
      correct_answer: 'C',
      explanation: 'The new keyword creates two distinct String objects. The == operator compares references, not string contents.',
      concept: 'String References',
      difficulty: 'advanced',
    },
    {
      question: 'Which statement about HashMap in Java is correct?',
      options: {
        A: 'It allows duplicate keys',
        B: 'It maintains insertion order',
        C: 'It does not allow null values',
        D: 'It allows one null key and multiple null values',
      },
      correct_answer: 'D',
      explanation: 'HashMap permits one null key and multiple null values. It does not guarantee iteration order.',
      concept: 'HashMap Internals',
      difficulty: 'advanced',
    },
    {
      question: 'What is the output of the following code?\n\ntry {\n    int x = 10 / 0;\n} catch (ArithmeticException e) {\n    System.out.println("Caught");\n}',
      options: {
        A: 'Caught',
        B: 'Runtime terminated without output',
        C: '0',
        D: 'Compilation error',
      },
      correct_answer: 'A',
      explanation: 'Integer division by zero throws ArithmeticException, which is caught by the catch block.',
      concept: 'Exception Handling',
      difficulty: 'advanced',
    },
    {
      question: 'Which statement about Java garbage collection is correct?',
      options: {
        A: 'Programmers manually free all objects',
        B: 'System.gc() guarantees immediate collection',
        C: 'Garbage collection runs after every statement',
        D: 'Garbage collection reclaims memory from unreachable objects',
      },
      correct_answer: 'D',
      explanation: 'The garbage collector can reclaim memory occupied by unreachable objects. System.gc() is only a request, not a guarantee.',
      concept: 'Memory Management',
      difficulty: 'advanced',
    },
    {
      question: 'What is the output of the following code?\n\nclass Test {\n    static int x = 10;\n    public static void main(String[] args) {\n        Test t1 = new Test();\n        Test t2 = new Test();\n        t1.x = 20;\n        System.out.println(t2.x);\n    }\n}',
      options: {
        A: '10',
        B: 'Compilation error',
        C: '20',
        D: '0',
      },
      correct_answer: 'C',
      explanation: 'Static variables belong to the class rather than individual objects. Both t1 and t2 access the same variable.',
      concept: 'Static Variables',
      difficulty: 'advanced',
    },
    {
      question: 'Which interface should be implemented to define a task that can be executed by a Java thread?',
      options: {
        A: 'Cloneable',
        B: 'Runnable',
        C: 'Comparable',
        D: 'Serializable',
      },
      correct_answer: 'B',
      explanation: 'Runnable defines the run() method and is commonly used to represent a task executed by a thread.',
      concept: 'Multithreading',
      difficulty: 'advanced',
    },
    {
      question: 'What is the main difference between synchronized and volatile in Java?',
      options: {
        A: 'volatile ensures visibility, while synchronized provides mutual exclusion and visibility guarantees',
        B: 'Both provide identical mutual exclusion',
        C: 'synchronized prevents garbage collection',
        D: 'volatile makes methods static',
      },
      correct_answer: 'A',
      explanation: 'Volatile establishes visibility and ordering guarantees for a variable, while synchronized also provides locking and mutual exclusion.',
      concept: 'Concurrency',
      difficulty: 'advanced',
    },
    {
      question: 'What is the time complexity of searching for a key in a well-distributed HashMap on average?',
      options: {
        A: 'O(n²)',
        B: 'O(log n)',
        C: 'O(n)',
        D: 'O(1)',
      },
      correct_answer: 'D',
      explanation: 'HashMap lookup takes O(1) average time with a good hash distribution. Worst-case behavior depends on collisions and implementation.',
      concept: 'Hashing & Complexity',
      difficulty: 'advanced',
    },
    {
      question: 'Which Java feature allows a subclass to provide a specific implementation of a method already defined in its parent class?',
      options: {
        A: 'Encapsulation',
        B: 'Overloading',
        C: 'Overriding',
        D: 'Constructor chaining',
      },
      correct_answer: 'C',
      explanation: 'Method overriding allows a subclass to provide its own implementation of an inherited instance method.',
      concept: 'Runtime Polymorphism',
      difficulty: 'advanced',
    },
    {
      question: 'What does the CompletableFuture class primarily support?',
      options: {
        A: 'Database normalization',
        B: 'Asynchronous programming and composition of tasks',
        C: 'Memory allocation on the stack',
        D: 'Automatic object serialization',
      },
      correct_answer: 'B',
      explanation: 'CompletableFuture supports asynchronous computations and allows combining dependent tasks without blocking the calling thread unnecessarily.',
      concept: 'Asynchronous Programming',
      difficulty: 'advanced',
    },
  ],

  'Node.js': [
    // BASIC
    {
      question: 'What is Node.js?',
      options: {
        A: 'A database management system',
        B: 'A JavaScript runtime environment',
        C: 'A CSS library',
        D: 'A JavaScript framework',
      },
      correct_answer: 'B',
      explanation: 'Node.js is a JavaScript runtime built on Chrome V8 that allows JavaScript to execute outside the browser.',
      concept: 'Node.js Fundamentals',
      difficulty: 'basic',
    },
    {
      question: 'Which JavaScript engine is used by Node.js?',
      options: {
        A: 'SpiderMonkey',
        B: 'JavaScriptCore',
        C: 'V8',
        D: 'Chakra',
      },
      correct_answer: 'C',
      explanation: 'Node.js uses the V8 JavaScript engine, originally developed for Google Chrome.',
      concept: 'V8 Engine',
      difficulty: 'basic',
    },
    {
      question: 'Which command is used to initialize a Node.js project?',
      options: {
        A: 'npm init',
        B: 'node start',
        C: 'node create',
        D: 'npm install',
      },
      correct_answer: 'A',
      explanation: 'npm init creates a package.json file to configure a Node.js project.',
      concept: 'NPM & Project Setup',
      difficulty: 'basic',
    },
    {
      question: 'Which file commonly stores project metadata and dependencies in Node.js?',
      options: {
        A: 'index.html',
        B: 'package.json',
        C: 'config.css',
        D: 'server.exe',
      },
      correct_answer: 'B',
      explanation: 'package.json stores project information, scripts, dependencies, and configuration.',
      concept: 'Project Structure',
      difficulty: 'basic',
    },
    {
      question: 'Which module is used to work with file system operations in Node.js?',
      options: {
        A: 'http',
        B: 'url',
        C: 'fs',
        D: 'path',
      },
      correct_answer: 'C',
      explanation: 'The built-in fs module provides methods for reading, writing, updating, and deleting files.',
      concept: 'File System Module',
      difficulty: 'basic',
    },
    {
      question: 'Which command executes a JavaScript file using Node.js?',
      options: {
        A: 'run filename.js',
        B: 'npm filename.js',
        C: 'execute filename.js',
        D: 'node filename.js',
      },
      correct_answer: 'D',
      explanation: 'The node command runs a JavaScript file using the Node.js runtime.',
      concept: 'Node.js Execution',
      difficulty: 'basic',
    },
    {
      question: 'Which built-in module is commonly used to create an HTTP server?',
      options: {
        A: 'fs',
        B: 'events',
        C: 'http',
        D: 'crypto',
      },
      correct_answer: 'C',
      explanation: 'The http module provides functionality for creating HTTP servers and handling requests.',
      concept: 'HTTP Module',
      difficulty: 'basic',
    },
    {
      question: 'What does npm stand for?',
      options: {
        A: 'Network Package Method',
        B: 'Node Process Method',
        C: 'New Programming Module',
        D: 'Node Package Manager',
      },
      correct_answer: 'D',
      explanation: 'npm is the package manager commonly used to install and manage JavaScript packages in Node.js projects.',
      concept: 'NPM Fundamentals',
      difficulty: 'basic',
    },
    {
      question: 'Which keyword is commonly used to import a CommonJS module?',
      options: {
        A: 'require()',
        B: 'load()',
        C: 'include',
        D: 'importFile()',
      },
      correct_answer: 'A',
      explanation: 'require() loads modules using the CommonJS module system.',
      concept: 'Modules',
      difficulty: 'basic',
    },
    {
      question: 'What is the default port number of an HTTP server?',
      options: {
        A: '21',
        B: '80',
        C: '8080',
        D: '3306',
      },
      correct_answer: 'B',
      explanation: 'HTTP conventionally uses port 80. Node.js applications can listen on other available ports.',
      concept: 'HTTP & Networking',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What is the primary purpose of the Event Loop in Node.js?',
      options: {
        A: 'Create HTML elements',
        B: 'Store database records',
        C: 'Compile CSS files',
        D: 'Manage asynchronous operations and execute their callbacks',
      },
      correct_answer: 'D',
      explanation: 'The Event Loop coordinates JavaScript execution and processes callbacks for asynchronous operations.',
      concept: 'Event Loop',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following code?\n\nconsole.log("A");\nsetTimeout(() => console.log("B"), 0);\nconsole.log("C");',
      options: {
        A: 'A C B',
        B: 'A B C',
        C: 'B A C',
        D: 'C A B',
      },
      correct_answer: 'A',
      explanation: 'Synchronous statements execute first. The timer callback runs later through the Event Loop.',
      concept: 'Asynchronous JavaScript',
      difficulty: 'intermediate',
    },
    {
      question: 'What does middleware do in Express.js?',
      options: {
        A: 'Only creates database tables',
        B: 'Replaces the HTTP protocol',
        C: 'Processes requests and responses during the request-response cycle',
        D: 'Compiles JavaScript into machine code',
      },
      correct_answer: 'C',
      explanation: 'Middleware functions can access the request, response, and next function to execute logic during request processing.',
      concept: 'Express Middleware',
      difficulty: 'intermediate',
    },
    {
      question: 'Which HTTP method is generally used to create a new resource in a REST API?',
      options: {
        A: 'POST',
        B: 'GET',
        C: 'HEAD',
        D: 'DELETE',
      },
      correct_answer: 'A',
      explanation: 'POST is commonly used to submit data and create a new resource on the server.',
      concept: 'REST API Methods',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the purpose of express.json()?',
      options: {
        A: 'Generate JSON files automatically',
        B: 'Connect to MongoDB',
        C: 'Parse incoming JSON request bodies',
        D: 'Encrypt JSON data',
      },
      correct_answer: 'C',
      explanation: 'express.json() is built-in middleware that parses incoming requests with JSON payloads.',
      concept: 'Request Parsing',
      difficulty: 'intermediate',
    },
    {
      question: 'What does Promise.all() do?',
      options: {
        A: 'Converts promises into callbacks',
        B: 'Automatically retries failed promises',
        C: 'Executes promises one by one',
        D: 'Waits for all promises to fulfill or rejects when one rejects',
      },
      correct_answer: 'D',
      explanation: 'Promise.all() fulfills with an array of results when all input promises fulfill and rejects as soon as an input promise rejects.',
      concept: 'Promises',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following code?\n\nconsole.log(typeof null);',
      options: {
        A: 'null',
        B: 'number',
        C: 'object',
        D: 'undefined',
      },
      correct_answer: 'C',
      explanation: 'JavaScript returns object for typeof null due to a historical language behavior.',
      concept: 'JavaScript Data Types',
      difficulty: 'intermediate',
    },
    {
      question: 'Which module provides utilities for working with file and directory paths?',
      options: {
        A: 'events',
        B: 'path',
        C: 'http',
        D: 'fs',
      },
      correct_answer: 'B',
      explanation: 'The path module provides methods such as join(), resolve(), and extname() for path manipulation.',
      concept: 'Path Module',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the purpose of the next() function in Express middleware?',
      options: {
        A: 'Delete the request',
        B: 'Restart the server',
        C: 'Close the database connection',
        D: 'Pass control to the next middleware or route handler',
      },
      correct_answer: 'D',
      explanation: 'next() transfers control to the next middleware function in the request-response cycle.',
      concept: 'Middleware Flow',
      difficulty: 'intermediate',
    },
    {
      question: 'Which HTTP status code indicates that a resource was successfully created?',
      options: {
        A: '500',
        B: '201',
        C: '200',
        D: '400',
      },
      correct_answer: 'B',
      explanation: 'HTTP 201 Created indicates that the request successfully created a resource.',
      concept: 'HTTP Status Codes',
      difficulty: 'intermediate',
    },
    // ADVANCED
    {
      question: 'What is the output of the following code?\n\nconsole.log("Start");\nsetTimeout(() => console.log("Timeout"), 0);\nPromise.resolve().then(() => console.log("Promise"));\nconsole.log("End");',
      options: {
        A: 'Start Timeout Promise End',
        B: 'Start End Promise Timeout',
        C: 'Start Promise End Timeout',
        D: 'End Start Promise Timeout',
      },
      correct_answer: 'B',
      explanation: 'Synchronous code runs first, followed by promise microtasks, then timer callbacks. The output is Start, End, Promise, Timeout.',
      concept: 'Event Loop & Microtasks',
      difficulty: 'advanced',
    },
    {
      question: 'What is the primary purpose of clustering in Node.js?',
      options: {
        A: 'Reduce the size of JavaScript files',
        B: 'Convert synchronous functions into promises',
        C: 'Automatically create database schemas',
        D: 'Use multiple processes to utilize multiple CPU cores',
      },
      correct_answer: 'D',
      explanation: 'The cluster module allows multiple Node.js worker processes to share server workloads across CPU cores.',
      concept: 'Node.js Clustering',
      difficulty: 'advanced',
    },
    {
      question: 'What is a potential problem when a CPU-intensive synchronous function runs on the main Node.js thread?',
      options: {
        A: 'It blocks the Event Loop and delays other requests',
        B: 'It converts all requests into HTTP errors',
        C: 'It increases database normalization',
        D: 'It automatically creates more workers',
      },
      correct_answer: 'A',
      explanation: 'Long-running synchronous JavaScript prevents the Event Loop from processing other callbacks until execution finishes.',
      concept: 'Performance & Event Loop',
      difficulty: 'advanced',
    },
    {
      question: 'What is the difference between process.nextTick() and setImmediate()?',
      options: {
        A: 'setImmediate executes before all synchronous code',
        B: 'They always execute at exactly the same time',
        C: 'nextTick callbacks run before the Event Loop continues to its next phase, while setImmediate callbacks run in the check phase',
        D: 'process.nextTick creates a new process',
      },
      correct_answer: 'C',
      explanation: 'process.nextTick() callbacks are processed after the current operation and before the Event Loop continues. setImmediate() callbacks execute in the check phase.',
      concept: 'Event Loop Phases',
      difficulty: 'advanced',
    },
    {
      question: 'What is the primary advantage of using streams in Node.js?',
      options: {
        A: 'They always store the entire file in memory',
        B: 'They process data in chunks, reducing memory usage',
        C: 'They eliminate asynchronous operations',
        D: 'They automatically encrypt files',
      },
      correct_answer: 'B',
      explanation: 'Streams allow data to be processed incrementally instead of loading an entire large resource into memory.',
      concept: 'Streams & Buffering',
      difficulty: 'advanced',
    },
    {
      question: 'What does the pipe() method do when working with Node.js streams?',
      options: {
        A: 'Converts a stream into a database',
        B: 'Deletes the source stream',
        C: 'Stops all incoming network requests',
        D: 'Connects a readable stream to a writable stream',
      },
      correct_answer: 'D',
      explanation: 'pipe() connects a readable stream to a writable stream and manages data flow, including backpressure.',
      concept: 'Stream Piping',
      difficulty: 'advanced',
    },
    {
      question: 'What is the purpose of backpressure in Node.js streams?',
      options: {
        A: 'Prevent a fast producer from overwhelming a slower consumer',
        B: 'Automatically delete buffered data',
        C: 'Increase network latency',
        D: 'Force all streams to execute synchronously',
      },
      correct_answer: 'A',
      explanation: 'Backpressure regulates data flow when the receiving stream cannot process data as quickly as the source produces it.',
      concept: 'Stream Backpressure',
      difficulty: 'advanced',
    },
    {
      question: 'Which mechanism is most suitable for executing CPU-intensive JavaScript tasks without blocking the main Event Loop?',
      options: {
        A: 'setTimeout() alone',
        B: 'console.log()',
        C: 'process.nextTick()',
        D: 'Worker Threads',
      },
      correct_answer: 'D',
      explanation: 'Worker Threads allow CPU-intensive JavaScript tasks to execute on separate threads.',
      concept: 'Worker Threads',
      difficulty: 'advanced',
    },
    {
      question: 'What is the purpose of the AbortController API in Node.js?',
      options: {
        A: 'Cancel supported asynchronous operations using an abort signal',
        B: 'Clear all environment variables',
        C: 'Restart the Event Loop',
        D: 'Create HTTP servers',
      },
      correct_answer: 'A',
      explanation: 'AbortController provides an AbortSignal that can be passed to supported operations, such as fetch(), to request cancellation.',
      concept: 'Request Cancellation',
      difficulty: 'advanced',
    },
    {
      question: 'Which approach is most appropriate for securely storing database passwords in a Node.js application?',
      options: {
        A: 'Hardcode passwords in source files',
        B: 'Store passwords in public GitHub repositories',
        C: 'Use environment variables or a secure secrets manager',
        D: 'Place passwords in HTML comments',
      },
      correct_answer: 'C',
      explanation: 'Environment variables or dedicated secrets managers help keep sensitive credentials separate from application source code.',
      concept: 'Security & Configuration',
      difficulty: 'advanced',
    },
  ],

  'Python Django': [
    // BASIC
    {
      question: 'Which symbol is used to create a single-line comment in Python?',
      options: {
        A: '/* */',
        B: '//',
        C: '<!-- -->',
        D: '#',
      },
      correct_answer: 'D',
      explanation: 'Python uses the hash symbol (#) to create single-line comments.',
      concept: 'Python Syntax',
      difficulty: 'basic',
    },
    {
      question: 'What is the output of the following code?\n\nx = 10\nprint(type(x))',
      options: {
        A: '<class "bool">',
        B: '<class "str">',
        C: '<class "int">',
        D: '<class "float">',
      },
      correct_answer: 'C',
      explanation: 'The variable x contains an integer value, so type(x) returns the int class.',
      concept: 'Data Types',
      difficulty: 'basic',
    },
    {
      question: 'Which keyword is used to define a function in Python?',
      options: {
        A: 'define',
        B: 'def',
        C: 'fun',
        D: 'function',
      },
      correct_answer: 'B',
      explanation: 'The def keyword is used to define a function in Python.',
      concept: 'Functions',
      difficulty: 'basic',
    },
    {
      question: 'What is the output of the following code?\n\nprint(10 // 3)',
      options: {
        A: '3',
        B: '4',
        C: '1',
        D: '3.33',
      },
      correct_answer: 'A',
      explanation: 'The // operator performs floor division. The result of 10 // 3 is 3.',
      concept: 'Arithmetic Operators',
      difficulty: 'basic',
    },
    {
      question: 'Which data structure stores key-value pairs in Python?',
      options: {
        A: 'List',
        B: 'Set',
        C: 'Tuple',
        D: 'Dictionary',
      },
      correct_answer: 'D',
      explanation: 'A dictionary stores data in key-value pairs and allows values to be retrieved using keys.',
      concept: 'Python Collections',
      difficulty: 'basic',
    },
    {
      question: 'What is the output of the following code?\n\nx = [1, 2, 3]\nprint(len(x))',
      options: {
        A: '4',
        B: 'Error',
        C: '3',
        D: '2',
      },
      correct_answer: 'C',
      explanation: 'The len() function returns the number of elements in a collection. The list contains three elements.',
      concept: 'Built-in Functions',
      difficulty: 'basic',
    },
    {
      question: 'Which keyword is used to create a class in Python?',
      options: {
        A: 'struct',
        B: 'class',
        C: 'define',
        D: 'object',
      },
      correct_answer: 'B',
      explanation: 'The class keyword defines a class that can contain attributes and methods.',
      concept: 'Object-Oriented Programming',
      difficulty: 'basic',
    },
    {
      question: 'What is the output of the following code?\n\nprint(bool(0))',
      options: {
        A: 'False',
        B: 'True',
        C: '0',
        D: 'None',
      },
      correct_answer: 'A',
      explanation: 'Zero is a falsy value in Python, so bool(0) returns False.',
      concept: 'Boolean Values',
      difficulty: 'basic',
    },
    {
      question: 'Which Python keyword is used to handle exceptions?',
      options: {
        A: 'handle',
        B: 'error',
        C: 'try',
        D: 'catch',
      },
      correct_answer: 'C',
      explanation: 'The try block contains code that may raise an exception, which can be handled using except.',
      concept: 'Exception Handling',
      difficulty: 'basic',
    },
    {
      question: 'Which command is commonly used to create a new Django project?',
      options: {
        A: 'python create django',
        B: 'django start project',
        C: 'django new',
        D: 'django-admin startproject',
      },
      correct_answer: 'D',
      explanation: 'django-admin startproject creates the initial structure of a Django project.',
      concept: 'Django Fundamentals',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What is the output of the following code?\n\nx = [1, 2, 3]\ny = x\ny.append(4)\nprint(x)',
      options: {
        A: '[1, 2, 3]',
        B: '[4]',
        C: 'Error',
        D: '[1, 2, 3, 4]',
      },
      correct_answer: 'D',
      explanation: 'Both x and y refer to the same list object. Appending through y also changes the list referenced by x.',
      concept: 'References & Mutability',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following code?\n\nfor i in range(2, 7, 2):\n    print(i, end=" ")',
      options: {
        A: '2 4 6 8',
        B: '2 4 6',
        C: '2 3 4 5 6',
        D: '4 6',
      },
      correct_answer: 'B',
      explanation: 'range(2, 7, 2) starts at 2, increments by 2, and stops before 7.',
      concept: 'Loops & Range',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following code?\n\ns = "Python"\nprint(s[::-1])',
      options: {
        A: 'nohtyP',
        B: 'Pto',
        C: 'Python',
        D: 'Error',
      },
      correct_answer: 'A',
      explanation: 'The slicing expression [::-1] reverses a sequence by traversing it backward.',
      concept: 'String Slicing',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the primary purpose of Django ORM?',
      options: {
        A: 'Compile Python into Java',
        B: 'Create CSS animations',
        C: 'Interact with databases using Python objects and query expressions',
        D: 'Manage browser cookies only',
      },
      correct_answer: 'C',
      explanation: 'Django ORM allows developers to define models and perform database operations using Python instead of writing SQL for every query.',
      concept: 'Django ORM',
      difficulty: 'intermediate',
    },
    {
      question: 'Which Django file commonly contains URL routing configurations for an application?',
      options: {
        A: 'urls.py',
        B: 'views.py',
        C: 'models.py',
        D: 'admin.py',
      },
      correct_answer: 'A',
      explanation: 'The urls.py file maps URL patterns to their corresponding view functions or classes.',
      concept: 'Django URL Routing',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following code?\n\ndef add(a, b=5):\n    return a + b\n\nprint(add(3))',
      options: {
        A: 'Error',
        B: '5',
        C: '3',
        D: '8',
      },
      correct_answer: 'D',
      explanation: 'Since b has a default value of 5, add(3) calculates 3 + 5 and returns 8.',
      concept: 'Default Arguments',
      difficulty: 'intermediate',
    },
    {
      question: 'Which Django component is responsible for handling HTTP requests and returning responses?',
      options: {
        A: 'Model',
        B: 'Template tag',
        C: 'View',
        D: 'Migration',
      },
      correct_answer: 'C',
      explanation: 'Django views process requests, interact with application logic, and return HTTP responses.',
      concept: 'Django MVT Architecture',
      difficulty: 'intermediate',
    },
    {
      question: 'What does the self parameter represent inside a Python instance method?',
      options: {
        A: 'The current object instance',
        B: 'The parent class',
        C: 'A global variable',
        D: 'A static method',
      },
      correct_answer: 'A',
      explanation: 'self refers to the current instance and provides access to its attributes and methods.',
      concept: 'Python Classes & Objects',
      difficulty: 'intermediate',
    },
    {
      question: 'Which command applies Django database migrations?',
      options: {
        A: 'python manage.py runserver',
        B: 'python manage.py createsuperuser',
        C: 'python manage.py makemigrations',
        D: 'python manage.py migrate',
      },
      correct_answer: 'D',
      explanation: 'The migrate command applies migration files to synchronize the database schema with Django models.',
      concept: 'Django Migrations',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following code?\n\nx = {1, 2, 2, 3}\nprint(len(x))',
      options: {
        A: '2',
        B: '3',
        C: '4',
        D: 'Error',
      },
      correct_answer: 'B',
      explanation: 'A Python set stores unique elements, so the duplicate value 2 is removed.',
      concept: 'Sets & Duplicate Removal',
      difficulty: 'intermediate',
    },
    // ADVANCED
    {
      question: 'What is the output of the following code?\n\nx = [1, 2, 3]\nprint(x * 2)',
      options: {
        A: 'Error',
        B: '[2, 4, 6]',
        C: '[1, 2, 3, 1, 2, 3]',
        D: '[1, 2, 3, 2]',
      },
      correct_answer: 'C',
      explanation: 'Multiplying a list by an integer repeats its elements rather than multiplying each element.',
      concept: 'List Operations',
      difficulty: 'advanced',
    },
    {
      question: 'What is the purpose of Python generators?',
      options: {
        A: 'Automatically create database tables',
        B: 'Produce values lazily using yield',
        C: 'Convert Python code into machine code',
        D: 'Store all results permanently in memory',
      },
      correct_answer: 'B',
      explanation: 'Generators yield values one at a time, allowing iteration without constructing the entire result collection in memory.',
      concept: 'Generators & Iterators',
      difficulty: 'advanced',
    },
    {
      question: 'What is the output of the following code?\n\ndef outer():\n    x = 10\n    def inner():\n        return x + 5\n    return inner()\n\nprint(outer())',
      options: {
        A: '15',
        B: 'Error',
        C: '10',
        D: '5',
      },
      correct_answer: 'A',
      explanation: 'The inner function accesses x from the enclosing function scope through Python lexical scoping.',
      concept: 'Closures & Scope',
      difficulty: 'advanced',
    },
    {
      question: 'What is the main purpose of Django middleware?',
      options: {
        A: 'Only create database tables',
        B: 'Process requests and responses globally during the request-response cycle',
        C: 'Replace Django models',
        D: 'Compile HTML templates into Python classes',
      },
      correct_answer: 'B',
      explanation: 'Middleware provides hooks for processing requests before views and responses after views.',
      concept: 'Django Middleware',
      difficulty: 'advanced',
    },
    {
      question: 'What is the N+1 query problem in Django ORM?',
      options: {
        A: 'Executing one query for a main collection and additional queries for each related object',
        B: 'Creating too many Django applications',
        C: 'A database connection failure',
        D: 'Using more than one database',
      },
      correct_answer: 'A',
      explanation: 'The N+1 problem occurs when related objects are fetched using separate queries repeatedly. select_related() and prefetch_related() can reduce unnecessary database queries.',
      concept: 'ORM Query Optimization',
      difficulty: 'advanced',
    },
    {
      question: 'What is the difference between select_related() and prefetch_related() in Django?',
      options: {
        A: 'prefetch_related() only works with integer fields',
        B: 'Both work only with many-to-many relationships',
        C: 'select_related() deletes related objects',
        D: 'select_related() uses SQL joins for single-valued relationships, while prefetch_related() performs separate queries and combines results in Python',
      },
      correct_answer: 'D',
      explanation: 'select_related() is generally used for ForeignKey and OneToOne relationships, while prefetch_related() handles collections such as ManyToMany and reverse relationships.',
      concept: 'Django Query Optimization',
      difficulty: 'advanced',
    },
    {
      question: 'What does the GIL (Global Interpreter Lock) do in standard CPython builds?',
      options: {
        A: 'Ensures only one thread at a time executes Python bytecode within an interpreter',
        B: 'Allows unlimited Python bytecode execution by threads simultaneously',
        C: 'Prevents all network requests',
        D: 'Automatically distributes tasks across CPU cores',
      },
      correct_answer: 'A',
      explanation: 'In traditional GIL-enabled CPython builds, the GIL restricts simultaneous Python bytecode execution by multiple threads within one interpreter. Free-threaded CPython builds are also available.',
      concept: 'Python Concurrency',
      difficulty: 'advanced',
    },
    {
      question: 'Which Python feature allows a function to retain access to variables from its enclosing scope?',
      options: {
        A: 'Multiple dispatch',
        B: 'Inheritance',
        C: 'Closure',
        D: 'Operator overloading',
      },
      correct_answer: 'C',
      explanation: 'A closure retains references to variables from its enclosing lexical scope even after the outer function has finished executing.',
      concept: 'Closures',
      difficulty: 'advanced',
    },
    {
      question: 'What is the purpose of transaction.atomic() in Django?',
      options: {
        A: 'Encrypt database passwords',
        B: 'Run database queries asynchronously',
        C: 'Automatically create database indexes',
        D: 'Ensure a group of database operations is committed together or rolled back on failure',
      },
      correct_answer: 'D',
      explanation: 'transaction.atomic() provides transaction boundaries so database operations can be treated as a single atomic unit.',
      concept: 'Database Transactions',
      difficulty: 'advanced',
    },
    {
      question: 'Which Django security feature helps protect forms against Cross-Site Request Forgery (CSRF)?',
      options: {
        A: 'makemigrations',
        B: 'csrf_token',
        C: 'admin.site',
        D: 'staticfiles',
      },
      correct_answer: 'B',
      explanation: 'Django provides CSRF protection through middleware and CSRF tokens, commonly included in POST forms using the csrf_token template tag.',
      concept: 'Django Security',
      difficulty: 'advanced',
    },
  ],

  'Basic AI': [
    // BASIC
    {
      question: 'What is Artificial Intelligence (AI)?',
      options: {
        A: 'A database management system',
        B: 'A type of computer hardware',
        C: 'A programming language',
        D: 'The ability of machines to perform tasks that typically require human intelligence',
      },
      correct_answer: 'D',
      explanation: 'AI refers to computer systems designed to perform tasks such as learning, reasoning, problem-solving, and understanding language.',
      concept: 'Introduction to AI',
      difficulty: 'basic',
    },
    {
      question: 'Which of the following is an example of Artificial Intelligence?',
      options: {
        A: 'A traditional light switch',
        B: 'A basic calculator',
        C: 'A voice assistant that understands spoken commands',
        D: 'A simple USB cable',
      },
      correct_answer: 'C',
      explanation: 'Voice assistants use AI techniques such as speech recognition and natural language processing to understand user commands.',
      concept: 'AI Applications',
      difficulty: 'basic',
    },
    {
      question: 'Which field enables computers to understand and process human language?',
      options: {
        A: 'Natural Language Processing',
        B: 'Operating Systems',
        C: 'Computer Networking',
        D: 'Database Administration',
      },
      correct_answer: 'A',
      explanation: 'Natural Language Processing (NLP) helps computers process, interpret, and generate human language.',
      concept: 'Natural Language Processing',
      difficulty: 'basic',
    },
    {
      question: 'Which of the following is a common application of AI in healthcare?',
      options: {
        A: 'Replacing all hospital equipment',
        B: 'Detecting patterns in medical images',
        C: 'Increasing screen brightness',
        D: 'Formatting documents',
      },
      correct_answer: 'B',
      explanation: 'AI systems can analyze medical images and help identify patterns that may indicate diseases.',
      concept: 'AI in Healthcare',
      difficulty: 'basic',
    },
    {
      question: 'What is the main goal of an expert system?',
      options: {
        A: 'Store music files',
        B: 'Design computer processors',
        C: 'Manage internet connections',
        D: 'Solve problems using knowledge and rules from a specific domain',
      },
      correct_answer: 'D',
      explanation: 'Expert systems use stored domain knowledge and inference rules to provide decisions or recommendations.',
      concept: 'Expert Systems',
      difficulty: 'basic',
    },
    {
      question: 'Which AI technique is commonly used to recognize objects in images?',
      options: {
        A: 'Cloud Storage',
        B: 'Data Encryption',
        C: 'Computer Vision',
        D: 'File Compression',
      },
      correct_answer: 'C',
      explanation: 'Computer Vision enables machines to analyze and interpret visual information such as images and videos.',
      concept: 'Computer Vision',
      difficulty: 'basic',
    },
    {
      question: 'What does an AI chatbot primarily do?',
      options: {
        A: 'Interact with users through conversations',
        B: 'Create operating systems',
        C: 'Repair computer hardware',
        D: 'Only store files',
      },
      correct_answer: 'A',
      explanation: 'An AI chatbot processes user messages and generates responses to support conversational interaction.',
      concept: 'Conversational AI',
      difficulty: 'basic',
    },
    {
      question: 'Which of the following is a major branch of Artificial Intelligence?',
      options: {
        A: 'Word Processing',
        B: 'Machine Learning',
        C: 'Computer Assembly',
        D: 'Disk Formatting',
      },
      correct_answer: 'B',
      explanation: 'Machine Learning is a branch of AI that enables systems to learn patterns from data.',
      concept: 'Branches of AI',
      difficulty: 'basic',
    },
    {
      question: 'What is the purpose of a search algorithm in AI?',
      options: {
        A: 'Find a path or solution among possible alternatives',
        B: 'Delete unnecessary hardware',
        C: 'Increase monitor resolution',
        D: 'Convert images into audio',
      },
      correct_answer: 'A',
      explanation: 'AI search algorithms explore possible states or paths to find a solution to a problem.',
      concept: 'AI Search',
      difficulty: 'basic',
    },
    {
      question: 'Which of the following is an example of a recommendation system?',
      options: {
        A: 'A computer power supply',
        B: 'A basic text editor',
        C: 'A file renaming tool',
        D: 'A system suggesting movies based on viewing history',
      },
      correct_answer: 'D',
      explanation: 'Recommendation systems analyze user preferences and behavior to suggest relevant products, movies, or content.',
      concept: 'Recommendation Systems',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'Which AI approach uses predefined rules such as IF-THEN statements?',
      options: {
        A: 'Rule-Based System',
        B: 'Unsupervised Learning',
        C: 'Deep Learning',
        D: 'Reinforcement Learning',
      },
      correct_answer: 'A',
      explanation: 'Rule-based systems make decisions using explicitly defined rules, often written as IF-THEN conditions.',
      concept: 'Rule-Based AI',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the main difference between AI and traditional programming?',
      options: {
        A: 'AI never uses algorithms',
        B: 'There is no difference',
        C: 'Traditional programming does not use code',
        D: 'AI systems can use data and learned patterns to make predictions, while traditional programs usually follow explicitly coded instructions',
      },
      correct_answer: 'D',
      explanation: 'Traditional programs generally execute explicitly programmed logic, while many AI systems learn patterns from data to make predictions or decisions.',
      concept: 'AI vs Traditional Programming',
      difficulty: 'intermediate',
    },
    {
      question: 'In AI, what is an agent?',
      options: {
        A: 'A database table',
        B: 'A computer storage device',
        C: 'A program that perceives its environment and takes actions',
        D: 'A programming syntax error',
      },
      correct_answer: 'C',
      explanation: 'An intelligent agent observes its environment through sensors or inputs and acts to achieve a goal.',
      concept: 'Intelligent Agents',
      difficulty: 'intermediate',
    },
    {
      question: 'Which search algorithm uses a queue and explores nodes level by level?',
      options: {
        A: 'Depth-First Search',
        B: 'Hill Climbing',
        C: 'Greedy Search',
        D: 'Breadth-First Search',
      },
      correct_answer: 'D',
      explanation: 'Breadth-First Search uses a FIFO queue and explores all nodes at the current depth before moving deeper.',
      concept: 'Search Algorithms',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the purpose of a heuristic function in AI search?',
      options: {
        A: 'Store all training data',
        B: 'Estimate the cost or distance from a current state to a goal',
        C: 'Encrypt the search results',
        D: 'Remove all possible solutions',
      },
      correct_answer: 'B',
      explanation: 'A heuristic function estimates how close a state is to the goal and helps guide informed search algorithms.',
      concept: 'Heuristic Search',
      difficulty: 'intermediate',
    },
    {
      question: 'Which component of an expert system stores domain-specific facts and rules?',
      options: {
        A: 'Operating System',
        B: 'Compiler',
        C: 'Knowledge Base',
        D: 'User Interface',
      },
      correct_answer: 'C',
      explanation: 'The knowledge base stores facts, rules, and domain knowledge used by the expert system.',
      concept: 'Expert Systems Architecture',
      difficulty: 'intermediate',
    },
    {
      question: 'What does a confusion matrix help evaluate?',
      options: {
        A: 'The speed of a computer fan',
        B: 'The performance of a classification model',
        C: 'The size of a database',
        D: 'The quality of a network cable',
      },
      correct_answer: 'B',
      explanation: 'A confusion matrix compares predicted classes with actual classes using values such as true positives and false negatives.',
      concept: 'AI Model Evaluation',
      difficulty: 'intermediate',
    },
    {
      question: 'Which AI concept allows a system to improve its actions using rewards and penalties?',
      options: {
        A: 'Reinforcement Learning',
        B: 'Supervised Learning',
        C: 'Static Programming',
        D: 'Data Normalization',
      },
      correct_answer: 'A',
      explanation: 'Reinforcement Learning trains an agent through interaction with an environment and feedback in the form of rewards or penalties.',
      concept: 'Reinforcement Learning',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the purpose of tokenization in Natural Language Processing?',
      options: {
        A: 'Convert text into images',
        B: 'Split text into smaller units such as words or subwords',
        C: 'Compress computer memory',
        D: 'Delete all punctuation permanently',
      },
      correct_answer: 'B',
      explanation: 'Tokenization divides text into smaller units called tokens, which can then be processed by NLP systems.',
      concept: 'NLP Preprocessing',
      difficulty: 'intermediate',
    },
    {
      question: 'Which problem occurs when an AI model performs well on training data but poorly on unseen data?',
      options: {
        A: 'Overfitting',
        B: 'Normalization',
        C: 'Tokenization',
        D: 'Underfitting',
      },
      correct_answer: 'A',
      explanation: 'Overfitting occurs when a model learns training-specific patterns, including noise, and fails to generalize well to new data.',
      concept: 'Model Generalization',
      difficulty: 'intermediate',
    },
    // ADVANCED
    {
      question: 'Which search algorithm is complete and optimal when all step costs are equal and positive?',
      options: {
        A: 'Hill Climbing',
        B: 'Breadth-First Search',
        C: 'Greedy Best-First Search',
        D: 'Depth-First Search',
      },
      correct_answer: 'B',
      explanation: 'Breadth-First Search finds the shallowest goal. With equal positive step costs, the shallowest solution is also the least-cost solution.',
      concept: 'Search Properties',
      difficulty: 'advanced',
    },
    {
      question: 'In the A* search algorithm, what does the evaluation function f(n) represent?',
      options: {
        A: 'The actual cost so far plus the estimated remaining cost',
        B: 'Only the heuristic estimate',
        C: 'Only the cost from the start node',
        D: 'The total number of nodes in the graph',
      },
      correct_answer: 'A',
      explanation: 'A* uses f(n) = g(n) + h(n), where g(n) is the path cost so far and h(n) estimates the remaining cost.',
      concept: 'A* Search Algorithm',
      difficulty: 'advanced',
    },
    {
      question: 'What is the primary purpose of the minimax algorithm in game-playing AI?',
      options: {
        A: 'Sort game objects alphabetically',
        B: 'Generate random moves only',
        C: 'Choose an optimal move assuming both players play optimally',
        D: 'Find the shortest database query',
      },
      correct_answer: 'C',
      explanation: 'Minimax evaluates possible game states by maximizing the current players outcome while assuming the opponent minimizes it.',
      concept: 'Game-Playing AI',
      difficulty: 'advanced',
    },
    {
      question: 'What is the purpose of alpha-beta pruning in minimax search?',
      options: {
        A: 'Randomly select a game move',
        B: 'Increase the depth of every search tree automatically',
        C: 'Replace the evaluation function',
        D: 'Remove branches that cannot affect the final minimax decision',
      },
      correct_answer: 'D',
      explanation: 'Alpha-beta pruning skips branches that cannot influence the final decision, reducing the number of nodes evaluated.',
      concept: 'Alpha-Beta Pruning',
      difficulty: 'advanced',
    },
    {
      question: 'Which statement about a consistent heuristic in A* search is correct?',
      options: {
        A: 'It must always be equal to zero',
        B: 'It satisfies h(n) <= c(n,n\') + h(n\') for every edge',
        C: 'It ignores the goal state',
        D: 'It always overestimates the remaining cost',
      },
      correct_answer: 'B',
      explanation: 'A consistent heuristic satisfies the triangle inequality across each edge and is also called a monotonic heuristic.',
      concept: 'Heuristic Consistency',
      difficulty: 'advanced',
    },
    {
      question: 'What is the main limitation of a purely rule-based AI system?',
      options: {
        A: 'It may struggle with situations not covered by its predefined rules',
        B: 'It cannot execute conditional statements',
        C: 'It always requires neural networks',
        D: 'It cannot store facts',
      },
      correct_answer: 'A',
      explanation: 'Rule-based systems depend on manually specified knowledge and may fail when they encounter cases outside their defined rules.',
      concept: 'Limitations of Rule-Based AI',
      difficulty: 'advanced',
    },
    {
      question: 'In Bayesian reasoning, what does P(A|B) represent?',
      options: {
        A: 'Probability of A multiplied by B in every case',
        B: 'Probability of A and B being impossible',
        C: 'Probability of A given that B has occurred',
        D: 'Probability of B given that A is false',
      },
      correct_answer: 'C',
      explanation: 'P(A|B) is the conditional probability of event A occurring given that event B has occurred.',
      concept: 'Bayesian Reasoning',
      difficulty: 'advanced',
    },
    {
      question: 'Which technique is commonly used to reduce the number of explored states in a large search space by using domain knowledge?',
      options: {
        A: 'Linear File Reading',
        B: 'Heuristic Search',
        C: 'Random Formatting',
        D: 'Data Encryption',
      },
      correct_answer: 'B',
      explanation: 'Heuristic search uses problem-specific estimates to prioritize promising states and avoid exploring less useful alternatives.',
      concept: 'Heuristic Optimization',
      difficulty: 'advanced',
    },
    {
      question: 'What is the main purpose of an ontology in knowledge representation?',
      options: {
        A: 'Replace all programming languages',
        B: 'Compress image files',
        C: 'Define concepts, relationships, and properties within a domain',
        D: 'Increase CPU clock speed',
      },
      correct_answer: 'C',
      explanation: 'An ontology formally represents domain concepts and the relationships between them, helping systems share and reason about knowledge.',
      concept: 'Knowledge Representation',
      difficulty: 'advanced',
    },
    {
      question: 'What does explainable AI (XAI) primarily aim to achieve?',
      options: {
        A: 'Guarantee that every prediction is correct',
        B: 'Remove the need for training data',
        C: 'Make AI models impossible to inspect',
        D: 'Make AI decisions and predictions more understandable to humans',
      },
      correct_answer: 'D',
      explanation: 'Explainable AI develops methods to help people understand why an AI system produced a particular prediction or decision.',
      concept: 'Explainable AI',
      difficulty: 'advanced',
    },
  ],

  'Machine Learning': [
    // BASIC
    {
      question: 'What is Machine Learning?',
      options: {
        A: 'A database language',
        B: 'A branch of AI that enables systems to learn patterns from data',
        C: 'A computer hardware component',
        D: 'A method of manually writing every possible rule',
      },
      correct_answer: 'B',
      explanation: 'Machine Learning allows computers to learn from data and make predictions or decisions without explicitly programming every rule.',
      concept: 'Introduction to Machine Learning',
      difficulty: 'basic',
    },
    {
      question: 'Which of the following is an example of supervised learning?',
      options: {
        A: 'Randomly selecting data points',
        B: 'Finding patterns without target values',
        C: 'Predicting house prices using labeled training data',
        D: 'Grouping customers without predefined labels',
      },
      correct_answer: 'C',
      explanation: 'Supervised learning uses labeled examples containing inputs and their correct target outputs.',
      concept: 'Supervised Learning',
      difficulty: 'basic',
    },
    {
      question: 'Which learning approach works with data that has no predefined labels?',
      options: {
        A: 'Unsupervised Learning',
        B: 'Reinforcement Learning',
        C: 'Supervised Learning',
        D: 'Rule-Based Learning',
      },
      correct_answer: 'A',
      explanation: 'Unsupervised learning discovers patterns, structures, or groups in unlabeled data.',
      concept: 'Unsupervised Learning',
      difficulty: 'basic',
    },
    {
      question: 'Which of the following is commonly used for classification?',
      options: {
        A: 'K-Means Clustering',
        B: 'Logistic Regression',
        C: 'Linear Regression',
        D: 'Principal Component Analysis',
      },
      correct_answer: 'B',
      explanation: 'Logistic Regression is commonly used for classification tasks such as predicting whether an email is spam.',
      concept: 'Classification Algorithms',
      difficulty: 'basic',
    },
    {
      question: 'Which algorithm is commonly used for clustering?',
      options: {
        A: 'Linear Regression',
        B: 'Logistic Regression',
        C: 'Decision Tree Regression',
        D: 'K-Means',
      },
      correct_answer: 'D',
      explanation: 'K-Means groups data points into clusters based on their similarity and distance from cluster centroids.',
      concept: 'Clustering',
      difficulty: 'basic',
    },
    {
      question: 'What is the purpose of a training dataset?',
      options: {
        A: 'To store application passwords',
        B: 'To evaluate the final model only',
        C: 'To teach the model patterns from examples',
        D: 'To remove all input features',
      },
      correct_answer: 'C',
      explanation: 'The training dataset is used by a learning algorithm to estimate model parameters and identify patterns.',
      concept: 'Training Data',
      difficulty: 'basic',
    },
    {
      question: 'What is the purpose of a test dataset?',
      options: {
        A: 'To replace the training dataset',
        B: 'To evaluate model performance on unseen data',
        C: 'To increase the number of features',
        D: 'To train the model repeatedly',
      },
      correct_answer: 'B',
      explanation: 'The test dataset provides an independent evaluation of how well the trained model generalizes to unseen examples.',
      concept: 'Model Testing',
      difficulty: 'basic',
    },
    {
      question: 'Which metric measures the proportion of correct predictions among all predictions?',
      options: {
        A: 'Accuracy',
        B: 'Mean Squared Error',
        C: 'Recall',
        D: 'Precision',
      },
      correct_answer: 'A',
      explanation: 'Accuracy is calculated as the number of correct predictions divided by the total number of predictions.',
      concept: 'Evaluation Metrics',
      difficulty: 'basic',
    },
    {
      question: 'Which algorithm predicts a continuous numerical value?',
      options: {
        A: 'K-Means',
        B: 'Apriori',
        C: 'DBSCAN',
        D: 'Linear Regression',
      },
      correct_answer: 'D',
      explanation: 'Linear Regression models relationships between variables to predict continuous numerical values.',
      concept: 'Regression',
      difficulty: 'basic',
    },
    {
      question: 'What is overfitting in Machine Learning?',
      options: {
        A: 'The model learns training data too closely and performs poorly on unseen data',
        B: 'The model has no training data',
        C: 'The model always predicts the same value',
        D: 'The model performs poorly on both training and testing data',
      },
      correct_answer: 'A',
      explanation: 'Overfitting occurs when a model captures noise or specific details in training data instead of learning patterns that generalize.',
      concept: 'Overfitting',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What is the main purpose of feature scaling?',
      options: {
        A: 'Bring numerical features to comparable scales',
        B: 'Remove all rows from a dataset',
        C: 'Convert every feature into a string',
        D: 'Increase the number of target labels',
      },
      correct_answer: 'A',
      explanation: 'Feature scaling prevents variables with large numerical ranges from dominating algorithms that are sensitive to feature magnitudes.',
      concept: 'Feature Scaling',
      difficulty: 'intermediate',
    },
    {
      question: 'Which scaling technique transforms data to have a mean of 0 and a standard deviation of 1?',
      options: {
        A: 'Min-Max Scaling',
        B: 'Standardization',
        C: 'One-Hot Encoding',
        D: 'Label Encoding',
      },
      correct_answer: 'B',
      explanation: 'Standardization transforms values using z = (x - mean) / standard deviation.',
      concept: 'Standardization',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the purpose of cross-validation?',
      options: {
        A: 'Convert regression into clustering',
        B: 'Increase the number of target classes',
        C: 'Delete the testing dataset',
        D: 'Evaluate model stability across different data splits',
      },
      correct_answer: 'D',
      explanation: 'Cross-validation evaluates a model across multiple train-validation splits to estimate how well it may generalize.',
      concept: 'Cross-Validation',
      difficulty: 'intermediate',
    },
    {
      question: 'Which algorithm is based on the idea that similar data points are usually close to each other?',
      options: {
        A: 'Apriori',
        B: 'Linear Regression',
        C: 'K-Nearest Neighbors',
        D: 'Naive Bayes',
      },
      correct_answer: 'C',
      explanation: 'KNN predicts a class or value using the nearest training examples according to a distance measure.',
      concept: 'K-Nearest Neighbors',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the main purpose of regularization?',
      options: {
        A: 'Penalize overly complex models to reduce overfitting',
        B: 'Remove the target variable',
        C: 'Increase model complexity without limits',
        D: 'Replace training data with test data',
      },
      correct_answer: 'A',
      explanation: 'Regularization adds a penalty to the learning objective to discourage unnecessarily large model parameters or complexity.',
      concept: 'Regularization',
      difficulty: 'intermediate',
    },
    {
      question: 'Which technique is commonly used to convert categorical variables into binary indicator columns?',
      options: {
        A: 'PCA',
        B: 'Normalization',
        C: 'One-Hot Encoding',
        D: 'Standardization',
      },
      correct_answer: 'C',
      explanation: 'One-Hot Encoding creates separate binary columns for categories, representing whether each category is present.',
      concept: 'Categorical Encoding',
      difficulty: 'intermediate',
    },
    {
      question: 'What does a high recall score indicate?',
      options: {
        A: 'The model has zero false positives',
        B: 'Most actual positive cases are correctly identified',
        C: 'Most predicted positive cases are correct',
        D: 'The model has perfect accuracy in every class',
      },
      correct_answer: 'B',
      explanation: 'Recall = TP / (TP + FN). High recall means the model identifies a large proportion of actual positive cases.',
      concept: 'Precision & Recall',
      difficulty: 'intermediate',
    },
    {
      question: 'Which algorithm combines multiple decision trees using bootstrap samples and random feature selection?',
      options: {
        A: 'Linear Regression',
        B: 'K-Means',
        C: 'Random Forest',
        D: 'Naive Bayes',
      },
      correct_answer: 'C',
      explanation: 'Random Forest is an ensemble algorithm that combines predictions from multiple decision trees trained with randomness in data sampling and feature selection.',
      concept: 'Random Forest',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the purpose of a validation dataset?',
      options: {
        A: 'Store only final predictions',
        B: 'Replace all training examples',
        C: 'Generate new hardware resources',
        D: 'Tune model settings and compare candidate models',
      },
      correct_answer: 'D',
      explanation: 'Validation data helps select hyperparameters and compare models without using the final test dataset for repeated tuning.',
      concept: 'Dataset Splitting',
      difficulty: 'intermediate',
    },
    {
      question: 'Which problem is commonly associated with highly imbalanced classification datasets?',
      options: {
        A: 'All features become identical',
        B: 'Accuracy may look high even when the minority class is predicted poorly',
        C: 'The dataset automatically becomes unlabeled',
        D: 'The model cannot read numerical values',
      },
      correct_answer: 'B',
      explanation: 'When one class dominates, a model can achieve high accuracy by mostly predicting that class while missing minority-class examples.',
      concept: 'Imbalanced Data',
      difficulty: 'intermediate',
    },
    // ADVANCED
    {
      question: 'In gradient descent, what happens when the learning rate is excessively high?',
      options: {
        A: 'The gradient automatically becomes zero',
        B: 'Updates may overshoot the minimum and fail to converge',
        C: 'The training dataset becomes larger',
        D: 'The model always reaches the global minimum immediately',
      },
      correct_answer: 'B',
      explanation: 'An excessively high learning rate can cause unstable parameter updates, oscillation, or divergence.',
      concept: 'Gradient Descent',
      difficulty: 'advanced',
    },
    {
      question: 'What is the main difference between L1 and L2 regularization?',
      options: {
        A: 'There is no mathematical difference',
        B: 'L1 increases all weights while L2 removes all weights',
        C: 'L1 is only for classification and L2 is only for clustering',
        D: 'L1 uses absolute parameter values, while L2 uses squared parameter values',
      },
      correct_answer: 'D',
      explanation: 'L1 adds a penalty based on the sum of absolute coefficients and can drive some coefficients to zero. L2 penalizes squared coefficients and generally shrinks them.',
      concept: 'L1 & L2 Regularization',
      difficulty: 'advanced',
    },
    {
      question: 'Which evaluation metric is especially useful when both precision and recall matter?',
      options: {
        A: 'R-squared',
        B: 'Adjusted R-squared',
        C: 'F1-score',
        D: 'Mean Absolute Error',
      },
      correct_answer: 'C',
      explanation: 'The F1-score is the harmonic mean of precision and recall, balancing both metrics in a single value.',
      concept: 'F1-score',
      difficulty: 'advanced',
    },
    {
      question: 'What is data leakage in Machine Learning?',
      options: {
        A: 'Removing duplicate rows from training data',
        B: 'Losing a dataset because of a hardware failure',
        C: 'Splitting a dataset into training and testing sets',
        D: 'Using information during training that would not legitimately be available at prediction time',
      },
      correct_answer: 'D',
      explanation: 'Data leakage occurs when information from outside the legitimate training process influences model fitting or evaluation, producing overly optimistic results.',
      concept: 'Data Leakage',
      difficulty: 'advanced',
    },
    {
      question: 'What is the main objective of Principal Component Analysis (PCA)?',
      options: {
        A: 'Increase the number of target classes',
        B: 'Convert all numerical values into text',
        C: 'Reduce dimensionality while retaining as much variance as possible',
        D: 'Perform only binary classification',
      },
      correct_answer: 'C',
      explanation: 'PCA transforms correlated features into a smaller set of orthogonal principal components that capture as much data variance as possible.',
      concept: 'Dimensionality Reduction',
      difficulty: 'advanced',
    },
    {
      question: 'In a decision tree, what does information gain measure?',
      options: {
        A: 'The number of missing rows',
        B: 'The learning rate of gradient descent',
        C: 'The total number of model parameters',
        D: 'The reduction in uncertainty or entropy after a split',
      },
      correct_answer: 'D',
      explanation: 'Information gain measures how much a split reduces entropy in the target labels, helping select useful features for splitting.',
      concept: 'Decision Trees',
      difficulty: 'advanced',
    },
    {
      question: 'Why is a kernel function used in Support Vector Machines?',
      options: {
        A: 'To remove all support vectors',
        B: 'To increase the number of training labels',
        C: 'To handle nonlinear relationships by implicitly computing similarities in a higher-dimensional feature space',
        D: 'To convert regression into clustering',
      },
      correct_answer: 'C',
      explanation: 'The kernel trick allows an SVM to model nonlinear decision boundaries without explicitly computing every higher-dimensional feature representation.',
      concept: 'Support Vector Machines',
      difficulty: 'advanced',
    },
    {
      question: 'What is the bias-variance trade-off?',
      options: {
        A: 'Balancing errors caused by overly simple assumptions and sensitivity to training data',
        B: 'Increasing both training and testing errors intentionally',
        C: 'Choosing between SQL and NoSQL',
        D: 'Balancing CPU usage and memory usage only',
      },
      correct_answer: 'A',
      explanation: 'High bias often indicates underfitting, while high variance often indicates overfitting. Model selection aims to balance these sources of error.',
      concept: 'Bias-Variance Trade-off',
      difficulty: 'advanced',
    },
    {
      question: 'Which method is commonly used to address class imbalance by creating synthetic minority-class examples?',
      options: {
        A: 'Min-Max Scaling',
        B: 'SMOTE',
        C: 'K-Means',
        D: 'PCA',
      },
      correct_answer: 'B',
      explanation: 'SMOTE generates synthetic minority-class examples by interpolating between existing minority-class samples. It should be applied only to training data.',
      concept: 'Imbalanced Learning',
      difficulty: 'advanced',
    },
    {
      question: 'Why should preprocessing such as scaling be fitted only on training data before evaluating on a test set?',
      options: {
        A: 'To prevent information from the test set leaking into model training',
        B: 'To make the test set larger',
        C: 'To remove the need for validation',
        D: 'To guarantee 100% accuracy',
      },
      correct_answer: 'A',
      explanation: 'Fit preprocessing transformations on training data and apply the learned transformation to validation and test data to avoid data leakage.',
      concept: 'ML Pipeline & Data Leakage',
      difficulty: 'advanced',
    },
  ],

  'Advanced AI': [
    // BASIC
    {
      question: 'What is Generative AI?',
      options: {
        A: 'AI that manages computer hardware',
        B: 'AI that only stores existing data',
        C: 'AI that only performs calculations',
        D: 'AI that generates new content such as text, images, or code',
      },
      correct_answer: 'D',
      explanation: 'Generative AI learns patterns from training data and uses them to create new content.',
      concept: 'Generative AI',
      difficulty: 'basic',
    },
    {
      question: 'What does LLM stand for?',
      options: {
        A: 'Logical Learning Machine',
        B: 'Linear Language Method',
        C: 'Large Language Model',
        D: 'Large Learning Memory',
      },
      correct_answer: 'C',
      explanation: 'An LLM is a Large Language Model trained on large amounts of text to understand and generate language.',
      concept: 'Large Language Models',
      difficulty: 'basic',
    },
    {
      question: 'Which architecture is widely used in modern LLMs?',
      options: {
        A: 'Transformer',
        B: 'Relational Database',
        C: 'Binary Search Tree',
        D: 'Operating System Kernel',
      },
      correct_answer: 'A',
      explanation: 'The Transformer architecture uses attention mechanisms to process relationships between tokens.',
      concept: 'Transformer Architecture',
      difficulty: 'basic',
    },
    {
      question: 'What is a prompt in Generative AI?',
      options: {
        A: 'A hardware instruction',
        B: 'A programming compiler',
        C: 'An input or instruction given to an AI model',
        D: 'A database backup',
      },
      correct_answer: 'C',
      explanation: 'A prompt provides the instructions, context, or input that guides an AI model in generating a response.',
      concept: 'Prompt Engineering',
      difficulty: 'basic',
    },
    {
      question: 'What is hallucination in Generative AI?',
      options: {
        A: 'When a model stores too much data',
        B: 'When an AI generates incorrect or fabricated information confidently',
        C: 'When an AI system shuts down',
        D: 'When a computer loses internet connectivity',
      },
      correct_answer: 'B',
      explanation: 'An AI hallucination is generated content that may sound convincing but is inaccurate, unsupported, or fabricated.',
      concept: 'AI Hallucination',
      difficulty: 'basic',
    },
    {
      question: 'What does NLP stand for?',
      options: {
        A: 'Natural Linear Prediction',
        B: 'Neural Logic Programming',
        C: 'Natural Language Processing',
        D: 'Network Learning Protocol',
      },
      correct_answer: 'C',
      explanation: 'Natural Language Processing is the AI field focused on understanding, processing, and generating human language.',
      concept: 'Natural Language Processing',
      difficulty: 'basic',
    },
    {
      question: 'What is the primary purpose of an AI agent?',
      options: {
        A: 'Store images without processing them',
        B: 'Perceive information, make decisions, and perform actions toward a goal',
        C: 'Only display static information',
        D: 'Replace all computer networks',
      },
      correct_answer: 'B',
      explanation: 'An AI agent can observe its environment, reason about a task, and take actions to achieve an objective.',
      concept: 'AI Agents',
      difficulty: 'basic',
    },
    {
      question: 'What does RAG stand for in Generative AI?',
      options: {
        A: 'Recursive Algorithm Generator',
        B: 'Reasoning and Graphics',
        C: 'Random AI Generation',
        D: 'Retrieval-Augmented Generation',
      },
      correct_answer: 'D',
      explanation: 'RAG retrieves relevant external information and provides it as context to a generative model before it generates an answer.',
      concept: 'Retrieval-Augmented Generation',
      difficulty: 'basic',
    },
    {
      question: 'What is a multimodal AI model?',
      options: {
        A: 'A model that can process or generate multiple types of data, such as text, images, and audio',
        B: 'A model that uses multiple CPUs only',
        C: 'A model that cannot process language',
        D: 'A model that works with only numerical data',
      },
      correct_answer: 'A',
      explanation: 'Multimodal models work across different data modalities, such as text, images, audio, and video.',
      concept: 'Multimodal AI',
      difficulty: 'basic',
    },
    {
      question: 'What is the main purpose of prompt engineering?',
      options: {
        A: 'Increase internet bandwidth',
        B: 'Structure instructions to obtain more useful and relevant AI outputs',
        C: 'Design computer processors',
        D: 'Remove the need for model training',
      },
      correct_answer: 'B',
      explanation: 'Prompt engineering involves designing clear instructions and context to guide an AI model toward the desired output.',
      concept: 'Prompt Engineering',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What is the role of the attention mechanism in Transformers?',
      options: {
        A: 'It converts text directly into database tables',
        B: 'It assigns importance to different tokens when processing context',
        C: 'It only reduces image resolution',
        D: 'It permanently deletes input tokens',
      },
      correct_answer: 'B',
      explanation: 'Attention allows a model to weigh relationships between tokens and focus on relevant context when computing representations.',
      concept: 'Attention Mechanism',
      difficulty: 'intermediate',
    },
    {
      question: 'What is tokenization in an LLM?',
      options: {
        A: 'Deleting repeated paragraphs',
        B: 'Converting every sentence into an image',
        C: 'Encrypting the model weights',
        D: 'Converting text into smaller units called tokens',
      },
      correct_answer: 'D',
      explanation: 'Tokenization converts text into tokens, which may represent words, subwords, or characters depending on the tokenizer.',
      concept: 'LLM Tokenization',
      difficulty: 'intermediate',
    },
    {
      question: 'What does the temperature parameter control during text generation?',
      options: {
        A: 'The size of the training dataset',
        B: 'The physical temperature of the server',
        C: 'The randomness of token selection',
        D: 'The number of model layers',
      },
      correct_answer: 'C',
      explanation: 'Higher temperature generally makes token selection more varied, while lower temperature makes outputs more predictable.',
      concept: 'LLM Sampling',
      difficulty: 'intermediate',
    },
    {
      question: 'What is fine-tuning in Generative AI?',
      options: {
        A: 'Training an already pretrained model further on a specific dataset or task',
        B: 'Compressing the model into a text file',
        C: 'Deleting all pretrained model weights',
        D: 'Only changing the prompt wording',
      },
      correct_answer: 'A',
      explanation: 'Fine-tuning adapts a pretrained model by training it further on task-specific or domain-specific examples.',
      concept: 'Model Fine-Tuning',
      difficulty: 'intermediate',
    },
    {
      question: 'What is an embedding in an AI system?',
      options: {
        A: 'A hardware connection',
        B: 'A programming syntax error',
        C: 'A numerical vector representing data such as text or images',
        D: 'A database password',
      },
      correct_answer: 'C',
      explanation: 'Embeddings represent data as numerical vectors so that semantic or structural similarities can be measured.',
      concept: 'Vector Embeddings',
      difficulty: 'intermediate',
    },
    {
      question: 'Which similarity measure is commonly used to compare embedding vectors?',
      options: {
        A: 'Merge Sort',
        B: 'Cosine Similarity',
        C: 'Bubble Sort',
        D: 'Binary Search',
      },
      correct_answer: 'B',
      explanation: 'Cosine similarity measures the cosine of the angle between two vectors and is commonly used for semantic similarity searches.',
      concept: 'Vector Similarity',
      difficulty: 'intermediate',
    },
    {
      question: 'Why is a vector database useful in a RAG system?',
      options: {
        A: 'It replaces the language model',
        B: 'It manages operating system processes',
        C: 'It compiles Python code',
        D: 'It stores and retrieves vectors based on similarity',
      },
      correct_answer: 'D',
      explanation: 'Vector databases support similarity-based retrieval of embeddings, helping a RAG system find relevant information.',
      concept: 'Vector Databases',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the context window of an LLM?',
      options: {
        A: 'The physical size of the model screen',
        B: 'The number of users logged into a system',
        C: 'The maximum amount of input and conversation context the model can process in one request',
        D: 'The time taken to install the model',
      },
      correct_answer: 'C',
      explanation: 'A context window defines how many tokens a model can consider in a single processing context, including input and generated content.',
      concept: 'LLM Context Window',
      difficulty: 'intermediate',
    },
    {
      question: 'What is prompt injection?',
      options: {
        A: 'A technique for compressing images',
        B: 'A database indexing algorithm',
        C: 'A method of increasing RAM',
        D: 'An attack that attempts to manipulate an AI system through malicious instructions in its input or retrieved content',
      },
      correct_answer: 'D',
      explanation: 'Prompt injection attempts to override or manipulate an AI systems intended instructions through untrusted input.',
      concept: 'AI Security',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the purpose of a system prompt?',
      options: {
        A: 'Define the model behavior, role, and high-level instructions',
        B: 'Store user passwords',
        C: 'Increase the computer processor speed',
        D: 'Train the model from scratch for every request',
      },
      correct_answer: 'A',
      explanation: 'A system prompt provides high-level instructions that guide the models behavior and response constraints.',
      concept: 'System Prompts',
      difficulty: 'intermediate',
    },
    // ADVANCED
    {
      question: 'In a Transformer, why is positional encoding used?',
      options: {
        A: 'To replace token embeddings with random values',
        B: 'To encrypt all input tokens',
        C: 'To provide information about token positions and sequence order',
        D: 'To remove attention calculations',
      },
      correct_answer: 'C',
      explanation: 'Self-attention alone does not inherently encode sequence order. Positional information helps the model distinguish token positions.',
      concept: 'Positional Encoding',
      difficulty: 'advanced',
    },
    {
      question: 'What is the main purpose of Retrieval-Augmented Generation?',
      options: {
        A: 'Ground generated responses in relevant retrieved external information',
        B: 'Increase the model vocabulary automatically',
        C: 'Remove all external knowledge sources',
        D: 'Eliminate the need for language models',
      },
      correct_answer: 'A',
      explanation: 'RAG retrieves relevant documents or data and supplies them to the model as context, helping improve grounding and access to updated information.',
      concept: 'RAG Architecture',
      difficulty: 'advanced',
    },
    {
      question: 'What is the main advantage of LoRA fine-tuning?',
      options: {
        A: 'It updates every model parameter in every training step',
        B: 'It converts an LLM into a relational database',
        C: 'It removes the need for training examples',
        D: 'It adapts a model using a small number of trainable low-rank parameters',
      },
      correct_answer: 'D',
      explanation: 'Low-Rank Adaptation introduces trainable low-rank matrices while keeping most pretrained model weights frozen, reducing fine-tuning cost.',
      concept: 'Parameter-Efficient Fine-Tuning',
      difficulty: 'advanced',
    },
    {
      question: 'What is quantization in large language models?',
      options: {
        A: 'Representing model weights or activations with lower numerical precision',
        B: 'Converting prompts into programming languages',
        C: 'Adding more training documents',
        D: 'Increasing every model weight to maximum precision',
      },
      correct_answer: 'A',
      explanation: 'Quantization uses lower-precision numerical representations to reduce model memory requirements and may improve inference efficiency.',
      concept: 'Model Quantization',
      difficulty: 'advanced',
    },
    {
      question: 'What is the purpose of beam search in text generation?',
      options: {
        A: 'Train a model using reinforcement learning only',
        B: 'Delete all low-frequency words from the vocabulary',
        C: 'Generate tokens without using probabilities',
        D: 'Explore multiple candidate sequences and retain the most promising ones',
      },
      correct_answer: 'D',
      explanation: 'Beam search maintains a fixed number of promising partial sequences and expands them to find high-scoring output sequences.',
      concept: 'Decoding Strategies',
      difficulty: 'advanced',
    },
    {
      question: 'What is the main purpose of RLHF?',
      options: {
        A: 'Replace all training data with random text',
        B: 'Increase the number of GPU cores',
        C: 'Align model behavior with human preferences using reinforcement learning techniques',
        D: 'Remove the model tokenizer',
      },
      correct_answer: 'C',
      explanation: 'Reinforcement Learning from Human Feedback uses human preference information to guide model behavior toward more desirable responses.',
      concept: 'RLHF',
      difficulty: 'advanced',
    },
    {
      question: 'Why can increasing the context window of an LLM increase computational requirements?',
      options: {
        A: 'The model stops using tokenization',
        B: 'Longer sequences can require more memory and attention computation',
        C: 'The model must always double its vocabulary',
        D: 'The model automatically increases its number of layers',
      },
      correct_answer: 'B',
      explanation: 'Longer contexts increase the amount of information processed. Standard full self-attention has computation that grows quadratically with sequence length.',
      concept: 'LLM Efficiency',
      difficulty: 'advanced',
    },
    {
      question: 'What is the purpose of reranking in a RAG pipeline?',
      options: {
        A: 'Reorder retrieved documents based on their relevance to the query',
        B: 'Generate random document identifiers',
        C: 'Train the language model from scratch',
        D: 'Delete the original knowledge base',
      },
      correct_answer: 'A',
      explanation: 'A reranker evaluates retrieved candidates more carefully and places the most relevant documents higher before they are passed to the generator.',
      concept: 'RAG Retrieval Optimization',
      difficulty: 'advanced',
    },
    {
      question: 'What is a key risk of using an AI agent with unrestricted tool access?',
      options: {
        A: 'It cannot process any user input',
        B: 'It may perform unintended or harmful actions if its instructions or tool permissions are misused',
        C: 'It automatically becomes more accurate',
        D: 'It no longer needs external tools',
      },
      correct_answer: 'B',
      explanation: 'Agents with excessive permissions can take unwanted actions. Tool access should be limited, validated, and monitored.',
      concept: 'Agent Safety & Tool Permissions',
      difficulty: 'advanced',
    },
    {
      question: 'What does grounding mean in the context of Generative AI?',
      options: {
        A: 'Increasing the physical weight of a computer',
        B: 'Generating responses without any input',
        C: 'Removing all retrieved documents',
        D: 'Connecting generated responses to reliable source information or provided context',
      },
      correct_answer: 'D',
      explanation: 'Grounding uses trusted information or supplied context to make generated responses more relevant and verifiable.',
      concept: 'AI Grounding',
      difficulty: 'advanced',
    },
  ],

  'Deep Learning': [
    // BASIC
    {
      question: 'What is Deep Learning?',
      options: {
        A: 'A branch of AI that uses multi-layered neural networks',
        B: 'A programming language',
        C: 'A database management technique',
        D: 'A computer networking protocol',
      },
      correct_answer: 'A',
      explanation: 'Deep Learning uses neural networks with multiple layers to learn complex patterns from data.',
      concept: 'Introduction to Deep Learning',
      difficulty: 'basic',
    },
    {
      question: 'What is the basic processing unit of an artificial neural network?',
      options: {
        A: 'Compiler',
        B: 'Router',
        C: 'Database',
        D: 'Neuron',
      },
      correct_answer: 'D',
      explanation: 'An artificial neuron receives inputs, applies weights and a bias, and produces an output using an activation function.',
      concept: 'Artificial Neurons',
      difficulty: 'basic',
    },
    {
      question: 'Which activation function outputs values between 0 and 1?',
      options: {
        A: 'ReLU',
        B: 'Step',
        C: 'Sigmoid',
        D: 'Linear',
      },
      correct_answer: 'C',
      explanation: 'The sigmoid function maps any real-valued input to a value between 0 and 1.',
      concept: 'Activation Functions',
      difficulty: 'basic',
    },
    {
      question: 'Which neural network architecture is commonly used for image recognition?',
      options: {
        A: 'CNN',
        B: 'Linear Regression',
        C: 'RNN',
        D: 'Decision Tree',
      },
      correct_answer: 'A',
      explanation: 'Convolutional Neural Networks are designed to learn spatial features from images and are widely used in computer vision.',
      concept: 'Convolutional Neural Networks',
      difficulty: 'basic',
    },
    {
      question: 'What does CNN stand for?',
      options: {
        A: 'Central Neural Network',
        B: 'Computer Numeric Network',
        C: 'Convolutional Neural Network',
        D: 'Connected Node Network',
      },
      correct_answer: 'C',
      explanation: 'CNN stands for Convolutional Neural Network, a neural network architecture commonly used for image and spatial data.',
      concept: 'CNN Fundamentals',
      difficulty: 'basic',
    },
    {
      question: 'Which neural network is commonly used for sequential data such as time series?',
      options: {
        A: 'Decision Tree',
        B: 'RNN',
        C: 'CNN only',
        D: 'K-Means',
      },
      correct_answer: 'B',
      explanation: 'Recurrent Neural Networks process sequences by maintaining a hidden state that carries information from previous steps.',
      concept: 'Recurrent Neural Networks',
      difficulty: 'basic',
    },
    {
      question: 'What is the purpose of an activation function?',
      options: {
        A: 'Increase the size of the dataset',
        B: 'Store training data permanently',
        C: 'Remove all network layers',
        D: 'Introduce non-linearity into a neural network',
      },
      correct_answer: 'D',
      explanation: 'Activation functions introduce non-linearity, allowing neural networks to learn complex relationships.',
      concept: 'Activation Functions',
      difficulty: 'basic',
    },
    {
      question: 'What is an epoch in Deep Learning?',
      options: {
        A: 'The number of output classes',
        B: 'One complete pass through the training dataset',
        C: 'A type of activation function',
        D: 'One neuron in a network',
      },
      correct_answer: 'B',
      explanation: 'An epoch means the model has processed the entire training dataset once.',
      concept: 'Training Process',
      difficulty: 'basic',
    },
    {
      question: 'Which hardware is commonly used to accelerate deep learning training?',
      options: {
        A: 'Scanner',
        B: 'Keyboard',
        C: 'GPU',
        D: 'Printer',
      },
      correct_answer: 'C',
      explanation: 'GPUs perform many parallel mathematical operations, making them useful for neural network training.',
      concept: 'Deep Learning Hardware',
      difficulty: 'basic',
    },
    {
      question: 'What is the purpose of a loss function?',
      options: {
        A: 'Store model weights in a database',
        B: 'Increase the number of hidden layers',
        C: 'Convert images into text',
        D: 'Measure the difference between predictions and actual targets',
      },
      correct_answer: 'D',
      explanation: 'A loss function quantifies prediction error and provides a signal used to optimize model parameters.',
      concept: 'Loss Functions',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What is backpropagation used for in neural networks?',
      options: {
        A: 'Calculate gradients of the loss with respect to model parameters',
        B: 'Delete hidden layers',
        C: 'Convert neural networks into decision trees',
        D: 'Generate random training labels',
      },
      correct_answer: 'A',
      explanation: 'Backpropagation applies the chain rule to calculate gradients that are used by an optimizer to update network parameters.',
      concept: 'Backpropagation',
      difficulty: 'intermediate',
    },
    {
      question: 'Which activation function returns zero for negative inputs and the input itself for positive inputs?',
      options: {
        A: 'Sigmoid',
        B: 'Softmax',
        C: 'Tanh',
        D: 'ReLU',
      },
      correct_answer: 'D',
      explanation: 'ReLU is defined as f(x) = max(0, x), so negative values become zero and positive values remain unchanged.',
      concept: 'ReLU Activation',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the main purpose of the Softmax function in a classification network?',
      options: {
        A: 'Remove all input features',
        B: 'Convert output scores into a probability distribution across classes',
        C: 'Calculate image dimensions',
        D: 'Reduce the number of training examples',
      },
      correct_answer: 'B',
      explanation: 'Softmax converts a vector of scores into normalized values that sum to 1 and can be interpreted as class probabilities.',
      concept: 'Softmax',
      difficulty: 'intermediate',
    },
    {
      question: 'What problem can occur when gradients become extremely small during backpropagation?',
      options: {
        A: 'Vanishing gradient problem',
        B: 'Over-sampling',
        C: 'Exploding gradient problem',
        D: 'Data duplication',
      },
      correct_answer: 'A',
      explanation: 'Vanishing gradients make parameter updates very small, slowing or preventing learning in earlier layers.',
      concept: 'Vanishing Gradients',
      difficulty: 'intermediate',
    },
    {
      question: 'Which technique randomly disables some neurons during training to reduce overfitting?',
      options: {
        A: 'Normalization',
        B: 'Tokenization',
        C: 'Dropout',
        D: 'Pooling',
      },
      correct_answer: 'C',
      explanation: 'Dropout randomly sets selected neuron activations to zero during training, reducing reliance on particular neurons.',
      concept: 'Dropout Regularization',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the purpose of pooling layers in CNNs?',
      options: {
        A: 'Replace all convolution operations',
        B: 'Reduce the spatial dimensions of feature maps',
        C: 'Increase the number of input images',
        D: 'Convert labels into text',
      },
      correct_answer: 'B',
      explanation: 'Pooling reduces feature map dimensions and can make representations less sensitive to small changes in input position.',
      concept: 'CNN Pooling',
      difficulty: 'intermediate',
    },
    {
      question: 'Which optimizer uses estimates of first and second moments of gradients?',
      options: {
        A: 'PCA',
        B: 'K-Means',
        C: 'Naive Bayes',
        D: 'Adam',
      },
      correct_answer: 'D',
      explanation: 'Adam combines momentum-like first-moment estimates with second-moment estimates to adapt learning rates for parameters.',
      concept: 'Optimization Algorithms',
      difficulty: 'intermediate',
    },
    {
      question: 'What is transfer learning?',
      options: {
        A: 'Using knowledge from a pretrained model for a related task',
        B: 'Moving files between computers',
        C: 'Removing all pretrained weights',
        D: 'Training every model without data',
      },
      correct_answer: 'A',
      explanation: 'Transfer learning reuses representations learned by a pretrained model, often reducing the amount of task-specific training required.',
      concept: 'Transfer Learning',
      difficulty: 'intermediate',
    },
    {
      question: 'Which architecture is specifically designed to handle long-term dependencies better than a basic RNN?',
      options: {
        A: 'K-Means',
        B: 'KNN',
        C: 'LSTM',
        D: 'Linear Regression',
      },
      correct_answer: 'C',
      explanation: 'Long Short-Term Memory networks use gates and a cell state to help preserve information over longer sequences.',
      concept: 'LSTM Networks',
      difficulty: 'intermediate',
    },
    {
      question: 'What does batch size represent during neural network training?',
      options: {
        A: 'Number of hidden layers',
        B: 'Total number of model parameters',
        C: 'Number of output classes',
        D: 'Number of training examples processed before an optimizer update',
      },
      correct_answer: 'D',
      explanation: 'Batch size determines how many training examples are used to calculate gradients for an optimizer update.',
      concept: 'Batch Training',
      difficulty: 'intermediate',
    },
    // ADVANCED
    {
      question: 'Why can deep neural networks suffer from vanishing gradients when using sigmoid activations?',
      options: {
        A: 'Sigmoid derivatives can be very small, causing gradients to shrink across many layers',
        B: 'Sigmoid removes all model parameters',
        C: 'Sigmoid always produces values greater than 1',
        D: 'Sigmoid prevents forward propagation',
      },
      correct_answer: 'A',
      explanation: 'Repeated multiplication by small derivatives during backpropagation can make gradients extremely small in earlier layers.',
      concept: 'Vanishing Gradient Analysis',
      difficulty: 'advanced',
    },
    {
      question: 'What is the main idea behind residual connections in ResNet?',
      options: {
        A: 'Prevent the use of backpropagation',
        B: 'Replace convolution with database queries',
        C: 'Allow layers to learn residual mappings through shortcut connections',
        D: 'Remove all activation functions',
      },
      correct_answer: 'C',
      explanation: 'Residual connections add a shortcut path that helps gradients flow through very deep networks and makes optimization easier.',
      concept: 'Residual Networks',
      difficulty: 'advanced',
    },
    {
      question: 'What is the main difference between batch normalization and layer normalization?',
      options: {
        A: 'Layer normalization only works with images',
        B: 'Batch normalization generally normalizes across a batch for each feature, while layer normalization normalizes across features within each example',
        C: 'Both are exactly the same in every setting',
        D: 'Batch normalization removes the need for training data',
      },
      correct_answer: 'B',
      explanation: 'Batch normalization uses batch statistics for each feature, whereas layer normalization uses statistics across features within an individual example.',
      concept: 'Normalization Techniques',
      difficulty: 'advanced',
    },
    {
      question: 'In a CNN, what is the purpose of a convolution kernel?',
      options: {
        A: 'Increase the number of image files',
        B: 'Perform database joins',
        C: 'Store all training labels',
        D: 'Learn local patterns by applying shared weights across input regions',
      },
      correct_answer: 'D',
      explanation: 'A convolution kernel slides over input regions and computes feature responses using shared learnable weights.',
      concept: 'Convolution Operation',
      difficulty: 'advanced',
    },
    {
      question: 'What is teacher forcing in sequence model training?',
      options: {
        A: 'Replacing a neural network with a decision tree',
        B: 'Removing all target sequences',
        C: 'Using the actual previous target token as input when training the next prediction',
        D: 'Training without any input tokens',
      },
      correct_answer: 'C',
      explanation: 'Teacher forcing supplies the ground-truth previous token during training instead of the model-generated previous token.',
      concept: 'Sequence Modeling',
      difficulty: 'advanced',
    },
    {
      question: 'What is the purpose of gradient clipping?',
      options: {
        A: 'Reduce the number of training labels',
        B: 'Limit gradient magnitude to reduce exploding-gradient problems',
        C: 'Increase all gradients without limits',
        D: 'Remove the loss function',
      },
      correct_answer: 'B',
      explanation: 'Gradient clipping limits gradient values or their norm before parameter updates, helping stabilize training.',
      concept: 'Gradient Clipping',
      difficulty: 'advanced',
    },
    {
      question: 'What is the main objective of a Generative Adversarial Network (GAN)?',
      options: {
        A: 'Train a generator and discriminator in an adversarial process',
        B: 'Remove the need for neural networks',
        C: 'Sort training data alphabetically',
        D: 'Perform only linear regression',
      },
      correct_answer: 'A',
      explanation: 'A GAN trains a generator to produce realistic samples and a discriminator to distinguish generated samples from real ones.',
      concept: 'Generative Adversarial Networks',
      difficulty: 'advanced',
    },
    {
      question: 'What is the key purpose of the forget gate in an LSTM?',
      options: {
        A: 'Remove all input features',
        B: 'Generate random training data',
        C: 'Calculate the final classification accuracy',
        D: 'Control which information from the previous cell state should be discarded',
      },
      correct_answer: 'D',
      explanation: 'The forget gate controls how much information from the previous cell state is retained or discarded.',
      concept: 'LSTM Gate Mechanism',
      difficulty: 'advanced',
    },
    {
      question: 'Why are attention mechanisms useful in sequence modeling?',
      options: {
        A: 'They allow a model to focus on relevant parts of the input when producing representations or outputs',
        B: 'They guarantee zero training error',
        C: 'They eliminate all matrix operations',
        D: 'They prevent a model from processing long sequences',
      },
      correct_answer: 'A',
      explanation: 'Attention computes weighted combinations of information, allowing models to emphasize relevant tokens or positions.',
      concept: 'Attention Mechanisms',
      difficulty: 'advanced',
    },
    {
      question: 'What is mixed-precision training commonly used for?',
      options: {
        A: 'Convert every weight into a text string',
        B: 'Use lower-precision and higher-precision numerical formats to improve efficiency while managing numerical stability',
        C: 'Remove the need for GPUs',
        D: 'Train models without numerical calculations',
      },
      correct_answer: 'B',
      explanation: 'Mixed-precision training can reduce memory use and improve throughput by using lower precision for many operations while retaining higher precision where needed.',
      concept: 'Mixed-Precision Training',
      difficulty: 'advanced',
    },
  ],

  'Problem Solving': [
    // BASIC
    {
      question: 'What is the first step in solving a programming problem?',
      options: {
        A: 'Choosing a programming language',
        B: 'Writing code immediately',
        C: 'Testing the program',
        D: 'Understanding the problem',
      },
      correct_answer: 'D',
      explanation: 'Understanding the problem helps identify the inputs, expected outputs, and constraints.',
      concept: 'Problem Analysis',
      difficulty: 'basic',
    },
    {
      question: 'Which of the following represents a step-by-step solution to a problem?',
      options: {
        A: 'Database',
        B: 'Algorithm',
        C: 'Variable',
        D: 'Compiler',
      },
      correct_answer: 'B',
      explanation: 'An algorithm is a finite sequence of well-defined steps used to solve a problem.',
      concept: 'Algorithms',
      difficulty: 'basic',
    },
    {
      question: 'What is the output of the following logic? x = 5; x = x + 3; print(x)',
      options: {
        A: '5',
        B: '15',
        C: '3',
        D: '8',
      },
      correct_answer: 'D',
      explanation: 'The initial value is 5. Adding 3 updates x to 8.',
      concept: 'Basic Logic',
      difficulty: 'basic',
    },
    {
      question: 'Which flowchart symbol represents a decision?',
      options: {
        A: 'Rectangle',
        B: 'Parallelogram',
        C: 'Diamond',
        D: 'Oval',
      },
      correct_answer: 'C',
      explanation: 'A diamond represents a decision or condition, usually with Yes/No branches.',
      concept: 'Flowcharts',
      difficulty: 'basic',
    },
    {
      question: 'What is the output of 10 % 3?',
      options: {
        A: '1',
        B: '3',
        C: '0',
        D: '10',
      },
      correct_answer: 'A',
      explanation: 'The modulo operator returns the remainder. Dividing 10 by 3 leaves remainder 1.',
      concept: 'Arithmetic Operators',
      difficulty: 'basic',
    },
    {
      question: 'Which control structure is used to repeat a block of instructions?',
      options: {
        A: 'Constant',
        B: 'Function declaration',
        C: 'Loop',
        D: 'Variable',
      },
      correct_answer: 'C',
      explanation: 'Loops execute a block of instructions repeatedly while a condition or iteration rule allows it.',
      concept: 'Loops',
      difficulty: 'basic',
    },
    {
      question: 'What is the output of the following pseudocode? a = 4; b = 6; print(a + b)',
      options: {
        A: '2',
        B: '46',
        C: '24',
        D: '10',
      },
      correct_answer: 'D',
      explanation: 'The addition of 4 and 6 produces 10.',
      concept: 'Pseudocode',
      difficulty: 'basic',
    },
    {
      question: 'Which data structure follows the First In, First Out principle?',
      options: {
        A: 'Queue',
        B: 'Tree',
        C: 'Stack',
        D: 'Graph',
      },
      correct_answer: 'A',
      explanation: 'A queue processes elements in the order they are inserted: First In, First Out.',
      concept: 'Data Structures',
      difficulty: 'basic',
    },
    {
      question: 'What is debugging?',
      options: {
        A: 'Converting source code into machine code',
        B: 'Finding and fixing errors in a program',
        C: 'Writing documentation',
        D: 'Installing software',
      },
      correct_answer: 'B',
      explanation: 'Debugging is the process of identifying, analyzing, and correcting program defects.',
      concept: 'Debugging',
      difficulty: 'basic',
    },
    {
      question: 'What is the output of this pseudocode? x = 7; if x > 5 then print("Yes") else print("No")',
      options: {
        A: 'Yes',
        B: 'Error',
        C: 'No',
        D: '7',
      },
      correct_answer: 'A',
      explanation: 'Since 7 is greater than 5, the condition is true and Yes is printed.',
      concept: 'Conditional Statements',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What is the time complexity of finding an element in an unsorted array using linear search?',
      options: {
        A: 'O(log n)',
        B: 'O(n log n)',
        C: 'O(1)',
        D: 'O(n)',
      },
      correct_answer: 'D',
      explanation: 'In the worst case, every element must be checked, resulting in O(n) time.',
      concept: 'Time Complexity',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of the following pseudocode? sum = 0; for i = 1 to 4: sum = sum + i; print(sum)',
      options: {
        A: '12',
        B: '10',
        C: '15',
        D: '6',
      },
      correct_answer: 'B',
      explanation: 'The loop adds 1 + 2 + 3 + 4, giving a total of 10.',
      concept: 'Loop Tracing',
      difficulty: 'intermediate',
    },
    {
      question: 'Which approach solves a problem by breaking it into smaller independent subproblems?',
      options: {
        A: 'Divide and Conquer',
        B: 'Linear Search',
        C: 'Random Guessing',
        D: 'Brute Force',
      },
      correct_answer: 'A',
      explanation: 'Divide and Conquer divides a problem into smaller subproblems, solves them, and combines their results.',
      concept: 'Algorithm Design',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the time complexity of binary search on a sorted array?',
      options: {
        A: 'O(n²)',
        B: 'O(n)',
        C: 'O(1)',
        D: 'O(log n)',
      },
      correct_answer: 'D',
      explanation: 'Binary search halves the search space after each comparison, resulting in logarithmic time.',
      concept: 'Searching Algorithms',
      difficulty: 'intermediate',
    },
    {
      question: 'Which technique stores the results of previously solved subproblems to avoid repeated calculations?',
      options: {
        A: 'Memoization',
        B: 'Linear Search',
        C: 'Backtracking',
        D: 'Sorting',
      },
      correct_answer: 'A',
      explanation: 'Memoization caches previously computed results and reuses them when the same subproblem occurs again.',
      concept: 'Dynamic Programming',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the output of this pseudocode? count = 0; for i = 1 to 5: if i % 2 == 0: count++; print(count)',
      options: {
        A: '1',
        B: '5',
        C: '2',
        D: '3',
      },
      correct_answer: 'C',
      explanation: 'The even values from 1 to 5 are 2 and 4, so count becomes 2.',
      concept: 'Condition and Loop Tracing',
      difficulty: 'intermediate',
    },
    {
      question: 'Which sorting algorithm repeatedly selects the smallest element from the unsorted portion?',
      options: {
        A: 'Merge Sort',
        B: 'Selection Sort',
        C: 'Insertion Sort',
        D: 'Bubble Sort',
      },
      correct_answer: 'B',
      explanation: 'Selection Sort repeatedly finds the minimum element in the unsorted section and places it at the beginning.',
      concept: 'Sorting Algorithms',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the worst-case time complexity of two nested loops, each running n times?',
      options: {
        A: 'O(n²)',
        B: 'O(2n)',
        C: 'O(n)',
        D: 'O(log n)',
      },
      correct_answer: 'A',
      explanation: 'The inner loop executes n times for each of the n outer-loop iterations, resulting in n × n operations.',
      concept: 'Nested Loops',
      difficulty: 'intermediate',
    },
    {
      question: 'Which algorithmic technique is most suitable when a locally optimal choice at each step leads to a globally optimal solution?',
      options: {
        A: 'Linear Search',
        B: 'Greedy Algorithm',
        C: 'Backtracking',
        D: 'Brute Force',
      },
      correct_answer: 'B',
      explanation: 'Greedy algorithms make locally optimal choices. They produce a global optimum only for problems with suitable properties.',
      concept: 'Greedy Algorithms',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the main purpose of boundary testing in problem solving?',
      options: {
        A: 'To remove all loops',
        B: 'To increase program size',
        C: 'To test values at the limits of valid input ranges',
        D: 'To test only average inputs',
      },
      correct_answer: 'C',
      explanation: 'Boundary testing checks edge values because errors frequently occur at the limits of input constraints.',
      concept: 'Test Case Design',
      difficulty: 'intermediate',
    },
    // ADVANCED
    {
      question: 'What is the time complexity of the recurrence T(n) = 2T(n/2) + O(n)?',
      options: {
        A: 'O(n)',
        B: 'O(log n)',
        C: 'O(n log n)',
        D: 'O(n²)',
      },
      correct_answer: 'C',
      explanation: 'By the Master Theorem, a = 2, b = 2, and f(n) = O(n). This gives T(n) = O(n log n).',
      concept: 'Recurrence Relations',
      difficulty: 'advanced',
    },
    {
      question: 'Which algorithm finds the shortest paths from a single source in a graph with non-negative edge weights?',
      options: {
        A: 'Binary Search',
        B: 'Dijkstra Algorithm',
        C: 'Kruskal Algorithm',
        D: 'Depth First Search',
      },
      correct_answer: 'B',
      explanation: 'Dijkstra’s algorithm computes shortest paths from a source when all edge weights are non-negative.',
      concept: 'Graph Algorithms',
      difficulty: 'advanced',
    },
    {
      question: 'What is the time complexity of merge sort in the worst case?',
      options: {
        A: 'O(n log n)',
        B: 'O(log n)',
        C: 'O(n)',
        D: 'O(n²)',
      },
      correct_answer: 'A',
      explanation: 'Merge sort divides the array into halves recursively and merges them in linear time per level.',
      concept: 'Sorting Complexity',
      difficulty: 'advanced',
    },
    {
      question: 'Which problem-solving technique explores possible solutions and abandons a path when it cannot lead to a valid solution?',
      options: {
        A: 'Memoization',
        B: 'Binary Search',
        C: 'Backtracking',
        D: 'Hashing',
      },
      correct_answer: 'C',
      explanation: 'Backtracking explores candidate solutions and reverses choices when a partial solution violates constraints.',
      concept: 'Backtracking',
      difficulty: 'advanced',
    },
    {
      question: 'What is the maximum number of nodes in a binary tree of height h, when the root is at height 0?',
      options: {
        A: '2^h - 1',
        B: 'h²',
        C: '2h',
        D: '2^(h+1) - 1',
      },
      correct_answer: 'D',
      explanation: 'A full binary tree has at most 1 + 2 + 4 + ... + 2^h nodes, which equals 2^(h+1) - 1.',
      concept: 'Tree Properties',
      difficulty: 'advanced',
    },
    {
      question: 'Which data structure is commonly used to implement breadth-first search?',
      options: {
        A: 'Queue',
        B: 'Hash Set',
        C: 'Stack',
        D: 'Heap',
      },
      correct_answer: 'A',
      explanation: 'BFS uses a queue to process vertices level by level in First In, First Out order.',
      concept: 'Graph Traversal',
      difficulty: 'advanced',
    },
    {
      question: 'What is the worst-case time complexity of quicksort when the pivot repeatedly creates highly unbalanced partitions?',
      options: {
        A: 'O(n log n)',
        B: 'O(n²)',
        C: 'O(n)',
        D: 'O(log n)',
      },
      correct_answer: 'B',
      explanation: 'If each partition contains n-1 and 0 elements, the recursion depth becomes O(n), leading to O(n²) time.',
      concept: 'Quicksort Analysis',
      difficulty: 'advanced',
    },
    {
      question: 'Which statement best describes an NP-complete problem?',
      options: {
        A: 'It can always be solved in constant time',
        B: 'It cannot be verified in polynomial time',
        C: 'It is always easier than a P problem',
        D: 'It belongs to NP and every problem in NP can be reduced to it in polynomial time',
      },
      correct_answer: 'D',
      explanation: 'An NP-complete problem is in NP and is at least as hard as every problem in NP under polynomial-time reductions.',
      concept: 'Computational Complexity',
      difficulty: 'advanced',
    },
    {
      question: 'Which approach is appropriate for finding a minimum spanning tree in a connected, weighted, undirected graph?',
      options: {
        A: 'Floyd-Warshall only',
        B: 'Kruskal or Prim Algorithm',
        C: 'KMP Algorithm',
        D: 'Binary Search',
      },
      correct_answer: 'B',
      explanation: 'Kruskals and Prims algorithms both find a minimum spanning tree in a connected, weighted, undirected graph.',
      concept: 'Minimum Spanning Tree',
      difficulty: 'advanced',
    },
    {
      question: 'What is the key property of an optimal substructure?',
      options: {
        A: 'Every solution must be unique',
        B: 'The problem must use recursion',
        C: 'An optimal solution can be constructed from optimal solutions to its subproblems',
        D: 'The problem must have no overlapping subproblems',
      },
      correct_answer: 'C',
      explanation: 'Optimal substructure means an optimal overall solution can be built using optimal solutions to smaller subproblems.',
      concept: 'Dynamic Programming',
      difficulty: 'advanced',
    },
  ],

  'Pattern Recognition': [
    // BASIC
    {
      question: 'What is pattern recognition?',
      options: {
        A: 'The process of designing databases',
        B: 'The process of compiling code',
        C: 'The process of deleting files',
        D: 'The process of identifying regularities in data',
      },
      correct_answer: 'D',
      explanation: 'Pattern recognition identifies meaningful patterns, structures, or relationships in data.',
      concept: 'Introduction to Pattern Recognition',
      difficulty: 'basic',
    },
    {
      question: 'Which of the following is an example of pattern recognition?',
      options: {
        A: 'Recognizing a handwritten digit',
        B: 'Installing an operating system',
        C: 'Creating a folder',
        D: 'Formatting a document',
      },
      correct_answer: 'A',
      explanation: 'Recognizing handwritten digits involves identifying visual patterns and assigning them to digit classes.',
      concept: 'Real-World Applications',
      difficulty: 'basic',
    },
    {
      question: 'Which field is closely related to pattern recognition?',
      options: {
        A: 'Computer Hardware only',
        B: 'Machine Learning',
        C: 'Operating Systems only',
        D: 'Web Hosting only',
      },
      correct_answer: 'B',
      explanation: 'Machine learning provides algorithms that learn patterns from data and use them for prediction or classification.',
      concept: 'Machine Learning',
      difficulty: 'basic',
    },
    {
      question: 'In pattern recognition, what is a feature?',
      options: {
        A: 'A database table',
        B: 'A network cable',
        C: 'A characteristic or measurable property of an object',
        D: 'A programming error',
      },
      correct_answer: 'C',
      explanation: 'A feature is a measurable property, such as color, shape, size, or texture, used to describe an object.',
      concept: 'Feature Extraction',
      difficulty: 'basic',
    },
    {
      question: 'Which task involves assigning an input to one of several predefined categories?',
      options: {
        A: 'Compression',
        B: 'Sorting files',
        C: 'Encryption',
        D: 'Classification',
      },
      correct_answer: 'D',
      explanation: 'Classification assigns an input to a predefined class based on its features.',
      concept: 'Classification',
      difficulty: 'basic',
    },
    {
      question: 'Which technology is commonly used for recognizing faces in images?',
      options: {
        A: 'Operating System Scheduling',
        B: 'Database Normalization',
        C: 'Computer Vision',
        D: 'File Compression',
      },
      correct_answer: 'C',
      explanation: 'Computer vision analyzes visual information to detect and recognize objects, faces, and other patterns.',
      concept: 'Computer Vision',
      difficulty: 'basic',
    },
    {
      question: 'What is a training dataset?',
      options: {
        A: 'Data used only to delete a model',
        B: 'Data used to train a model',
        C: 'A programming language',
        D: 'A hardware component',
      },
      correct_answer: 'B',
      explanation: 'A training dataset contains examples from which a machine learning model learns patterns.',
      concept: 'Training Data',
      difficulty: 'basic',
    },
    {
      question: 'Which of the following is an example of speech pattern recognition?',
      options: {
        A: 'Converting spoken words into text',
        B: 'Changing screen brightness',
        C: 'Compressing a folder',
        D: 'Creating a spreadsheet',
      },
      correct_answer: 'A',
      explanation: 'Speech recognition analyzes audio signals to identify spoken words and convert them into text.',
      concept: 'Speech Recognition',
      difficulty: 'basic',
    },
    {
      question: 'What does a pattern recognition system generally produce after classification?',
      options: {
        A: 'A new operating system',
        B: 'A class label',
        C: 'A hardware circuit',
        D: 'A network address',
      },
      correct_answer: 'B',
      explanation: 'A classifier typically produces a predicted class label for the input pattern.',
      concept: 'Classification Output',
      difficulty: 'basic',
    },
    {
      question: 'Which of the following is an example of a pattern in numerical data?',
      options: {
        A: 'A repeated upward trend in sales',
        B: 'A screen resolution',
        C: 'A random file name',
        D: 'A computer password',
      },
      correct_answer: 'A',
      explanation: 'A repeated upward trend is a recognizable structure in numerical data.',
      concept: 'Data Patterns',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What is the main purpose of feature extraction?',
      options: {
        A: 'To convert useful information into a compact representation',
        B: 'To remove the training dataset',
        C: 'To convert all data into images',
        D: 'To increase the number of duplicate records',
      },
      correct_answer: 'A',
      explanation: 'Feature extraction identifies informative characteristics that help a model recognize patterns.',
      concept: 'Feature Extraction',
      difficulty: 'intermediate',
    },
    {
      question: 'Which learning approach uses labeled examples to train a classifier?',
      options: {
        A: 'Unsupervised Learning',
        B: 'Supervised Learning',
        C: 'Random Search',
        D: 'Reinforcement Learning only',
      },
      correct_answer: 'B',
      explanation: 'Supervised learning uses input examples paired with known labels to learn a mapping from inputs to outputs.',
      concept: 'Supervised Learning',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the purpose of a confusion matrix?',
      options: {
        A: 'To remove missing values automatically',
        B: 'To store source code',
        C: 'To visualize classification results',
        D: 'To increase image resolution',
      },
      correct_answer: 'C',
      explanation: 'A confusion matrix compares actual and predicted class labels to show correct and incorrect classifications.',
      concept: 'Model Evaluation',
      difficulty: 'intermediate',
    },
    {
      question: 'Which algorithm is commonly used for clustering unlabeled data?',
      options: {
        A: 'Linear Regression',
        B: 'Binary Search',
        C: 'Bubble Sort',
        D: 'K-Means',
      },
      correct_answer: 'D',
      explanation: 'K-Means groups data points into K clusters based on their similarity to cluster centroids.',
      concept: 'Clustering',
      difficulty: 'intermediate',
    },
    {
      question: 'What is overfitting in pattern recognition?',
      options: {
        A: 'A model cannot learn from training data',
        B: 'A model has no parameters',
        C: 'A model performs well on training data but poorly on unseen data',
        D: 'A model performs equally well on all possible datasets',
      },
      correct_answer: 'C',
      explanation: 'Overfitting occurs when a model learns training-specific details, including noise, and fails to generalize well.',
      concept: 'Overfitting',
      difficulty: 'intermediate',
    },
    {
      question: 'Which technique can reduce the number of features while preserving important information?',
      options: {
        A: 'Linear Search',
        B: 'Bubble Sort',
        C: 'Database Indexing',
        D: 'Principal Component Analysis',
      },
      correct_answer: 'D',
      explanation: 'PCA transforms correlated features into a smaller set of principal components that retain as much variance as possible.',
      concept: 'Dimensionality Reduction',
      difficulty: 'intermediate',
    },
    {
      question: 'In K-Nearest Neighbors classification, how is a new data point generally classified?',
      options: {
        A: 'By selecting a random class',
        B: 'By sorting all features alphabetically',
        C: 'By considering the majority class among its K nearest neighbors',
        D: 'By deleting its nearest neighbors',
      },
      correct_answer: 'C',
      explanation: 'KNN predicts the class based on the majority label among the selected nearest training examples.',
      concept: 'K-Nearest Neighbors',
      difficulty: 'intermediate',
    },
    {
      question: 'Why is feature scaling important for distance-based algorithms?',
      options: {
        A: 'It removes the need for training data',
        B: 'It prevents features with large numerical ranges from dominating distance calculations',
        C: 'It converts classification into regression',
        D: 'It guarantees 100% accuracy',
      },
      correct_answer: 'B',
      explanation: 'Scaling makes feature ranges more comparable so that distance calculations are not dominated by large-valued features.',
      concept: 'Feature Scaling',
      difficulty: 'intermediate',
    },
    {
      question: 'Which evaluation metric measures the proportion of actual positive cases correctly identified?',
      options: {
        A: 'Recall',
        B: 'Specificity',
        C: 'Precision',
        D: 'Accuracy',
      },
      correct_answer: 'A',
      explanation: 'Recall is TP / (TP + FN), measuring how many actual positive cases were correctly detected.',
      concept: 'Evaluation Metrics',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the main role of a validation dataset?',
      options: {
        A: 'To replace all training data',
        B: 'To tune model settings and compare model choices',
        C: 'To permanently store predictions',
        D: 'To compile the model code',
      },
      correct_answer: 'B',
      explanation: 'Validation data helps select hyperparameters and model configurations without using the final test set.',
      concept: 'Dataset Splitting',
      difficulty: 'intermediate',
    },
    // ADVANCED
    {
      question: 'In Bayesian classification, what does Bayes theorem calculate?',
      options: {
        A: 'The number of features in a dataset',
        B: 'The execution time of an algorithm',
        C: 'The number of clusters',
        D: 'The posterior probability of a class given observed features',
      },
      correct_answer: 'D',
      explanation: 'Bayes theorem calculates P(Class | Features) using prior probabilities and the likelihood of the observed features.',
      concept: 'Bayesian Classification',
      difficulty: 'advanced',
    },
    {
      question: 'Which assumption is made by the Naive Bayes classifier?',
      options: {
        A: 'All features must have identical values',
        B: 'The dataset must contain no numerical features',
        C: 'Features are conditionally independent given the class',
        D: 'Every class must contain exactly one sample',
      },
      correct_answer: 'C',
      explanation: 'Naive Bayes assumes conditional independence between features when the class label is known.',
      concept: 'Naive Bayes',
      difficulty: 'advanced',
    },
    {
      question: 'What is the main objective of Linear Discriminant Analysis (LDA)?',
      options: {
        A: 'To minimize the size of the dataset',
        B: 'To maximize the number of input records',
        C: 'To remove all class labels',
        D: 'To maximize class separability',
      },
      correct_answer: 'D',
      explanation: 'LDA finds projections that maximize between-class separation relative to within-class variation.',
      concept: 'Linear Discriminant Analysis',
      difficulty: 'advanced',
    },
    {
      question: 'Which kernel is commonly used in Support Vector Machines to handle nonlinear decision boundaries?',
      options: {
        A: 'RBF Kernel',
        B: 'Queue Kernel',
        C: 'Binary Search Kernel',
        D: 'Sorting Kernel',
      },
      correct_answer: 'A',
      explanation: 'The Radial Basis Function kernel enables SVMs to model nonlinear relationships through an implicit higher-dimensional feature space.',
      concept: 'Kernel Methods',
      difficulty: 'advanced',
    },
    {
      question: 'What does the ROC curve plot?',
      options: {
        A: 'Accuracy against dataset size',
        B: 'Training time against memory usage',
        C: 'True Positive Rate against False Positive Rate',
        D: 'Precision against Recall',
      },
      correct_answer: 'C',
      explanation: 'The ROC curve shows the trade-off between true positive rate and false positive rate across classification thresholds.',
      concept: 'ROC Analysis',
      difficulty: 'advanced',
    },
    {
      question: 'In an imbalanced classification dataset, why can accuracy be misleading?',
      options: {
        A: 'Accuracy always equals recall',
        B: 'A model can predict only the majority class and still achieve high accuracy',
        C: 'Accuracy ignores all correctly classified examples',
        D: 'Accuracy cannot be calculated for classification',
      },
      correct_answer: 'B',
      explanation: 'When one class dominates, predicting the majority class can yield high accuracy while failing to identify minority-class examples.',
      concept: 'Imbalanced Classification',
      difficulty: 'advanced',
    },
    {
      question: 'Which method combines multiple models by training each new model to correct errors made by previous models?',
      options: {
        A: 'Boosting',
        B: 'K-Means',
        C: 'PCA',
        D: 'Bagging',
      },
      correct_answer: 'A',
      explanation: 'Boosting trains models sequentially, with later learners focusing more on examples that earlier learners handled poorly.',
      concept: 'Ensemble Learning',
      difficulty: 'advanced',
    },
    {
      question: 'What is the primary purpose of a Hidden Markov Model?',
      options: {
        A: 'To sort numerical arrays',
        B: 'To perform only image compression',
        C: 'To model sequential data with hidden states',
        D: 'To store relational database records',
      },
      correct_answer: 'C',
      explanation: 'A Hidden Markov Model represents sequences using hidden states and observable outputs, with probabilistic transitions and emissions.',
      concept: 'Hidden Markov Models',
      difficulty: 'advanced',
    },
    {
      question: 'What does the curse of dimensionality describe?',
      options: {
        A: 'A method for increasing classification accuracy',
        B: 'The inability to store text data',
        C: 'A reduction in dataset size caused by sorting',
        D: 'Challenges that arise as the number of dimensions increases',
      },
      correct_answer: 'D',
      explanation: 'As dimensions increase, data becomes sparse and distance-based methods may become less effective, often requiring more data.',
      concept: 'High-Dimensional Data',
      difficulty: 'advanced',
    },
    {
      question: 'Which metric is the harmonic mean of precision and recall?',
      options: {
        A: 'R-squared',
        B: 'F1-Score',
        C: 'Specificity',
        D: 'Mean Squared Error',
      },
      correct_answer: 'B',
      explanation: 'The F1-score is 2 × (Precision × Recall) / (Precision + Recall), balancing precision and recall.',
      concept: 'Classification Metrics',
      difficulty: 'advanced',
    },
  ],

  'HTML/CSS': [
    // BASIC
    {
      question: 'What does HTML stand for?',
      options: {
        A: 'High Text Machine Language',
        B: 'Home Tool Markup Language',
        C: 'Hyper Text Markup Language',
        D: 'Hyper Transfer Markup Language',
      },
      correct_answer: 'C',
      explanation: 'HTML stands for HyperText Markup Language and is used to structure content on web pages.',
      concept: 'HTML Fundamentals',
      difficulty: 'basic',
    },
    {
      question: 'Which HTML tag is used to create a hyperlink?',
      options: {
        A: '<href>',
        B: '<a>',
        C: '<url>',
        D: '<link>',
      },
      correct_answer: 'B',
      explanation: 'The anchor tag <a> creates hyperlinks using the href attribute.',
      concept: 'HTML Links',
      difficulty: 'basic',
    },
    {
      question: 'Which CSS property changes the text color?',
      options: {
        A: 'text-decoration',
        B: 'font-style',
        C: 'background-color',
        D: 'color',
      },
      correct_answer: 'D',
      explanation: 'The color property specifies the foreground color of text.',
      concept: 'CSS Text Styling',
      difficulty: 'basic',
    },
    {
      question: 'Which HTML tag is used to display an image?',
      options: {
        A: '<image>',
        B: '<picture>',
        C: '<img>',
        D: '<src>',
      },
      correct_answer: 'C',
      explanation: 'The <img> element embeds an image using the src attribute.',
      concept: 'HTML Images',
      difficulty: 'basic',
    },
    {
      question: 'Which CSS property controls the space inside an element border?',
      options: {
        A: 'padding',
        B: 'outline',
        C: 'margin',
        D: 'spacing',
      },
      correct_answer: 'A',
      explanation: 'Padding controls the space between an element content and its border.',
      concept: 'CSS Box Model',
      difficulty: 'basic',
    },
    {
      question: 'Which HTML tag is used for the largest heading?',
      options: {
        A: '<heading>',
        B: '<h1>',
        C: '<h6>',
        D: '<head>',
      },
      correct_answer: 'B',
      explanation: 'The <h1> element represents the highest-level heading in HTML.',
      concept: 'HTML Headings',
      difficulty: 'basic',
    },
    {
      question: 'Which CSS selector targets an element with id="header"?',
      options: {
        A: 'header.',
        B: '*header',
        C: '#header',
        D: '.header',
      },
      correct_answer: 'C',
      explanation: 'The hash symbol (#) is used to select an element by its ID.',
      concept: 'CSS Selectors',
      difficulty: 'basic',
    },
    {
      question: 'Which HTML element creates an unordered list?',
      options: {
        A: '<ul>',
        B: '<li>',
        C: '<list>',
        D: '<ol>',
      },
      correct_answer: 'A',
      explanation: 'The <ul> element creates an unordered list, generally displayed with bullets.',
      concept: 'HTML Lists',
      difficulty: 'basic',
    },
    {
      question: 'Which CSS property changes the background color of an element?',
      options: {
        A: 'color',
        B: 'font-color',
        C: 'bgcolor',
        D: 'background-color',
      },
      correct_answer: 'D',
      explanation: 'The background-color property sets the background color of an element.',
      concept: 'CSS Background',
      difficulty: 'basic',
    },
    {
      question: 'Which HTML attribute provides alternative text for an image?',
      options: {
        A: 'src',
        B: 'alt',
        C: 'title',
        D: 'name',
      },
      correct_answer: 'B',
      explanation: 'The alt attribute provides alternative text for an image, supporting accessibility and fallback display.',
      concept: 'HTML Accessibility',
      difficulty: 'basic',
    },
    // INTERMEDIATE
    {
      question: 'What is the difference between margin and padding?',
      options: {
        A: 'Padding controls text color',
        B: 'Margin is inside the border, padding is outside',
        C: 'Both mean exactly the same thing',
        D: 'Margin is outside the border, padding is inside',
      },
      correct_answer: 'D',
      explanation: 'Margin creates space outside an elements border, while padding creates space between the content and border.',
      concept: 'CSS Box Model',
      difficulty: 'intermediate',
    },
    {
      question: 'Which CSS layout system is primarily designed for arranging items in one dimension?',
      options: {
        A: 'Flexbox',
        B: 'CSS Grid',
        C: 'Table Layout',
        D: 'Float',
      },
      correct_answer: 'A',
      explanation: 'Flexbox is designed for one-dimensional layouts, arranging items along a row or column.',
      concept: 'CSS Flexbox',
      difficulty: 'intermediate',
    },
    {
      question: 'What is the default position value of an HTML element?',
      options: {
        A: 'absolute',
        B: 'fixed',
        C: 'static',
        D: 'relative',
      },
      correct_answer: 'C',
      explanation: 'The default CSS position value is static, meaning the element follows normal document flow.',
      concept: 'CSS Positioning',
      difficulty: 'intermediate',
    },
    {
      question: 'Which CSS property controls the stacking order of positioned elements?',
      options: {
        A: 'display',
        B: 'overflow',
        C: 'opacity',
        D: 'z-index',
      },
      correct_answer: 'D',
      explanation: 'The z-index property controls stacking order within the relevant stacking context.',
      concept: 'CSS Stacking',
      difficulty: 'intermediate',
    },
    {
      question: 'Which HTML element is used to collect user input in a form?',
      options: {
        A: '<input>',
        B: '<section>',
        C: '<article>',
        D: '<footer>',
      },
      correct_answer: 'A',
      explanation: 'The <input> element provides different types of user input controls, such as text, email, and password fields.',
      concept: 'HTML Forms',
      difficulty: 'intermediate',
    },
    {
      question: 'What does the CSS pseudo-class :hover represent?',
      options: {
        A: 'An element that is hidden',
        B: 'An element that has no parent',
        C: 'An element that has been clicked permanently',
        D: 'An element when a pointing device is placed over it',
      },
      correct_answer: 'D',
      explanation: ':hover applies styles when the user designates an element with a pointing device, such as moving a mouse over it.',
      concept: 'CSS Pseudo-Classes',
      difficulty: 'intermediate',
    },
    {
      question: 'Which HTML attribute makes a form field mandatory?',
      options: {
        A: 'mandatory',
        B: 'required',
        C: 'needed',
        D: 'validate',
      },
      correct_answer: 'B',
      explanation: 'The required attribute enables browser validation that prevents form submission when the field is empty.',
      concept: 'HTML Form Validation',
      difficulty: 'intermediate',
    },
    {
      question: 'What does the CSS declaration display: none do?',
      options: {
        A: 'Makes the element transparent but keeps its space',
        B: 'Makes the element fixed',
        C: 'Hides the element and removes its layout space',
        D: 'Moves the element behind other elements',
      },
      correct_answer: 'C',
      explanation: 'display: none removes the element from the layout, so it occupies no space.',
      concept: 'CSS Display',
      difficulty: 'intermediate',
    },
    {
      question: 'Which CSS unit is relative to the font size of the root HTML element?',
      options: {
        A: 'em',
        B: 'rem',
        C: 'px',
        D: 'vh',
      },
      correct_answer: 'B',
      explanation: 'The rem unit is relative to the computed font size of the root element, usually <html>.',
      concept: 'CSS Units',
      difficulty: 'intermediate',
    },
    {
      question: 'Which media query targets screens with a maximum width of 600 pixels?',
      options: {
        A: '@screen (width: 600px)',
        B: '@responsive (600px)',
        C: '@media (max-width: 600px)',
        D: '@media (min-width: 600px)',
      },
      correct_answer: 'C',
      explanation: 'The max-width media feature matches viewports whose width is 600 pixels or less.',
      concept: 'Responsive Design',
      difficulty: 'intermediate',
    },
    // ADVANCED
    {
      question: 'What establishes a new stacking context in CSS?',
      options: {
        A: 'Any element with display: block',
        B: 'An element with position: relative or absolute and z-index other than auto, or opacity less than 1',
        C: 'Any element containing text',
        D: 'Every element with margin',
      },
      correct_answer: 'B',
      explanation: 'Positioned elements with a non-auto z-index and elements with opacity less than 1 can establish new stacking contexts. Other properties can also create stacking contexts.',
      concept: 'CSS Stacking Context',
      difficulty: 'advanced',
    },
    {
      question: 'What is the specificity value of the selector #main .card p?',
      options: {
        A: '0-1-1',
        B: '1-1-1',
        C: '1-2-1',
        D: '0-2-1',
      },
      correct_answer: 'C',
      explanation: 'The selector contains one ID (#main), one class (.card), and one element selector (p), giving specificity 1-1-1. The correct option is B.',
      concept: 'CSS Specificity',
      difficulty: 'advanced',
    },
    {
      question: 'What is the output of the following CSS when the parent has width: 400px and box-sizing: content-box? .box { width: 200px; padding: 20px; border: 5px solid black; }',
      options: {
        A: '240px',
        B: '400px',
        C: '200px',
        D: '250px',
      },
      correct_answer: 'D',
      explanation: 'With content-box, total width is content width + left/right padding + left/right border = 200 + 40 + 10 = 250px.',
      concept: 'Box Sizing',
      difficulty: 'advanced',
    },
    {
      question: 'Which CSS Grid property defines the spacing between grid columns?',
      options: {
        A: 'align-content',
        B: 'grid-template-columns',
        C: 'column-gap',
        D: 'grid-column',
      },
      correct_answer: 'C',
      explanation: 'column-gap specifies the spacing between columns in a grid or flex container.',
      concept: 'CSS Grid',
      difficulty: 'advanced',
    },
    {
      question: 'What does the CSS selector :nth-child(2n) select?',
      options: {
        A: 'Every second child at even positions',
        B: 'All children except the last',
        C: 'Only elements with class 2n',
        D: 'Only the first child',
      },
      correct_answer: 'A',
      explanation: ':nth-child(2n) matches children at positions 2, 4, 6, and so on.',
      concept: 'Advanced CSS Selectors',
      difficulty: 'advanced',
    },
    {
      question: 'Which property prevents an element from shrinking below its content-based minimum size in a flex container when set to auto?',
      options: {
        A: 'flex-basis',
        B: 'align-self',
        C: 'flex-grow',
        D: 'min-width',
      },
      correct_answer: 'D',
      explanation: 'Setting min-width: auto can preserve the automatic minimum size, which is often based on the content size, preventing further shrinking.',
      concept: 'Flexbox Sizing',
      difficulty: 'advanced',
    },
    {
      question: 'What is the effect of position: sticky on an element?',
      options: {
        A: 'It behaves like relative positioning until a scroll threshold is reached, then sticks within its scroll container',
        B: 'It cannot respond to scrolling',
        C: 'It is always removed from normal document flow',
        D: 'It always stays fixed relative to the viewport',
      },
      correct_answer: 'A',
      explanation: 'A sticky element participates in normal flow and sticks after reaching its specified inset threshold within its scrolling container.',
      concept: 'CSS Positioning',
      difficulty: 'advanced',
    },
    {
      question: 'What is the purpose of the CSS clamp() function?',
      options: {
        A: 'To hide an element permanently',
        B: 'To change an HTML element into a form',
        C: 'To create a grid container',
        D: 'To define a value within a minimum and maximum range',
      },
      correct_answer: 'D',
      explanation: 'clamp(minimum, preferred, maximum) constrains a value between its lower and upper limits.',
      concept: 'CSS Functions',
      difficulty: 'advanced',
    },
    {
      question: 'Which CSS property controls how content that overflows an element box is handled?',
      options: {
        A: 'white-space',
        B: 'overflow',
        C: 'position',
        D: 'visibility',
      },
      correct_answer: 'B',
      explanation: 'The overflow property controls whether overflowing content is visible, clipped, scrollable, or automatically handled.',
      concept: 'CSS Overflow',
      difficulty: 'advanced',
    },
    {
      question: 'Which HTML attribute connects a label to a specific form control?',
      options: {
        A: 'for',
        B: 'action',
        C: 'target',
        D: 'name',
      },
      correct_answer: 'A',
      explanation: 'The label element uses the for attribute to match the id of a form control, improving accessibility and usability.',
      concept: 'HTML Accessibility',
      difficulty: 'advanced',
    },
  ],
};

/**
 * Gatekeeper Question Generator (Generates exactly 3 basic questions)
 */
async function generateQuestionsForSkill(skill, seenQuestionTexts = []) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;

  if (apiKey) {
    const maxRetries = 2;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        console.log(`[AI Generator] Requesting Gatekeeper questions for "${skill}" (Attempt ${attempt}/${maxRetries})...`);
        const data = await callGeminiGatekeeperAPI(skill, apiKey, seenQuestionTexts);

        const validation = validateQuestionsResponse(data, skill);
        if (validation.valid) {
          console.log(`[AI Generator] Successfully validated Gatekeeper AI questions for "${skill}".`);
          return data.questions.map(normalizeQuestion);
        } else {
          console.warn(`[AI Generator] Validation failed on attempt ${attempt}: ${validation.reason}`);
        }
      } catch (err) {
        console.warn(`[AI Generator] Attempt ${attempt} failed: ${err.message}`);
      }
    }
  }

  return generateFallbackQuestions(skill, seenQuestionTexts);
}

/**
 * Calls Gemini API for 3 Basic Gatekeeper Questions
 */
async function callGeminiGatekeeperAPI(skill, apiKey, seenQuestionTexts = []) {
  const model = process.env.GEMINI_MODEL || 'gemini-flash-latest';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const seenNotice =
    seenQuestionTexts && seenQuestionTexts.length > 0
      ? `Do NOT ask questions about these recently seen prompts:\n- ${seenQuestionTexts.slice(-6).join('\n- ')}\n`
      : '';

  const prompt = `
You are an expert technical interviewer for Cognify.
Generate exactly 3 foundational multiple-choice questions for the skill: "${skill}".

Requirements:
1. Difficulty is strictly "basic" level (core syntax, fundamental keywords, primary concepts).
2. Exactly 4 distinct options labeled A, B, C, and D for each question.
3. Exactly ONE unambiguous correct answer (A, B, C, or D).
4. Clear educational explanation.
5. Distinct concept name per question.
6. Set "difficulty" strictly to "basic".
${seenNotice}
Return ONLY valid JSON matching this schema:
{
  "questions": [
    {
      "question": "Question text here",
      "options": { "A": "...", "B": "...", "C": "...", "D": "..." },
      "correct_answer": "B",
      "explanation": "...",
      "concept": "...",
      "difficulty": "basic"
    }
  ]
}
`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.75 },
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gemini API error ${response.status}: ${errorText}`);
  }

  const result = await response.json();
  const rawText = result?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) throw new Error('Empty response from Gemini API.');
  const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
  return JSON.parse(cleaned);
}

/**
 * Generates an AI-tailored starting recommendation when a student fails the gatekeeper
 */
async function generateGatekeeperRecommendation(skill, missedConcept, missedQuestion = {}) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;

  if (apiKey) {
    try {
      const qText = missedQuestion.questionText || missedQuestion.question || '';
      const exp = missedQuestion.explanation || '';
      const prompt = `
A student was taking a basic skill gatekeeper assessment in "${skill}" and answered a question incorrectly on the concept "${missedConcept}".
Question: "${qText}"
Explanation: "${exp}"

Provide a concise, motivating, 2-sentence educational starting recommendation advising the student on specifically what foundational topics to review before attempting the full assessment again. Return plain text only without quotes.
`;
      const model = process.env.GEMINI_MODEL || 'gemini-flash-latest';
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.7, maxOutputTokens: 120 },
          }),
          signal: AbortSignal.timeout(6000),
        }
      );
      if (response.ok) {
        const json = await response.json();
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text && text.length > 10) return text;
      }
    } catch (e) {
      console.warn('Gemini recommendation call failed, using domain fallback:', e.message);
    }
  }

  // Domain-specific tailored fallback recommendation
  const recommendations = {
    Python: `Focus on strengthening your foundational Python knowledge in "${missedConcept}". Review core data types, syntax conventions, and scoping before retaking the gatekeeper.`,
    JavaScript: `Review modern JavaScript fundamentals regarding "${missedConcept}". Familiarize yourself with variable declarations, strict equality, and runtime behavior.`,
    SQL: `Review basic relational database principles around "${missedConcept}". Practice writing basic SELECT queries, condition filters, and sorting expressions.`,
    'HTML/CSS': `Review foundational web structure and styling in "${missedConcept}". Focus on standard HTML5 semantics and the core CSS box model.`,
    'C++': `Review basic C++ memory semantics and language primitives regarding "${missedConcept}". Pay close attention to pointers, references, and standard I/O streams.`,
    Java: `Strengthen your understanding of Java fundamentals around "${missedConcept}". Focus on OOP principles, JVM compilation, and class mechanics.`,
    'Node.js': `Review core Node.js architecture regarding "${missedConcept}". Focus on the asynchronous event loop, built-in modules, and module exports.`,
    'Python Django': `Revisit the Django framework basics concerning "${missedConcept}". Practice with MVT request handling, models, and migrations.`,
    'Basic AI': `Study fundamental artificial intelligence paradigms covering "${missedConcept}". Review state-space search algorithms and heuristic evaluations.`,
    'Machine Learning': `Review core machine learning concepts regarding "${missedConcept}". Focus on the difference between supervised tasks, loss functions, and data splitting.`,
    'Advanced AI': `Strengthen your understanding of modern AI architectures regarding "${missedConcept}". Review transformer mechanisms, tokenization, and context windows.`,
    'Deep Learning': `Review neural network fundamentals in "${missedConcept}". Focus on feedforward layer operations, activation functions, and backpropagation.`,
    'Problem Solving': `Practice fundamental algorithmic thinking in "${missedConcept}". Review Big-O time complexity and basic data structure traversal.`,
    'Pattern Recognition': `Review core pattern classification methods regarding "${missedConcept}". Focus on feature representations, distance metrics, and decision boundaries.`,
  };

  return (
    recommendations[skill] ||
    `Focus on mastering the core principles of "${missedConcept}" in ${skill} before retaking the gatekeeper assessment.`
  );
}

/**
 * Adaptive Decision Logic & Next Question Generator
 * Evaluates concept-wise history and dynamically generates the single next question.
 */
async function generateNextAdaptiveQuestion({ skill, history = [], previousQuestionTexts = [] }) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;

  // Aggregate concept-wise performance
  const conceptStats = {};
  for (const h of history) {
    const c = h.concept || 'General';
    if (!conceptStats[c]) {
      conceptStats[c] = { total: 0, correct: 0, lastDifficulty: h.difficulty, history: [] };
    }
    conceptStats[c].total++;
    if (h.is_correct) conceptStats[c].correct++;
    conceptStats[c].lastDifficulty = h.difficulty;
    conceptStats[c].history.push({ difficulty: h.difficulty, is_correct: h.is_correct });
  }

  // Derive target concept & difficulty
  const lastItem = history.length > 0 ? history[history.length - 1] : null;
  let targetConcept = lastItem ? lastItem.concept : null;
  let targetDifficulty = 'basic';
  let adaptiveReasoning = '';

  if (lastItem) {
    const lastDiff = (lastItem.difficulty || 'basic').toLowerCase();
    if (lastItem.is_correct) {
      if (lastDiff === 'basic') {
        targetDifficulty = 'intermediate';
        adaptiveReasoning = `User mastered basic ${targetConcept}; advancing difficulty to Intermediate.`;
      } else if (lastDiff === 'intermediate') {
        targetDifficulty = 'advanced';
        adaptiveReasoning = `User performed strongly on intermediate ${targetConcept}; elevating to Advanced.`;
      } else {
        // Already at advanced and correct: branch to another concept at intermediate or advanced
        targetDifficulty = 'intermediate';
        targetConcept = null; // Will pick another concept
        adaptiveReasoning = `User demonstrated advanced mastery on ${lastItem.concept}; branching to assess a new technical concept.`;
      }
    } else {
      // User struggled
      if (lastDiff === 'advanced') {
        targetDifficulty = 'intermediate';
        adaptiveReasoning = `User struggled on advanced ${targetConcept}; adjusting difficulty back to Intermediate.`;
      } else if (lastDiff === 'intermediate') {
        targetDifficulty = 'basic';
        adaptiveReasoning = `User struggled on intermediate ${targetConcept}; adjusting difficulty back to Basic for reinforcement.`;
      } else {
        targetDifficulty = 'basic';
        targetConcept = null; // Pivot to another concept
        adaptiveReasoning = `User struggled on basic ${lastItem.concept}; adjusting focus to an alternative foundational concept.`;
      }
    }
  }

  // 1. Try Live Gemini API if key is configured
  if (apiKey) {
    try {
      console.log(`[Adaptive Engine] Requesting dynamic adaptive question for "${skill}" from Gemini API...`);
      const aiResult = await callGeminiAdaptiveAPI(
        skill,
        apiKey,
        history,
        conceptStats,
        targetConcept,
        targetDifficulty,
        previousQuestionTexts
      );

      const qVal = validateSingleQuestion(aiResult.question);
      if (qVal.valid && !isQuestionDuplicated(aiResult.question.question, previousQuestionTexts)) {
        console.log(`[Adaptive Engine] Live AI generated valid adaptive question [${aiResult.question.difficulty.toUpperCase()} - ${aiResult.question.concept}].`);
        const normalized = normalizeQuestion(aiResult.question);
        normalized.adaptiveReasoning = aiResult.adaptive_decision?.reasoning || adaptiveReasoning;
        return normalized;
      }
    } catch (err) {
      console.warn(`[Adaptive Engine] Live Gemini adaptive call failed (${err.message}). Using resilient domain engine.`);
    }
  }

  // 2. Resilient Concept-Wise Adaptive Engine (Fallback)
  return generateFallbackAdaptiveQuestion(skill, history, previousQuestionTexts, targetConcept, targetDifficulty, adaptiveReasoning);
}

/**
 * Calls Gemini API for a single concept-wise adaptive question
 */
async function callGeminiAdaptiveAPI(skill, apiKey, history, conceptStats, targetConcept, targetDifficulty, previousQuestionTexts) {
  const model = process.env.GEMINI_MODEL || 'gemini-flash-latest';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const historySummary = history
    .slice(-5)
    .map((h, i) => `Q${i + 1}: Concept "${h.concept}", Difficulty: "${h.difficulty}", Correct: ${h.is_correct}`)
    .join('\n');

  const prevPrompts = previousQuestionTexts.slice(-8).map((p) => `- ${p}`).join('\n');

  const prompt = `
You are an expert adaptive assessment engine for Cognify.
Evaluate the user's skill performance in "${skill}" and generate the single NEXT adaptive question.

User's recent performance:
${historySummary}

Recommended target:
- Concept: ${targetConcept || 'Select a relevant unassessed core concept'}
- Target Difficulty: ${targetDifficulty}

Rules:
1. Difficulty MUST be exactly one of: "basic", "intermediate", "advanced".
2. Exactly 4 distinct options (A, B, C, D) and exactly ONE correct answer.
3. NEVER repeat or duplicate any of these previous questions:
${prevPrompts}
4. Return valid JSON only matching this schema:
{
  "adaptive_decision": {
    "next_concept": "Concept Name",
    "next_difficulty": "${targetDifficulty}",
    "reasoning": "1 sentence explaining why this concept and difficulty was selected"
  },
  "question": {
    "question": "Question text here",
    "options": { "A": "...", "B": "...", "C": "...", "D": "..." },
    "correct_answer": "B",
    "explanation": "Educational explanation of why the answer is right",
    "concept": "Concept Name",
    "difficulty": "${targetDifficulty}"
  }
}
`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.8 },
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gemini API error ${response.status}: ${errorText}`);
  }

  const result = await response.json();
  const rawText = result?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) throw new Error('Empty response from Gemini API.');
  const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
  return JSON.parse(cleaned);
}

/**
 * Resilient Concept-Wise Adaptive Question Generator (Internal Fallback)
 */
function generateFallbackAdaptiveQuestion(skill, history, previousQuestionTexts, targetConcept, targetDifficulty, adaptiveReasoning) {
  const pool = dynamicSkillPools[skill] || dynamicSkillPools['Problem Solving'];
  const prevSet = new Set(previousQuestionTexts.map((p) => String(p).trim().toLowerCase()));

  // 1. Try to find an unseen question with exact concept AND exact difficulty
  let candidates = pool.filter(
    (q) =>
      !prevSet.has(q.question.trim().toLowerCase()) &&
      !isQuestionDuplicated(q.question, previousQuestionTexts) &&
      (targetConcept ? q.concept.toLowerCase() === targetConcept.toLowerCase() : true) &&
      q.difficulty.toLowerCase() === targetDifficulty.toLowerCase()
  );

  // 2. If no exact match, relax concept constraint but match difficulty
  if (candidates.length === 0) {
    candidates = pool.filter(
      (q) =>
        !prevSet.has(q.question.trim().toLowerCase()) &&
        !isQuestionDuplicated(q.question, previousQuestionTexts) &&
        q.difficulty.toLowerCase() === targetDifficulty.toLowerCase()
    );
  }

  // 3. If still no match, find any unseen question in the skill
  if (candidates.length === 0) {
    candidates = pool.filter(
      (q) =>
        !prevSet.has(q.question.trim().toLowerCase()) &&
        !isQuestionDuplicated(q.question, previousQuestionTexts)
    );
  }

  // 4. Absolute fallback if all questions seen: pick any non-duplicate
  if (candidates.length === 0) {
    candidates = pool;
  }

  const shuffled = shuffleArray(candidates);
  const selected = normalizeQuestion(shuffled[0]);
  selected.adaptiveReasoning = adaptiveReasoning || `Adaptive question selected at ${selected.difficulty.toUpperCase()} tier for ${selected.concept}.`;
  return selected;
}

// ==================== PHASE 4: PERSONALIZED LEARNING RECOMMENDATION ====================

/**
 * Validates the structured output schema for the personalized recommendation
 */
function validatePersonalizedRecommendation(data) {
  if (!data || typeof data !== 'object') {
    return { valid: false, reason: 'Recommendation output must be an object.' };
  }

  if (typeof data.skill_level !== 'string' || data.skill_level.trim().length === 0) {
    return { valid: false, reason: 'Missing or invalid "skill_level" string.' };
  }

  if (!Array.isArray(data.strengths)) {
    return { valid: false, reason: 'Missing or invalid "strengths" array.' };
  }

  if (!Array.isArray(data.weaknesses)) {
    return { valid: false, reason: 'Missing or invalid "weaknesses" array.' };
  }

  if (typeof data.starting_point !== 'string' || data.starting_point.trim().length === 0) {
    return { valid: false, reason: 'Missing or invalid "starting_point" string.' };
  }

  if (!Array.isArray(data.next_topics) || data.next_topics.length === 0) {
    return { valid: false, reason: 'Missing or invalid "next_topics" array.' };
  }

  if (!Array.isArray(data.practice_recommendations) || data.practice_recommendations.length === 0) {
    return { valid: false, reason: 'Missing or invalid "practice_recommendations" array.' };
  }

  if (typeof data.summary !== 'string' || data.summary.trim().length < 15) {
    return { valid: false, reason: 'Missing or too short "summary" narrative.' };
  }

  return { valid: true };
}

/**
 * Domain curriculum roadmaps for all 14 technical skills
 */
const domainCurricula = {
  Python: {
    foundations: ['Syntax & Setup', 'Data Types & Variables', 'Operators & Expressions'],
    intermediate: ['Functions, *args & Scope', 'OOP & Classes', 'List Comprehensions & Iterators', 'Exception Handling'],
    advanced: ['Decorators & Generators', 'Context Managers & Dunder Methods', 'Concurrency (asyncio & threading)', 'Memory Management & Metaclasses'],
    practices: [
      'Refactor procedural scripts into modular functions with strict type hinting',
      'Implement an object-oriented inventory system utilizing inheritance and polymorphism',
      'Write custom context managers and decorators for performance profiling',
      'Build an asynchronous web scraper or API client using asyncio and aiohttp',
    ],
  },
  JavaScript: {
    foundations: ['Syntax & Data Types', 'Variables (let, const)', 'Basic Operators'],
    intermediate: ['Functions & Arrow Syntax', 'DOM Manipulation', 'Arrays & Array Methods', 'Promises & Async/Await'],
    advanced: ['Event Loop & Microtasks', 'Closures & Lexical Scope', 'Prototypes & Inheritance', 'Web Workers & Memory Optimization'],
    practices: [
      'Re-implement core array utilities (map, filter, reduce) from scratch',
      'Create a debounce and throttle utility function with closures',
      'Build an interactive Single Page Application without external frameworks',
      'Diagnose and resolve memory leaks using Chrome DevTools memory profiler',
    ],
  },
  SQL: {
    foundations: ['SELECT & WHERE Clauses', 'Basic Filtering & Sorting', 'Aggregate Functions (COUNT, SUM)'],
    intermediate: ['INNER, LEFT & FULL JOINs', 'GROUP BY & HAVING Clauses', 'Subqueries & Derived Tables', 'Transactions & ACID'],
    practices: [
      'Write complex multi-table analytical queries using window functions (ROW_NUMBER, RANK)',
      'Design and optimize database schemas with proper normalization and compound indexing',
      'Analyze slow queries using EXPLAIN plans and eliminate redundant table scans',
      'Implement stored procedures and transaction boundaries with rollbacks',
    ],
  },
  'HTML/CSS': {
    foundations: ['Semantic HTML Elements', 'Basic CSS Selectors', 'Color & Typography'],
    intermediate: ['Flexbox & Grid Layouts', 'Responsive Media Queries', 'CSS Transitions & Animations', 'Form Validation'],
    practices: [
      'Build responsive multi-column layouts adapting seamlessly between mobile and desktop',
      'Implement pure CSS accessible accordions, modals, and dropdown navigation',
      'Audit and optimize Core Web Vitals (LCP, CLS) and tap target accessibility',
      'Create custom reusable CSS component systems using CSS Variables',
    ],
  },
  'C++': {
    foundations: ['Syntax & Standard I/O', 'Data Types & Arrays', 'Control Flow & Loops'],
    intermediate: ['Pointers & References', 'Object-Oriented C++ (Classes & Structs)', 'Dynamic Memory (new/delete)', 'STL Containers (vector, map)'],
    advanced: ['Smart Pointers (unique_ptr, shared_ptr)', 'Move Semantics & Rvalue References', 'Templates & Metaprogramming', 'Multithreading & Mutexes'],
    practices: [
      'Build a custom dynamic array vector container with RAII and move constructors',
      'Implement a thread-safe producer-consumer queue using std::condition_variable',
      'Convert raw pointer legacy code to modern smart pointer abstractions',
      'Write template metaprogramming utilities evaluated at compile time',
    ],
  },
  Java: {
    foundations: ['Compilation & JVM Architecture', 'Basic Types & Control Flow', 'Entry Point & Main Method'],
    intermediate: ['OOP Principles (Inheritance & Interfaces)', 'Collections Framework (List, Map, Set)', 'Exception Handling (try-catch-finally)'],
    advanced: ['Streams API & Lambdas', 'Generics & Wildcards', 'Concurrency & Java Memory Model', 'JVM Garbage Collection Tuning'],
    practices: [
      'Refactor legacy collection loops to functional Streams with parallel collectors',
      'Implement a thread-safe caching system using ConcurrentHashMap and ReadWriteLock',
      'Design clean API contracts using abstract classes and default interface methods',
      'Profile memory allocations and optimize GC pause times with JConsole',
    ],
  },
  'Node.js': {
    foundations: ['Node Runtime Architecture', 'CommonJS & ES Modules', 'Global Objects & Process'],
    intermediate: ['File System (fs) & Path', 'HTTP Module & Express Basics', 'Event Emitter & Streams'],
    advanced: ['Event Loop & Libuv Internals', 'Cluster & Worker Threads', 'Buffer & Binary Data', 'Security & Rate Limiting'],
    practices: [
      'Build a streaming file processing pipeline handling large multi-gigabyte uploads',
      'Create a high-throughput REST API with Express, validation middleware, and connection pooling',
      'Implement microservice communication using worker threads and message ports',
      'Configure production security headers (Helmet) and JWT authentication flow',
    ],
  },
  'Python Django': {
    foundations: ['Django Architecture (MVT)', 'Settings & URL Routing', 'Basic Views'],
    intermediate: ['Django ORM & Models', 'Model Forms & Form Validation', 'Django Templates & Context'],
    advanced: ['Class-Based Views & Mixins', 'QuerySet Optimization (select_related, prefetch_related)', 'Django REST Framework & Serializers', 'Middleware & Caching'],
    practices: [
      'Build a complete CRUD API with Django REST Framework, serializers, and permissions',
      'Eliminate N+1 database queries using prefetch_related and select_related profiling',
      'Implement custom authentication middleware and session management',
      'Write automated unit and integration tests using Django TestCase',
    ],
  },
  'Basic AI': {
    foundations: ['Definition & Branches of AI', 'Turing Test & Intelligence Metrics', 'Rule-Based vs Learning Systems'],
    intermediate: ['Search Algorithms (BFS, DFS, A*)', 'Heuristics & State Spaces', 'Knowledge Representation'],
    advanced: ['Adversarial Search (Minimax & Alpha-Beta)', 'Propositional & First-Order Logic', 'Expert Systems & Inference Engines'],
    practices: [
      'Implement the A* pathfinding algorithm on grid graphs with Manhattan heuristic',
      'Build an adversarial Minimax game agent with alpha-beta pruning for Tic-Tac-Toe or Chess',
      'Construct a rule-based forward-chaining inference engine in code',
      'Compare breadth-first vs depth-first vs heuristic search on large state spaces',
    ],
  },
  'Machine Learning': {
    foundations: ['Supervised vs Unsupervised Learning', 'Features, Targets & Training Sets', 'Train/Test Split'],
    intermediate: ['Linear & Logistic Regression', 'Decision Trees & Random Forests', 'Evaluation Metrics (Precision, Recall, F1)', 'Cross-Validation & Regularization'],
    advanced: ['Gradient Boosting (XGBoost, LightGBM)', 'Clustering (K-Means, DBSCAN)', 'Dimensionality Reduction (PCA, t-SNE)', 'Hyperparameter Tuning & Pipelines'],
    practices: [
      'Build end-to-end scikit-learn pipelines with standard scalers, one-hot encoders, and estimators',
      'Perform hyperparameter tuning with GridSearchCV and cross-validated evaluation',
      'Diagnose overfitting using learning curves and apply L1/L2 regularization penalties',
      'Implement a customer segmentation pipeline combining PCA and K-Means clustering',
    ],
  },
  'Advanced AI': {
    foundations: ['Ensemble Methods', 'Prompt Engineering & Few-Shot Learning', 'Tokenization & Embeddings'],
    intermediate: ['Vector Databases & RAG Architecture', 'Fine-Tuning Techniques (LoRA, QLoRA)', 'Reinforcement Learning Basics (MDPs, Q-Learning)'],
    advanced: ['Multi-Agent Orchestration', 'Constitutional AI & Alignment (RLHF)', 'Diffusion Models & Latent Spaces', 'Autonomous Tool-Use Frameworks'],
    practices: [
      'Build a Retrieval-Augmented Generation (RAG) pipeline with semantic vector retrieval',
      'Fine-tune an open-weights model using parameter-efficient fine-tuning (LoRA)',
      'Construct a multi-agent debate workflow with autonomous tool-calling capabilities',
      'Implement Q-Learning with epsilon-greedy exploration in a discrete environment',
    ],
  },
  'Deep Learning': {
    foundations: ['Biological vs Artificial Neurons', 'Perceptrons & Activation Functions', 'Loss Functions & Gradients'],
    intermediate: ['Backpropagation & Gradient Descent', 'Convolutional Neural Networks (CNNs)', 'Recurrent Neural Networks (RNNs & LSTMs)', 'Regularization (Dropout & BatchNorm)'],
    advanced: ['Transformer Architecture & Self-Attention', 'Residual Networks & Skip Connections', 'Generative Adversarial Networks (GANs)', 'Model Quantization & Pruning'],
    practices: [
      'Build and train an image classification model using PyTorch or TensorFlow',
      'Implement scaled dot-product attention and multi-head attention from mathematical formulas',
      'Mitigate vanishing gradients in deep networks using residual blocks and batch normalization',
      'Quantize and export a pre-trained neural network for low-latency inference',
    ],
  },
  'Problem Solving': {
    foundations: ['Time & Space Complexity (Big O)', 'Array & String Manipulation', 'Basic Searching & Sorting'],
    intermediate: ['Two Pointers & Sliding Window', 'Recursion & Backtracking', 'Stacks, Queues & Hash Maps', 'Binary Search Variants'],
    advanced: ['Dynamic Programming (Memoization & Tabulation)', 'Graph Algorithms (Dijkstra, Topological Sort)', 'Tries & Disjoint Set Union (DSU)', 'Greedy Proofs & Interval Scheduling'],
    practices: [
      'Solve 15 classic dynamic programming problems (0/1 Knapsack, Coin Change, LCS)',
      'Implement graph traversal algorithms (Dijkstra shortest path, cycle detection)',
      'Master sliding window techniques for variable and fixed substring optimization',
      'Analyze worst-case and amortized time complexities for all algorithmic solutions',
    ],
  },
  'Pattern Recognition': {
    foundations: ['Feature Extraction & Normalization', 'Distance Metrics (Euclidean, Manhattan)', 'Nearest Neighbor Classification'],
    intermediate: ['K-Means & Hierarchical Clustering', 'Principal Component Analysis (PCA)', 'Curse of Dimensionality & Feature Selection', 'Bayesian Decision Theory'],
    advanced: ['Hidden Markov Models (HMMs)', 'Kernel Methods & Support Vector Machines', 'Non-linear Dimensionality Reduction (t-SNE, UMAP)', 'Expectation-Maximization Algorithm'],
    practices: [
      'Implement K-Means clustering from scratch with iterative centroid updates and inertia tracking',
      'Perform dimensionality reduction using PCA and visualize high-dimensional datasets',
      'Build a Bayesian classification model evaluating posterior probabilities from prior distributions',
      'Apply feature selection techniques to eliminate multicollinearity in high-dimensional feature spaces',
    ],
  },
};

/**
 * Generates an authentic, concept-grounded personalized learning recommendation
 * Calls Gemini API if available, with robust fallback strictly grounded in actual student assessment metrics.
 */
async function generatePersonalizedRecommendation({
  skill,
  overallStats,
  conceptAnalysis,
  userHistory = [],
  questionsReview = [],
}) {
  const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
  const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';
  const GEMINI_API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

  if (GEMINI_API_KEY && GEMINI_API_KEY.trim().length > 10) {
    try {
      const rec = await callGeminiForRecommendation(
        GEMINI_API_URL,
        skill,
        overallStats,
        conceptAnalysis,
        userHistory,
        questionsReview
      );
      const validation = validatePersonalizedRecommendation(rec);
      if (validation.valid) {
        return rec;
      }
      console.warn('Gemini recommendation failed validation:', validation.reason);
    } catch (err) {
      console.warn('Gemini recommendation call failed, using concept-grounded fallback:', err.message);
    }
  }

  // Authentic Concept-Grounded Fallback
  return generateFallbackPersonalizedRecommendation({
    skill,
    overallStats,
    conceptAnalysis,
    userHistory,
    questionsReview,
  });
}

async function callGeminiForRecommendation(url, skill, overallStats, conceptAnalysis, userHistory, questionsReview) {
  const conceptText = conceptAnalysis
    .map((c) => `- ${c.concept}: ${c.correct}/${c.attempted} correct (${c.accuracy}%) — Level: ${c.performanceLevel}`)
    .join('\n');

  const weakConcepts = conceptAnalysis.filter((c) => c.accuracy < 50 || c.performanceLevel === 'Needs Improvement').map((c) => c.concept);
  const strongConcepts = conceptAnalysis.filter((c) => c.accuracy >= 70 || c.performanceLevel === 'Strong').map((c) => c.concept);

  const historyText = userHistory && userHistory.length > 0
    ? userHistory.slice(-3).map((h) => `- Past ${h.skill}: Score ${h.score}/${h.total_questions} (${h.status})`).join('\n')
    : 'First recorded assessment for this student.';

  const prompt = `
You are an expert personalized tutor and learning strategist for Cognify.
Analyze the following student assessment data for the skill "${skill}" and produce a precise, structured learning roadmap.

ACTUAL STUDENT DATA:
Overall Performance:
- Total Questions: ${overallStats.totalQuestions}
- Correct Answers: ${overallStats.correctAnswers}
- Incorrect Answers: ${overallStats.incorrectAnswers}
- Overall Accuracy: ${overallStats.accuracy}%
- Highest Difficulty Reached: ${overallStats.highestDifficultyAchieved || 'Basic'}

Concept-Wise Breakdown:
${conceptText}

Identified Strong Concepts: ${strongConcepts.length > 0 ? strongConcepts.join(', ') : 'None demonstrated yet'}
Identified Weak Concepts: ${weakConcepts.length > 0 ? weakConcepts.join(', ') : 'None (strong overall baseline)'}

Assessment History:
${historyText}

CRITICAL INSTRUCTIONS:
1. Ground every recommendation STRICTLY in the student's actual performance above. DO NOT generate generic advice.
2. The recommendation MUST answer:
   a. What does the student already know? (populate "strengths")
   b. What are their weaknesses? (populate "weaknesses")
   c. Where should they start? (populate "starting_point")
   d. What should they learn next? (populate "next_topics")
   e. What should they practice? (populate "practice_recommendations")
   f. What level should they target next? (determine "skill_level" and mention target level in "summary")
3. Return valid JSON only adhering strictly to this schema:
{
  "skill_level": "Novice | Beginner | Intermediate | Advanced | Proficient",
  "strengths": [
    "Specific concept strength grounded in actual test data",
    "..."
  ],
  "weaknesses": [
    "Specific concept weakness grounded in actual test data",
    "..."
  ],
  "starting_point": "Immediate concrete topic or module to start with",
  "next_topics": [
    "Sequential topic 1 to learn next",
    "Sequential topic 2",
    "..."
  ],
  "practice_recommendations": [
    "Concrete hands-on coding drill or project 1",
    "Concrete hands-on coding drill or project 2"
  ],
  "summary": "Cohesive 2-4 sentence narrative explaining what the student knows, their specific weak areas, where to start, what to learn next, and what skill milestone they should target."
}
`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.6 },
    }),
    signal: AbortSignal.timeout(9000),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gemini API error ${response.status}: ${errorText}`);
  }

  const result = await response.json();
  const rawText = result?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) throw new Error('Empty response from Gemini API.');
  const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
  return JSON.parse(cleaned);
}

/**
 * Generates an authentic, deterministic, concept-grounded recommendation based directly on test telemetry
 */
function generateFallbackPersonalizedRecommendation({
  skill,
  overallStats,
  conceptAnalysis,
  userHistory = [],
  questionsReview = [],
}) {
  const curriculum = domainCurricula[skill] || domainCurricula['Problem Solving'];
  const accuracy = overallStats.accuracy || 0;
  const highestDiff = (overallStats.highestDifficultyAchieved || 'basic').toLowerCase();

  // 1. Determine Skill Level
  let skillLevel = 'Beginner';
  let targetNextLevel = 'Intermediate';

  if (accuracy >= 85 && highestDiff === 'advanced') {
    skillLevel = 'Advanced';
    targetNextLevel = 'Mastery / Production Specialist';
  } else if (accuracy >= 70) {
    skillLevel = 'Proficient';
    targetNextLevel = 'Advanced';
  } else if (accuracy >= 50) {
    skillLevel = 'Intermediate';
    targetNextLevel = 'Proficient';
  } else if (accuracy >= 30) {
    skillLevel = 'Beginner';
    targetNextLevel = 'Intermediate';
  } else {
    skillLevel = 'Novice';
    targetNextLevel = 'Beginner';
  }

  // 2. Identify Strengths & Weaknesses
  const strongConcepts = conceptAnalysis.filter((c) => c.accuracy >= 70 || c.performanceLevel === 'Strong');
  const weakConcepts = conceptAnalysis.filter((c) => c.accuracy < 50 || c.performanceLevel === 'Needs Improvement');
  const intermediateConcepts = conceptAnalysis.filter((c) => c.performanceLevel === 'Intermediate');

  const strengths = [];
  if (strongConcepts.length > 0) {
    strongConcepts.forEach((c) => {
      strengths.push(`Solid grasp of ${c.concept} with ${c.accuracy}% accuracy (${c.correct}/${c.attempted} correct).`);
    });
  } else if (overallStats.correctAnswers > 0) {
    strengths.push(`Successfully answered foundational questions at the ${highestDiff} tier.`);
  } else {
    strengths.push(`Familiarity with core terminology and introductory concepts in ${skill}.`);
  }

  const weaknesses = [];
  if (weakConcepts.length > 0) {
    weakConcepts.forEach((c) => {
      weaknesses.push(`Struggled with ${c.concept} (${c.accuracy}% accuracy, ${c.correct}/${c.attempted} correct).`);
    });
  } else if (intermediateConcepts.length > 0) {
    intermediateConcepts.forEach((c) => {
      weaknesses.push(`Inconsistent performance in ${c.concept} (${c.accuracy}% accuracy).`);
    });
  } else {
    weaknesses.push(`Minor edge-case optimizations and complex architectural patterns under strict time limits.`);
  }

  // 3. Where should they start?
  let startingPoint = '';
  if (weakConcepts.length > 0) {
    const primaryWeak = weakConcepts[0].concept;
    startingPoint = `Begin immediately with ${primaryWeak}, reviewing underlying syntax rules, parameter mechanics, and common error patterns.`;
  } else if (intermediateConcepts.length > 0) {
    const primaryMid = intermediateConcepts[0].concept;
    startingPoint = `Start by strengthening ${primaryMid} through targeted code walkthroughs before moving to higher-complexity topics.`;
  } else {
    startingPoint = `Start by exploring advanced real-world implementations and production performance patterns in ${skill}.`;
  }

  // 4. What should they learn next?
  let nextTopics = [];
  if (skillLevel === 'Novice' || skillLevel === 'Beginner') {
    nextTopics = [...curriculum.foundations, ...(curriculum.intermediate.slice(0, 2))];
  } else if (skillLevel === 'Intermediate' || skillLevel === 'Proficient') {
    nextTopics = [...(curriculum.intermediate.slice(1)), ...(curriculum.advanced.slice(0, 2))];
  } else {
    nextTopics = [...curriculum.advanced, 'Architectural Design Patterns & Production Scaling'];
  }

  // 5. What should they practice?
  const practiceRecommendations = curriculum.practices && curriculum.practices.length > 0
    ? curriculum.practices.slice(0, 3)
    : [
        `Implement small standalone scripts demonstrating each core concept in ${skill}`,
        `Write comprehensive unit tests covering edge cases and invalid inputs`,
        `Build a hands-on project integrating multiple concepts together`,
      ];

  // 6. Narrative Summary
  const strongNames = strongConcepts.map((c) => c.concept).join(', ');
  const weakNames = weakConcepts.map((c) => c.concept).join(', ');

  let summaryNarrative = '';
  if (strongNames && weakNames) {
    summaryNarrative = `Your ${skill} fundamentals in ${strongNames} are strong, but your understanding of ${weakNames} needs improvement. Start with ${startingPoint.toLowerCase()} Then advance to ${nextTopics.slice(0, 2).join(' and ')} to target ${targetNextLevel} proficiency.`;
  } else if (weakNames) {
    summaryNarrative = `Your assessment highlighted significant opportunities in ${weakNames}. ${startingPoint} Complete targeted practical exercises to solidify core concepts and aim for ${targetNextLevel} level next.`;
  } else {
    summaryNarrative = `Outstanding performance! You demonstrated comprehensive mastery across ${strongNames || 'all evaluated concepts'} with ${accuracy}% accuracy. Proceed directly to ${nextTopics[0]} and advanced production challenges to reach ${targetNextLevel} status.`;
  }

  return {
    skill_level: skillLevel,
    strengths,
    weaknesses,
    starting_point: startingPoint,
    next_topics: nextTopics,
    practice_recommendations: practiceRecommendations,
    summary: summaryNarrative,
  };
}

module.exports = {
  generateQuestionsForSkill,
  generateNextAdaptiveQuestion,
  generateGatekeeperRecommendation,
  generatePersonalizedRecommendation,
  validatePersonalizedRecommendation,
  validateQuestionsResponse,
  validateSingleQuestion,
  isQuestionDuplicated,
  normalizeQuestion,
  dynamicSkillPools,
  domainCurricula,
};

