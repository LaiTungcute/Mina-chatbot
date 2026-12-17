import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workerRoot = path.resolve(__dirname, '..');
const defaultSqlitePath = path.resolve(workerRoot, '..', 'backend', 'data', 'aurora.db');

const positionalArgs = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const sqliteArg = positionalArgs[0];
const sqlitePath = sqliteArg ? path.resolve(sqliteArg) : defaultSqlitePath;

const isRemote = process.argv.includes('--remote');
const modeFlag = isRemote ? '--remote' : '--local';

if (!fs.existsSync(sqlitePath)) {
  console.error(`Không tìm thấy SQLite nguồn: ${sqlitePath}`);
  process.exit(1);
}

const sqliteDb = new DatabaseSync(sqlitePath, { readOnly: true });
let sourceCounts;
try {
  sourceCounts = {
    conversations: Number(sqliteDb.prepare('SELECT COUNT(*) AS c FROM conversations').get().c),
    messages: Number(sqliteDb.prepare('SELECT COUNT(*) AS c FROM messages').get().c),
    settings: Number(sqliteDb.prepare('SELECT COUNT(*) AS c FROM settings').get().c),
    usage_daily: Number(sqliteDb.prepare('SELECT COUNT(*) AS c FROM usage_daily').get().c),
  };
} finally {
  sqliteDb.close();
}

const verifySql =
  'SELECT (SELECT COUNT(*) FROM conversations) AS conversations, (SELECT COUNT(*) FROM messages) AS messages, (SELECT COUNT(*) FROM settings) AS settings, (SELECT COUNT(*) FROM usage_daily) AS usage_daily, (SELECT COUNT(*) FROM messages m LEFT JOIN conversations c ON c.id = m.conversation_id WHERE c.id IS NULL) AS orphaned_messages;';

const localWranglerBin = path.join(workerRoot, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
let rawStdout;
if (fs.existsSync(localWranglerBin)) {
  rawStdout = execFileSync(
    process.execPath,
    [localWranglerBin, 'd1', 'execute', 'DB', modeFlag, '--json', '--command', verifySql],
    { cwd: workerRoot, encoding: 'utf8' },
  );
} else if (process.platform === 'win32') {
  rawStdout = execFileSync(
    process.env.ComSpec || 'cmd.exe',
    ['/d', '/s', '/c', 'npx.cmd', 'wrangler', 'd1', 'execute', 'DB', modeFlag, '--json', '--command', verifySql],
    { cwd: workerRoot, encoding: 'utf8' },
  );
} else {
  rawStdout = execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', 'DB', modeFlag, '--json', '--command', verifySql],
    { cwd: workerRoot, encoding: 'utf8' },
  );
}

const jsonStart = rawStdout.indexOf('[');
const parsed = JSON.parse(jsonStart >= 0 ? rawStdout.slice(jsonStart) : rawStdout);
const row = parsed?.[0]?.results?.[0];
if (!row) {
  console.error('Không đọc được kết quả kiểm tra từ D1:', rawStdout);
  process.exit(1);
}

const d1Counts = {
  conversations: Number(row.conversations),
  messages: Number(row.messages),
  settings: Number(row.settings),
  usage_daily: Number(row.usage_daily),
  orphaned_messages: Number(row.orphaned_messages),
};

console.log(`=== ĐỐI CHIẾU TOÀN VẸN DỮ LIỆU SQLITE vs D1 (${modeFlag}) ===`);
console.log('SQLite nguồn:', sourceCounts);
console.log('Cloudflare D1:', d1Counts);

const mismatch =
  sourceCounts.conversations !== d1Counts.conversations ||
  sourceCounts.messages !== d1Counts.messages ||
  sourceCounts.settings !== d1Counts.settings ||
  sourceCounts.usage_daily !== d1Counts.usage_daily ||
  d1Counts.orphaned_messages !== 0;

if (mismatch) {
  console.error('CẢNH BÁO: Số lượng bản ghi chưa khớp hoặc có tin nhắn mồ côi!');
  process.exit(1);
}

console.log('KẾT LUẬN: Toàn bộ số lượng bản ghi khớp 100% và không có lỗi khóa ngoại.');
