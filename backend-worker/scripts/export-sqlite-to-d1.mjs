import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workerRoot = path.resolve(__dirname, '..');
const defaultSqlitePath = path.resolve(workerRoot, '..', 'backend', 'data', 'aurora.db');
const outputPath = path.resolve(workerRoot, '.generated', 'import-aurora.sql');

const sqlitePath = process.argv[2] ? path.resolve(process.argv[2]) : defaultSqlitePath;

if (!fs.existsSync(sqlitePath)) {
  console.error(`Không tìm thấy file SQLite nguồn: ${sqlitePath}`);
  process.exit(1);
}

function sqlVal(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'NULL';
  }
  const str = String(value);
  return `'${str.replace(/'/g, "''")}'`;
}

const db = new DatabaseSync(sqlitePath, { readOnly: true });

try {
  const settingsRows = db
    .prepare(
      'SELECT id, selected_model, system_instruction, temperature, max_output_tokens, theme, updated_at FROM settings',
    )
    .all();
  const usageRows = db
    .prepare('SELECT usage_date, request_count FROM usage_daily ORDER BY usage_date ASC')
    .all();
  const convRows = db
    .prepare(
      'SELECT id, title, model, system_instruction, created_at, updated_at FROM conversations ORDER BY created_at ASC',
    )
    .all();
  const msgRows = db
    .prepare(
      'SELECT id, conversation_id, role, content, model, rating, error, created_at FROM messages ORDER BY created_at ASC, rowid ASC',
    )
    .all();

  const lines = [
    '-- File SQL xuất từ SQLite sang Cloudflare D1 (có thể chạy lại an toàn, không dùng BEGIN/COMMIT hay PRAGMA để tương thích D1)',
    '',
  ];

  for (const row of settingsRows) {
    lines.push(
      `INSERT INTO settings (id, selected_model, system_instruction, temperature, max_output_tokens, theme, updated_at) VALUES (${sqlVal(row.id)}, ${sqlVal(row.selected_model)}, ${sqlVal(row.system_instruction)}, ${sqlVal(row.temperature)}, ${sqlVal(row.max_output_tokens)}, ${sqlVal(row.theme)}, ${sqlVal(row.updated_at)}) ON CONFLICT(id) DO UPDATE SET selected_model = excluded.selected_model, system_instruction = excluded.system_instruction, temperature = excluded.temperature, max_output_tokens = excluded.max_output_tokens, theme = excluded.theme, updated_at = excluded.updated_at;`,
    );
  }

  for (const row of usageRows) {
    lines.push(
      `INSERT INTO usage_daily (usage_date, request_count) VALUES (${sqlVal(row.usage_date)}, ${sqlVal(row.request_count)}) ON CONFLICT(usage_date) DO UPDATE SET request_count = MAX(usage_daily.request_count, excluded.request_count);`,
    );
  }

  for (const row of convRows) {
    lines.push(
      `INSERT INTO conversations (id, title, model, system_instruction, created_at, updated_at) VALUES (${sqlVal(row.id)}, ${sqlVal(row.title)}, ${sqlVal(row.model)}, ${sqlVal(row.system_instruction)}, ${sqlVal(row.created_at)}, ${sqlVal(row.updated_at)}) ON CONFLICT(id) DO UPDATE SET title = excluded.title, model = excluded.model, system_instruction = excluded.system_instruction, updated_at = excluded.updated_at;`,
    );
  }

  for (const row of msgRows) {
    lines.push(
      `INSERT INTO messages (id, conversation_id, role, content, model, rating, error, created_at) VALUES (${sqlVal(row.id)}, ${sqlVal(row.conversation_id)}, ${sqlVal(row.role)}, ${sqlVal(row.content)}, ${sqlVal(row.model)}, ${sqlVal(row.rating)}, ${sqlVal(row.error)}, ${sqlVal(row.created_at)}) ON CONFLICT(id) DO UPDATE SET content = excluded.content, model = excluded.model, rating = excluded.rating, error = excluded.error;`,
    );
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${lines.join('\n')}\n`, 'utf8');

  console.log('=== XUẤT DỮ LIỆU SQLITE -> D1 THÀNH CÔNG ===');
  console.log(`Nguồn SQLite (chỉ đọc): ${sqlitePath}`);
  console.log(`File SQL đầu ra:        ${outputPath}`);
  console.log(`Số lượng bản ghi:`);
  console.log(`  - settings:      ${settingsRows.length}`);
  console.log(`  - usage_daily:   ${usageRows.length}`);
  console.log(`  - conversations: ${convRows.length}`);
  console.log(`  - messages:      ${msgRows.length}`);
} finally {
  db.close();
}
