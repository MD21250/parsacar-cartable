const PILOT_ENVIRONMENTS = new Set(["pilot-uat", "pilot-real", "restore-rehearsal"]);
const SESSION_COOKIE = "parsacar_session";
const PBKDF2_ITERATIONS = 100_000;

export function isPilotOperationsEnvironment(env) {
  return PILOT_ENVIRONMENTS.has(String(env?.RUNTIME_ENVIRONMENT || ""));
}

function privateJson(payload, status = 200, headers = {}) {
  return Response.json(payload, {
    status,
    headers: { "cache-control": "private, no-store, max-age=0", vary: "cookie", ...headers },
  });
}

function validOrigin(request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

function tokenFromRequest(request) {
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === SESSION_COOKIE) return value.join("=") || null;
  }
  return null;
}

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlBytes(value) {
  const padded = String(value).replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(String(value).length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

async function sessionRow(request, db) {
  const token = tokenFromRequest(request);
  if (!token) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return db.prepare(`SELECT session.token_hash,session.person_id,person.full_name,person.role,person.access_level,
    COALESCE(security.password_change_required,0) AS password_change_required
    FROM auth_sessions session JOIN people person ON person.id=session.person_id AND person.active=1
    LEFT JOIN pilot_account_security security ON security.person_id=person.id
    WHERE session.token_hash=? AND session.expires_at>CURRENT_TIMESTAMP`)
    .bind(base64Url(new Uint8Array(digest))).first();
}

function publicPilotUser(row) {
  return {
    id: String(row.person_id),
    fullName: String(row.full_name),
    role: String(row.role),
    accessLevel: String(row.access_level),
    canViewFinancial: false,
    canManageTasks: true,
    canViewAllTasks: true,
    canViewAllVehicles: true,
  };
}

export async function pilotPasswordChangeRequired(request, env) {
  if (!isPilotOperationsEnvironment(env)) return false;
  const row = await sessionRow(request, env.DB);
  return Boolean(Number(row?.password_change_required || 0));
}

async function derivePassword(password, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2", hash: "SHA-256", salt: base64UrlBytes(salt).buffer, iterations: PBKDF2_ITERATIONS,
  }, key, 256);
  return new Uint8Array(bits);
}

function equalBytes(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

async function changePassword(request, env) {
  if (!validOrigin(request)) return privateJson({ error: "درخواست نامعتبر است" }, 403);
  const session = await sessionRow(request, env.DB);
  if (!session) return privateJson({ error: "برای ادامه وارد حساب کاربری شوید" }, 401);
  let body;
  try { body = await request.json(); } catch { return privateJson({ error: "اطلاعات ارسال‌شده معتبر نیست" }, 400); }
  const currentPassword = String(body?.currentPassword || "");
  const nextPassword = String(body?.nextPassword || "");
  if (nextPassword.length < 12 || nextPassword.length > 256) {
    return privateJson({ error: "رمز جدید باید دست‌کم ۱۲ نویسه باشد" }, 400);
  }
  if (currentPassword === nextPassword) return privateJson({ error: "رمز جدید باید با رمز موقت متفاوت باشد" }, 400);
  const auth = await env.DB.prepare("SELECT username,password_salt,password_hash FROM auth_users WHERE person_id=? AND active=1")
    .bind(session.person_id).first();
  if (!auth) return privateJson({ error: "حساب فعال پیدا نشد" }, 409);
  const verified = equalBytes(await derivePassword(currentPassword, auth.password_salt), base64UrlBytes(auth.password_hash));
  if (!verified) return privateJson({ error: "رمز فعلی نادرست است" }, 401);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePassword(nextPassword, base64Url(salt));
  const changedAt = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE auth_users SET password_salt=?,password_hash=? WHERE username=? AND person_id=?")
      .bind(base64Url(salt), base64Url(hash), auth.username, session.person_id),
    env.DB.prepare(`UPDATE pilot_account_security SET password_change_required=0,password_changed_at=?,updated_at=?
      WHERE person_id=? AND password_change_required=1`).bind(changedAt, changedAt, session.person_id),
    env.DB.prepare("DELETE FROM auth_sessions WHERE person_id=? AND token_hash<>?")
      .bind(session.person_id, session.token_hash),
    env.DB.prepare(`INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json)
      VALUES (?,'تغییر رمز یک‌بارمصرف','auth_user',?,'{"passwordChangeRequired":false}')`)
      .bind(String(session.person_id), String(session.person_id)),
  ]);
  return privateJson({ ok: true, landingPath: "/operations-v18" });
}

export async function handlePilotAuth(request, env, legacyFetch) {
  if (!isPilotOperationsEnvironment(env)) return null;
  const url = new URL(request.url);
  if (url.pathname === "/api/auth/password" && request.method === "POST") return changePassword(request, env);
  if (url.pathname === "/api/session" && request.method === "GET") {
    const row = await sessionRow(request, env.DB);
    if (!row) return privateJson({ error: "برای ادامه وارد حساب کاربری شوید" }, 401);
    return privateJson({
      user: publicPilotUser(row), identityStatus: "password",
      passwordChangeRequired: Boolean(Number(row.password_change_required)),
      landingPath: Number(row.password_change_required) ? "/change-password" : "/operations-v18",
      environment: String(env.RUNTIME_ENVIRONMENT),
    });
  }
  if (url.pathname === "/api/auth/login" && request.method === "POST") {
    let username = "";
    try { username = String((await request.clone().json())?.username || "").trim().toLowerCase(); } catch {}
    const response = await legacyFetch(request);
    if (!response.ok) return response;
    const row = await env.DB.prepare(`SELECT person.id AS person_id,person.full_name,person.role,person.access_level,
      COALESCE(security.password_change_required,0) AS password_change_required
      FROM auth_users auth JOIN people person ON person.id=auth.person_id AND person.active=1
      LEFT JOIN pilot_account_security security ON security.person_id=person.id
      WHERE lower(auth.username)=? AND auth.active=1`).bind(username).first();
    if (!row) return privateJson({ error: "حساب عملیاتی فعال پیدا نشد" }, 403);
    const headers = Object.fromEntries(response.headers.entries());
    return privateJson({
      user: publicPilotUser(row),
      passwordChangeRequired: Boolean(Number(row.password_change_required)),
      landingPath: Number(row.password_change_required) ? "/change-password" : "/operations-v18",
      environment: String(env.RUNTIME_ENVIRONMENT),
    }, 200, headers);
  }
  return null;
}

const allowedPilotApis = ["/api/auth/login", "/api/auth/logout", "/api/auth/password", "/api/session"];
export function pilotApiAllowed(pathname) {
  return allowedPilotApis.includes(pathname) || pathname === "/api/p0" || pathname.startsWith("/api/p0/")
    || pathname === "/api/r1/g02" || pathname.startsWith("/api/r1/g02/");
}

export function pilotForbiddenApi(pathname) {
  return pathname.startsWith("/api/") && !pilotApiAllowed(pathname);
}

export function pilotForbiddenPage(pathname) {
  return ["/manager-v18", "/finance-v18", "/r1-g01-v1", "/r1-g03-v1", "/r1-g04-v1", "/r1-g05-v20",
    "/users", "/settings", "/sepidar"].some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

