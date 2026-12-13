import { Buffer } from "node:buffer";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import type { googleStore } from "./google-store.ts";
import { appCreatedScope } from "../google-calendar.ts";

export const googleScopes = [
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.events.readonly",
];
export type GoogleConsent = "read" | "sync";
const scopesFor = (consent: GoogleConsent) =>
  consent === "sync" ? [...googleScopes, appCreatedScope] : googleScopes;
export const qaUrl = "https://mfpaslmieuhdradwvynv.supabase.co";
export const localCallback = "http://127.0.0.1:3000/api/google/callback";
const stateLifetime = 600_000;
const tokenEndpoint = "https://oauth2.googleapis.com/token";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("base64url");
const nonce = () => randomBytes(32).toString("base64url");

export class GoogleAuthError extends Error {
  readonly status: number;
  constructor(code: string, status = 400) {
    super(code);
    this.status = status;
  }
}
export type GoogleConfig = {
  clientId: string;
  secret: string;
  redirect: string;
  key: Buffer;
};
export const productionDb = "https://mwqbkkzzgxjoddhlfzhc.supabase.co";
export const productionCallback =
  "https://fieldwork-personal-beta.netlify.app/api/google/callback";
export function googleEnvironment(env: Record<string, string | undefined>) {
  if (
    env.FIELDWORK_GOOGLE_ENV === "production" &&
    env.NEXT_PUBLIC_SUPABASE_URL === productionDb &&
    env.GOOGLE_REDIRECT_URI === productionCallback &&
    (!env.CONTEXT || env.CONTEXT === "production") &&
    (!env.BRANCH || env.BRANCH === "production")
  )
    return { url: productionDb, redirect: productionCallback };
  if (
    (!env.FIELDWORK_GOOGLE_ENV || env.FIELDWORK_GOOGLE_ENV === "qa") &&
    env.NEXT_PUBLIC_SUPABASE_URL === qaUrl &&
    env.GOOGLE_REDIRECT_URI === localCallback
  )
    return { url: qaUrl, redirect: localCallback };
  return null;
}
const callbackUrl = new URL(localCallback);
export function isGoogleQATarget(request: Request) {
  const incoming = new URL(request.url);
  // NextRequest normalizes IPv4 loopback to localhost. The original HTTP Host
  // still identifies the exact QA origin registered with the provider.
  return (
    request.headers.get("host") === callbackUrl.host &&
    incoming.protocol === callbackUrl.protocol &&
    incoming.port === callbackUrl.port &&
    (incoming.hostname === callbackUrl.hostname ||
      incoming.hostname === "localhost")
  );
}
export function matchesGoogleHost(request: Request, redirect = localCallback) {
  if (redirect === localCallback) return isGoogleQATarget(request);
  if (redirect !== productionCallback) return false;
  const expected = new URL(redirect);
  return (
    request.headers.get("host") === expected.host &&
    new URL(request.url).origin === expected.origin
  );
}
export function checkGoogleOrigin(request: Request, redirect = localCallback) {
  const origin = new URL(redirect).origin;
  if (
    !matchesGoogleHost(request, redirect) ||
    (request.method === "POST" && request.headers.get("origin") !== origin) ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    throw new GoogleAuthError("invalid_origin", 403);
}
export function googleConfig(
  env: Record<string, string | undefined>,
): GoogleConfig | null {
  const target = googleEnvironment(env);
  if (
    !target ||
    !env.GOOGLE_CLIENT_ID ||
    !env.GOOGLE_CLIENT_SECRET ||
    !env.GOOGLE_TOKEN_ENCRYPTION_KEY
  )
    return null;
  const key = Buffer.from(env.GOOGLE_TOKEN_ENCRYPTION_KEY, "base64");
  if (
    key.length !== 32 ||
    key.toString("base64") !== env.GOOGLE_TOKEN_ENCRYPTION_KEY
  )
    return null;
  return {
    clientId: env.GOOGLE_CLIENT_ID,
    secret: env.GOOGLE_CLIENT_SECRET,
    redirect: target.redirect,
    key,
  };
}
// Separate purposes and owners even when records use the same encryption key.
export function seal(value: string, purpose: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from("fieldwork-google:v1:" + purpose));
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64url"),
    data.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
  ].join(".");
}
export function unseal(value: string, purpose: string, key: Buffer): string {
  try {
    const [version, iv, data, tag, extra] = value.split(".");
    if (version !== "v1" || !iv || !data || !tag || extra !== undefined)
      throw Error();
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(iv, "base64url"),
      { authTagLength: 16 },
    );
    decipher.setAAD(Buffer.from("fieldwork-google:v1:" + purpose));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(data, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new GoogleAuthError("invalid_credential", 400);
  }
}
export type Store = ReturnType<typeof googleStore>;
export async function startGoogle(
  config: GoogleConfig,
  owner: string,
  store: Pick<Store, "begin">,
  now = Date.now(),
  consent: GoogleConsent = "read",
) {
  const binding = nonce(),
    verifier = nonce(),
    expires = now + stateLifetime;
  const state = seal(
    JSON.stringify({ owner, expires, consent, salt: nonce() }),
    "state",
    config.key,
  );
  const stateHash = hash(state);
  await store.begin(
    stateHash,
    hash(binding),
    seal(verifier, owner + ":pkce:" + stateHash, config.key),
    new Date(expires).toISOString(),
  );
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirect,
    response_type: "code",
    scope: scopesFor(consent).join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: hash(verifier),
    code_challenge_method: "S256",
  }).toString();
  return { binding, stateHash, url: url.href };
}
export function readGoogleState(
  state: string,
  config: GoogleConfig,
  now = Date.now(),
) {
  if (!state || state.length > 2000) throw new GoogleAuthError("invalid_state");
  const {
    owner,
    expires,
    consent = "read",
  } = JSON.parse(unseal(state, "state", config.key));
  if (
    (consent !== "read" && consent !== "sync") ||
    typeof owner !== "string" ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(owner) ||
    !Number.isSafeInteger(expires) ||
    expires <= now ||
    expires > now + stateLifetime
  )
    throw new GoogleAuthError("invalid_state");
  return { owner, stateHash: hash(state), consent: consent as GoogleConsent };
}
export async function claimGoogleAttempt(
  store: Pick<Store, "consume">,
  owner: string,
  stateHash: string,
  binding: string,
  config: GoogleConfig,
) {
  if (!/^[a-zA-Z0-9_-]{43}$/.test(binding))
    throw new GoogleAuthError("invalid_state");
  const cipher = await store.consume(stateHash, hash(binding));
  if (!cipher) throw new GoogleAuthError("invalid_state");
  return unseal(cipher, owner + ":pkce:" + stateHash, config.key);
}
type Tokens = {
  access: string;
  refresh: string;
  expires: number;
  grantedAt?: number;
  refreshExpiresAt?: number;
  scopes: string[];
};
export async function stageGoogleGrant(
  store: Pick<Store, "stage">,
  owner: string,
  stateHash: string,
  binding: string,
  code: string,
  key: Buffer,
) {
  const codeCipher = seal(code, owner + ":code:" + stateHash, key);
  if (!(await store.stage(stateHash, hash(binding), codeCipher)))
    throw new GoogleAuthError("invalid_state");
}
export async function claimGoogleGrant(
  store: Pick<Store, "claimStaged">,
  owner: string,
  stateHash: string,
  binding: string,
  key: Buffer,
) {
  const grant = await store.claimStaged(stateHash, hash(binding));
  if (!grant) throw new GoogleAuthError("invalid_state");
  return {
    code: unseal(grant.codeCipher, owner + ":code:" + stateHash, key),
    verifier: unseal(grant.verifierCipher, owner + ":pkce:" + stateHash, key),
  };
}
async function requestTokens(
  config: GoogleConfig,
  params: Record<string, string>,
  consent: GoogleConsent,
  previous?: Tokens,
  deadline?: AbortSignal,
): Promise<Tokens> {
  const response = await fetch(tokenEndpoint, {
    method: "POST",
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.secret,
      ...params,
    }),
    redirect: "error",
    cache: "no-store",
    signal: deadline
      ? AbortSignal.any([deadline, AbortSignal.timeout(15_000)])
      : AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    if (error?.error === "invalid_grant")
      throw new GoogleAuthError("reconnect_required", 409);
    throw new GoogleAuthError("token_unavailable", 502);
  }
  const data = await response.json();
  const scope: unknown = data.scope;
  const scopes =
    typeof scope === "string"
      ? [...new Set(scope.split(/\s+/).filter(Boolean))]
      : (previous?.scopes ?? []);
  const expected = scopesFor(consent);
  if (
    scopes.length !== expected.length ||
    !expected.every((scope) => scopes.includes(scope))
  )
    throw new GoogleAuthError("scope_mismatch", 403);
  const refresh = data.refresh_token ?? previous?.refresh;
  if (
    typeof data.access_token !== "string" ||
    !data.access_token ||
    typeof refresh !== "string" ||
    !refresh ||
    !Number.isFinite(data.expires_in) ||
    data.expires_in <= 0 ||
    String(data.token_type).toLowerCase() !== "bearer"
  )
    throw new GoogleAuthError("incomplete_grant", 409);
  return {
    access: data.access_token,
    refresh,
    expires: Date.now() + data.expires_in * 1000,
    grantedAt: previous ? previous.grantedAt : Date.now(),
    refreshExpiresAt:
      Number.isFinite(data.refresh_token_expires_in) &&
      data.refresh_token_expires_in > 0
        ? Date.now() + data.refresh_token_expires_in * 1000
        : previous?.refreshExpiresAt,
    scopes,
  };
}
const encryptTokens = (tokens: Tokens, config: GoogleConfig, owner: string) =>
  seal(JSON.stringify(tokens), owner + ":tokens", config.key);
const decodeTokens = (
  cipher: string,
  config: GoogleConfig,
  owner: string,
): Tokens => JSON.parse(unseal(cipher, owner + ":tokens", config.key));

export async function grantMetadata(
  config: GoogleConfig,
  owner: string,
  store: Pick<Store, "session">,
) {
  const session = await store.session();
  if (!session) return null;
  const tokens = decodeTokens(session.tokenCipher, config, owner);
  return {
    grantedAt: tokens.grantedAt
      ? new Date(tokens.grantedAt).toISOString()
      : null,
    refreshExpiresAt: tokens.refreshExpiresAt
      ? new Date(tokens.refreshExpiresAt).toISOString()
      : null,
  };
}

export async function finishGoogle(
  config: GoogleConfig,
  owner: string,
  store: Pick<Store, "connect">,
  stateHash: string,
  verifier: string,
  code: string,
  identify: (access: string) => Promise<string>,
  consent: GoogleConsent = "read",
) {
  if (!code || code.length > 4096) throw new GoogleAuthError("invalid_code");
  const tokens = await requestTokens(
    config,
    {
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: config.redirect,
    },
    consent,
  );
  const account = await identify(tokens.access);
  if (!account) throw new GoogleAuthError("account_unavailable", 502);
  if (
    !(await store.connect(
      stateHash,
      encryptTokens(tokens, config, owner),
      account,
      tokens.scopes,
    ))
  )
    throw new GoogleAuthError("connection_changed", 409);
}
// A refreshed grant can only replace the version that was originally read.
export async function validGoogleAccess(
  config: GoogleConfig,
  owner: string,
  store: Pick<Store, "session" | "rotate">,
  forceGeneration?: string,
  deadline?: AbortSignal,
) {
  const session = await store.session();
  if (!session || (forceGeneration && session.generation !== forceGeneration))
    throw new GoogleAuthError("connection_changed", 409);
  const tokens = decodeTokens(session.tokenCipher, config, owner);
  if (!forceGeneration && tokens.expires > Date.now() + 60_000)
    return { access: tokens.access, generation: session.generation };
  let replacement: Tokens | undefined;
  let refreshError: unknown;
  try {
    replacement = await requestTokens(
      config,
      { grant_type: "refresh_token", refresh_token: tokens.refresh },
      tokens.scopes.includes(appCreatedScope) ? "sync" : "read",
      tokens,
      deadline,
    );
  } catch (error) {
    refreshError = error;
  }
  if (
    replacement &&
    (await store.rotate(
      session.generation,
      session.tokenCipher,
      encryptTokens(replacement, config, owner),
    ))
  )
    return { access: replacement.access, generation: session.generation };
  const latest = await store.session();
  if (
    latest?.generation === session.generation &&
    latest.tokenCipher !== session.tokenCipher
  ) {
    const current = decodeTokens(latest.tokenCipher, config, owner);
    if (current.expires > Date.now())
      return { access: current.access, generation: latest.generation };
  }
  if (refreshError && latest?.generation === session.generation)
    throw refreshError;
  throw new GoogleAuthError("connection_changed", 409);
}
export async function disconnectGoogle(
  config: GoogleConfig,
  owner: string,
  store: Pick<Store, "disconnect" | "finishDisconnect">,
) {
  const previous = await store.disconnect();
  if (!previous) return true;
  // Local unlink is already committed. Do not reattach an account if revocation fails.
  try {
    const tokens = decodeTokens(previous.tokenCipher, config, owner);
    const response = await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      body: new URLSearchParams({ token: tokens.refresh }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    const revoked =
      response.ok ||
      (response.status === 400 &&
        (await response.json()).error === "invalid_token");
    if (revoked) await store.finishDisconnect(previous.claim);
    return revoked;
  } catch {
    return false;
  }
}
