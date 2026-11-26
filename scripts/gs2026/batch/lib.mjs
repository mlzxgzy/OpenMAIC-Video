/**
 * 批量生产脚本的公共件：参数、Cookie、API 调用与日志。
 *
 * 这些脚本只走课程台的公开接口，不碰数据库；Cookie 来自 --cookie 或
 * COURSE_DESK_COOKIE 环境变量（浏览器 Application → Cookies → anonymous_id）。
 */
export const BASE = process.env.COURSE_DESK_BASE?.trim() || 'http://127.0.0.1:3000';

export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      out._.push(token);
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      out[key] = next;
      i += 1;
    } else {
      out[key] = true;
    }
  }
  return out;
}

export function cookieOf(args) {
  const value = typeof args.cookie === 'string' ? args.cookie : process.env.COURSE_DESK_COOKIE;
  if (!value) {
    console.error('缺少 Cookie：传 --cookie "anonymous_id=…" 或设 COURSE_DESK_COOKIE。');
    process.exit(2);
  }
  return value;
}

export async function api(path, { cookie, method = 'GET', body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      cookie,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  const text = await res.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = { raw: text };
  }
  if (!res.ok) {
    const message = payload?.error?.message || payload?.error || res.statusText;
    throw new Error(`${method} ${path} → ${res.status}: ${message}`);
  }
  return payload;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function stamp() {
  return new Date().toISOString().slice(11, 19);
}

export function log(message) {
  console.log(`[${stamp()}] ${message}`);
}
