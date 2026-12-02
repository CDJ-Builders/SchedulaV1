const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

function runNode(script, overrides) {
  const env = {
    ...process.env,
    NODE_ENV: 'development',
    LOCAL_DEV_MODE: 'true',
    ...overrides
  };
  return execFileSync(process.execPath, ['-e', script], {
    cwd: require('node:path').join(__dirname, '..'),
    env,
    encoding: 'utf8'
  }).trim();
}

test('local development mode is forced off in production', () => {
  const enabledLocally = runNode("console.log(require('./config/env').LOCAL_DEV_MODE)");
  const disabledInProduction = runNode(
    "console.log(require('./config/env').LOCAL_DEV_MODE)",
    {
      NODE_ENV: 'production',
      JWT_SECRET: 'test-secret',
      JWT_REFRESH_SECRET: 'test-refresh-secret',
      ENCRYPTION_KEY: 'test-encryption-key'
    }
  );

  assert.equal(enabledLocally, 'true');
  assert.equal(disabledInProduction, 'false');
});

test('local development mode does not initialize or verify SMTP', () => {
  const output = runNode(
    "require('./utils/email').verifySmtp().then(value => console.log(JSON.stringify(value)))",
    {
      SMTP_HOST: 'smtp.example.test',
      SMTP_USER: 'test-user',
      SMTP_PASS: 'test-password',
      SMTP_PORT: '587'
    }
  );

  assert.match(output, /null$/);
  assert.doesNotMatch(output, /SMTP Transporter initialized/);
});

test('signup returns the mock verification PIN only in local development mode', () => {
  const script = `
    const databasePath = require.resolve('./config/database');
    const emailPath = require.resolve('./utils/email');
    require.cache[databasePath] = {
      id: databasePath,
      filename: databasePath,
      loaded: true,
      exports: { pool: { query: async sql => sql.startsWith('SELECT 1 FROM users')
        ? { rows: [] }
        : { rowCount: 1 } } }
    };
    require.cache[emailPath] = {
      id: emailPath,
      filename: emailPath,
      loaded: true,
      exports: { sendSignupPinEmail: async () => {}, sendResetPinEmail: async () => {} }
    };
    require('./services/authService').signup('test@example.invalid', 'StrongPass1')
      .then(result => console.log(JSON.stringify(result)));
  `;
  const localResult = JSON.parse(runNode(script));
  const productionResult = JSON.parse(runNode(script, {
    NODE_ENV: 'production',
    JWT_SECRET: 'test-secret',
    JWT_REFRESH_SECRET: 'test-refresh-secret',
    ENCRYPTION_KEY: 'test-encryption-key'
  }));

  assert.match(localResult.devPin, /^\d{6}$/);
  assert.equal(Object.hasOwn(productionResult, 'devPin'), false);
});
