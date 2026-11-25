// Throwaway project root for tests that run turns: keeps Katman memory writes out of the real repo.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const TMP_PROJECT = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-test-project-'));
process.on('exit', () => { try { fs.rmSync(TMP_PROJECT, { recursive: true, force: true }) } catch {} });
module.exports = { TMP_PROJECT };
