import type { Table, TableData } from './types';

/**
 * Trusted, hand-written demonstrations. The model can only pick one by id (and a variant id).
 * Every variant's SQL, and its `used` queries, run on the real SQLite engine (see tests/demos.test.ts).
 */
export interface DemoVariant {
  id: string;
  label: string;
  sql: string;
  /** Why this result looks the way it does. */
  note: string;
  /** Per table: SQL returning the first-column values of rows that take part in the result. */
  used?: Record<string, string>;
}
export interface Demo {
  id: string;
  title: string;
  concepts: string[];
  blurb: string;
  tables: Table[];
  data: TableData;
  variants: DemoVariant[];
  predict: { question: string; options: string[]; answer: number; why: string };
}

const int = (name: string, o: { primaryKey?: boolean } = {}) => ({ name, type: 'INTEGER' as const, ...o });
const txt = (name: string) => ({ name, type: 'TEXT' as const });

const employees: Table = { name: 'employees', columns: [int('id', { primaryKey: true }), txt('name'), int('dept_id'), int('salary')] };
const departments: Table = { name: 'departments', columns: [int('id', { primaryKey: true }), txt('name')] };
const staff: TableData = {
  employees: [[1, 'Ada', 1, 120], [2, 'Ben', 1, 90], [3, 'Cy', 2, 100], [4, 'Dot', null, 80], [5, 'Eli', 3, 70]],
  departments: [[1, 'Data'], [2, 'Web'], [4, 'Ops']],
};

export const DEMOS: Demo[] = [
  {
    id: 'filtering', title: 'Filtering rows with WHERE', concepts: ['comparison', 'logic'],
    blurb: 'WHERE keeps only the rows for which the condition is true. Try the variants, then switch rows off to see the result change.',
    tables: [employees], data: { employees: staff.employees },
    variants: [
      { id: 'gt', label: 'salary > 90', sql: 'SELECT name, salary FROM employees WHERE salary > 90;', note: 'Strictly greater: Ben (exactly 90) is out.', used: { employees: 'SELECT id FROM employees WHERE salary > 90' } },
      { id: 'ge', label: 'salary >= 90', sql: 'SELECT name, salary FROM employees WHERE salary >= 90;', note: 'Now the boundary value 90 is included.', used: { employees: 'SELECT id FROM employees WHERE salary >= 90' } },
      { id: 'or', label: 'dept 1 OR salary < 75', sql: 'SELECT name, dept_id, salary FROM employees WHERE dept_id = 1 OR salary < 75;', note: 'OR keeps a row when either side is true.', used: { employees: 'SELECT id FROM employees WHERE dept_id = 1 OR salary < 75' } },
    ],
    predict: { question: 'Which employees does WHERE salary BETWEEN 80 AND 100 return?', options: ['Ben, Cy, Dot', 'Ben, Cy', 'Ada, Ben, Cy, Dot'], answer: 0, why: 'BETWEEN includes both ends, so 80 (Dot), 90 (Ben) and 100 (Cy) all qualify.' },
  },
  {
    id: 'groupby', title: 'GROUP BY and HAVING', concepts: ['grouping', 'having', 'aggregates'],
    blurb: 'GROUP BY collapses rows into one row per group. WHERE filters rows before grouping; HAVING filters groups after.',
    tables: [employees], data: { employees: staff.employees },
    variants: [
      { id: 'count', label: 'count per dept', sql: 'SELECT dept_id, COUNT(*) AS people, AVG(salary) AS avg_salary FROM employees GROUP BY dept_id;', note: 'One row per dept_id. NULL forms its own group.', used: { employees: 'SELECT id FROM employees' } },
      { id: 'having', label: 'HAVING count > 1', sql: 'SELECT dept_id, COUNT(*) AS people FROM employees GROUP BY dept_id HAVING COUNT(*) > 1;', note: 'Groups with a single person are removed after grouping.', used: { employees: 'SELECT id FROM employees WHERE dept_id IN (SELECT dept_id FROM employees GROUP BY dept_id HAVING COUNT(*) > 1)' } },
      { id: 'where', label: 'WHERE then group', sql: 'SELECT dept_id, COUNT(*) AS people FROM employees WHERE salary >= 90 GROUP BY dept_id;', note: 'WHERE removed rows first, so the counts shrink.', used: { employees: 'SELECT id FROM employees WHERE salary >= 90' } },
    ],
    predict: { question: 'Can you write WHERE COUNT(*) > 1 to keep only big groups?', options: ['Yes', 'No: use HAVING, because WHERE runs before groups exist'], answer: 1, why: 'Aggregates are computed after WHERE. Filtering on an aggregate needs HAVING.' },
  },
  {
    id: 'joins', title: 'INNER JOIN vs LEFT JOIN', concepts: ['inner', 'outer', 'antijoin'],
    blurb: 'Switch the join type and watch which employees and departments survive. Dot has no department; Ops has no employee... and Eli points at a department that does not exist.',
    tables: [employees, departments], data: staff,
    variants: [
      { id: 'inner', label: 'INNER JOIN', sql: 'SELECT e.name AS employee, d.name AS department FROM employees e INNER JOIN departments d ON d.id = e.dept_id;', note: 'Only rows with a match on both sides survive. Dot and Eli disappear.', used: { employees: 'SELECT e.id FROM employees e JOIN departments d ON d.id = e.dept_id', departments: 'SELECT d.id FROM departments d JOIN employees e ON d.id = e.dept_id' } },
      { id: 'left', label: 'LEFT JOIN', sql: 'SELECT e.name AS employee, d.name AS department FROM employees e LEFT JOIN departments d ON d.id = e.dept_id;', note: 'Every employee is kept. Where there is no department, its columns are NULL.', used: { employees: 'SELECT id FROM employees', departments: 'SELECT d.id FROM departments d JOIN employees e ON d.id = e.dept_id' } },
      { id: 'anti', label: 'LEFT JOIN … IS NULL', sql: 'SELECT e.name AS employee FROM employees e LEFT JOIN departments d ON d.id = e.dept_id WHERE d.id IS NULL;', note: 'Keep the LEFT JOIN, then keep only rows where the match is missing: the "who has no department" pattern.', used: { employees: 'SELECT e.id FROM employees e LEFT JOIN departments d ON d.id = e.dept_id WHERE d.id IS NULL' } },
    ],
    predict: { question: 'With LEFT JOIN employees → departments, how many rows come back?', options: ['3', '5', '8'], answer: 1, why: 'Each employee matches at most one department, and unmatched employees are kept, so there is one row per employee: 5.' },
  },
  {
    id: 'nulls', title: 'NULL behaves differently', concepts: ['nulls', 'aggnulls', 'counting'],
    blurb: 'NULL means "unknown". Comparisons with NULL are never true, which surprises almost everyone once.',
    tables: [employees], data: { employees: staff.employees },
    variants: [
      { id: 'eq', label: '= NULL (wrong)', sql: 'SELECT name FROM employees WHERE dept_id = NULL;', note: 'Nothing equals NULL, not even NULL, so zero rows come back.', used: { employees: 'SELECT id FROM employees WHERE dept_id = NULL' } },
      { id: 'isnull', label: 'IS NULL', sql: 'SELECT name FROM employees WHERE dept_id IS NULL;', note: 'IS NULL is the correct test.', used: { employees: 'SELECT id FROM employees WHERE dept_id IS NULL' } },
      { id: 'count', label: 'COUNT(*) vs COUNT(col)', sql: 'SELECT COUNT(*) AS all_rows, COUNT(dept_id) AS with_dept FROM employees;', note: 'COUNT(column) skips NULLs; COUNT(*) counts rows.', used: { employees: 'SELECT id FROM employees' } },
      { id: 'notin', label: 'NOT IN trap', sql: 'SELECT name FROM employees WHERE id NOT IN (SELECT dept_id FROM employees);', note: 'The subquery list contains a NULL (Dot has no department), so NOT IN can never be true: zero rows, even though some ids are clearly absent. NOT EXISTS avoids this.', used: { employees: 'SELECT id FROM employees WHERE id NOT IN (SELECT dept_id FROM employees)' } },
    ],
    predict: { question: 'AVG(dept_id) over 1,1,2,NULL,3 equals…', options: ['1.4 (NULL counted as 0)', '1.75 (NULL ignored)'], answer: 1, why: 'Aggregates ignore NULL: (1+1+2+3)/4 = 1.75.' },
  },
  {
    id: 'subquery', title: 'Subqueries', concepts: ['subquery', 'scalar'],
    blurb: 'A subquery is a query used as a value or a list. Step through: first the inner result, then the outer filter.',
    tables: [employees], data: { employees: staff.employees },
    variants: [
      { id: 'inner', label: 'the inner query', sql: 'SELECT AVG(salary) AS avg_salary FROM employees;', note: 'The inner query alone returns one number.', used: { employees: 'SELECT id FROM employees' } },
      { id: 'outer', label: 'above average', sql: 'SELECT name, salary FROM employees WHERE salary > (SELECT AVG(salary) FROM employees);', note: 'The average (92) is computed once and used as the threshold.', used: { employees: 'SELECT id FROM employees WHERE salary > (SELECT AVG(salary) FROM employees)' } },
      { id: 'corr', label: 'above own dept average', sql: 'SELECT e.name, e.dept_id, e.salary FROM employees e WHERE e.salary > (SELECT AVG(x.salary) FROM employees x WHERE x.dept_id = e.dept_id);', note: 'Correlated: the inner query re-runs per outer row, comparing with colleagues in the same department.', used: { employees: 'SELECT e.id FROM employees e WHERE e.salary > (SELECT AVG(x.salary) FROM employees x WHERE x.dept_id = e.dept_id)' } },
    ],
    predict: { question: 'What does WHERE salary > (SELECT AVG(salary) FROM employees) return?', options: ['Employees above the company average', 'Employees above their own department average'], answer: 0, why: 'The inner query is not correlated, so it is one company-wide number.' },
  },
  {
    id: 'cte', title: 'CTEs (WITH)', concepts: ['cte'],
    blurb: 'A CTE names an intermediate result so a query reads top to bottom.',
    tables: [employees], data: { employees: staff.employees },
    variants: [
      { id: 'step1', label: 'step 1: the CTE', sql: 'WITH dept_avg AS (SELECT dept_id, AVG(salary) AS avg_salary FROM employees GROUP BY dept_id)\nSELECT * FROM dept_avg;', note: 'dept_avg is a named table that exists only for this statement.', used: { employees: 'SELECT id FROM employees' } },
      { id: 'step2', label: 'step 2: use it', sql: 'WITH dept_avg AS (SELECT dept_id, AVG(salary) AS avg_salary FROM employees GROUP BY dept_id)\nSELECT e.name, e.salary, d.avg_salary FROM employees e JOIN dept_avg d ON d.dept_id = e.dept_id WHERE e.salary > d.avg_salary;', note: 'Join the named result back to the rows and compare. Same answer as the correlated subquery, easier to read.', used: { employees: 'SELECT e.id FROM employees e JOIN (SELECT dept_id, AVG(salary) a FROM employees GROUP BY dept_id) d ON d.dept_id = e.dept_id WHERE e.salary > d.a' } },
    ],
    predict: { question: 'Can a CTE be used in more than one place in the same statement?', options: ['Yes', 'No, only once'], answer: 0, why: 'Yes: you can reference it several times, which is a big readability win.' },
  },
  {
    id: 'window', title: 'Window functions and ranking', concepts: ['windows', 'ranking'],
    blurb: 'Window functions compute per row without collapsing rows. Compare how ties are numbered by each ranking function.',
    tables: [employees], data: { employees: [[1, 'Ada', 1, 120], [2, 'Ben', 1, 90], [3, 'Cy', 1, 90], [4, 'Dot', 2, 80], [5, 'Eli', 2, 70]] },
    variants: [
      { id: 'rownum', label: 'ROW_NUMBER', sql: 'SELECT name, dept_id, salary, ROW_NUMBER() OVER (PARTITION BY dept_id ORDER BY salary DESC) AS n FROM employees;', note: 'Always 1,2,3…: tied salaries get different numbers (arbitrarily).', used: { employees: 'SELECT id FROM employees' } },
      { id: 'rank', label: 'RANK', sql: 'SELECT name, dept_id, salary, RANK() OVER (PARTITION BY dept_id ORDER BY salary DESC) AS r FROM employees;', note: 'Ties share a rank and the next rank is skipped (1,2,2,4).', used: { employees: 'SELECT id FROM employees' } },
      { id: 'dense', label: 'DENSE_RANK', sql: 'SELECT name, dept_id, salary, DENSE_RANK() OVER (PARTITION BY dept_id ORDER BY salary DESC) AS r FROM employees;', note: 'Ties share a rank and no number is skipped (1,2,2,3).', used: { employees: 'SELECT id FROM employees' } },
      { id: 'running', label: 'running total', sql: 'SELECT name, salary, SUM(salary) OVER (ORDER BY id) AS running FROM employees;', note: 'Each row sees the sum of all rows up to itself.', used: { employees: 'SELECT id FROM employees' } },
    ],
    predict: { question: 'Salaries in one dept are 120, 90, 90. What does RANK() give the last row?', options: ['2', '3', '1'], answer: 0, why: 'Tied rows share a rank, so both 90s get 2. The next distinct salary would get 4, because RANK skips numbers after a tie.' },
  },
  {
    id: 'patterns', title: 'Interview pattern: top N per group', concepts: ['ranking', 'windows', 'patterns'],
    blurb: 'A classic: "the highest paid employee in each department". Several correct approaches; compare them.',
    tables: [employees], data: { employees: [[1, 'Ada', 1, 120], [2, 'Ben', 1, 90], [3, 'Cy', 2, 100], [4, 'Dot', 2, 100], [5, 'Eli', 3, 70]] },
    variants: [
      { id: 'rank', label: 'RANK = 1', sql: 'SELECT name, dept_id, salary FROM (SELECT *, RANK() OVER (PARTITION BY dept_id ORDER BY salary DESC) AS r FROM employees) WHERE r = 1;', note: 'Keeps ties: both Cy and Dot appear for dept 2.', used: { employees: 'SELECT id FROM (SELECT *, RANK() OVER (PARTITION BY dept_id ORDER BY salary DESC) AS r FROM employees) WHERE r = 1' } },
      { id: 'rownum', label: 'ROW_NUMBER = 1', sql: 'SELECT name, dept_id, salary FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY dept_id ORDER BY salary DESC, id) AS r FROM employees) WHERE r = 1;', note: 'Exactly one per department; the tie is broken by id.', used: { employees: 'SELECT id FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY dept_id ORDER BY salary DESC, id) AS r FROM employees) WHERE r = 1' } },
      { id: 'max', label: 'join to MAX', sql: 'SELECT e.name, e.dept_id, e.salary FROM employees e JOIN (SELECT dept_id, MAX(salary) AS m FROM employees GROUP BY dept_id) x ON x.dept_id = e.dept_id AND x.m = e.salary;', note: 'Same answer as RANK here, without window functions.', used: { employees: 'SELECT e.id FROM employees e JOIN (SELECT dept_id, MAX(salary) AS m FROM employees GROUP BY dept_id) x ON x.dept_id = e.dept_id AND x.m = e.salary' } },
    ],
    predict: { question: 'If the question says "the" top earner per department and there is a tie, what should you do?', options: ['Pick RANK and hope', 'Ask whether ties should all be returned, then choose RANK or ROW_NUMBER'], answer: 1, why: 'Clarifying tie behaviour is exactly what interviewers look for.' },
  },
];

export const demoById = (id: string) => DEMOS.find((d) => d.id === id);
