const FORBIDDEN_NORMALIZED_KEYS = new Set([
  'email',
  'emailnormalized',
  'ip',
  'clientip',
  'iphash',
  'saltediphash',
  'saltediphashatconsent',
  'token',
  'doitoken',
  'doitokenhash',
  'unsubscribetoken',
  'unsubscribetokenhash',
  'rawtoken',
  'rawdoitoken',
  'rawunsubtoken',
  'authorization',
  'cookie',
  'setcookie',
  'xforwardedfor',
  'secret',
  'hmacsecret',
  'password',
  'apikey',
  'env',
  'environment',
  'headers',
  'httpheaders',
  'args',
  'command',
  'url',
  'serverurl',
  'httpurl',
  'remoteurl',
  'rawconfig',
  'rawbody',
  'payload',
  'body',
  'unmatched',
  'queries',
  'identifiers',
  'entries',
  'dsn',
  'connectionstring',
  'credentials',
  'creds',
  'bearer',
  'privatekey',
  'accesskey',
  'clientsecret',
  'filepath',
  'cwd',
  'homedir',
  'username',
  'oauth',
  'sessiontoken',
  'xapikey',
  'packageid',
  'urloriginpath',
]);

function isForbiddenKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_]/g, '');
  return FORBIDDEN_NORMALIZED_KEYS.has(normalized);
}

function sanitizeValue(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value;
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') return value;
  if (t === 'bigint') return value.toString();
  if (t !== 'object') return String(value);

  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) return { name: value.name, message: value.message };

  const obj = value as object;
  if (seen.has(obj)) return '[Circular]';
  seen.add(obj);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, seen));
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isForbiddenKey(k)) continue;
    if (v === undefined) continue;
    out[k] = sanitizeValue(v, seen);
  }
  return out;
}

export function logEvent(event: string, data?: Record<string, unknown>): void {
  const seen = new WeakSet<object>();
  const sanitized = data ? (sanitizeValue(data, seen) as Record<string, unknown>) : {};
  if (sanitized && typeof sanitized === 'object') {
    delete sanitized.ts;
    delete sanitized.event;
  }
  const entry = {
    ts: new Date().toISOString(),
    event,
    ...sanitized,
  };
  console.log(JSON.stringify(entry));
}
