// Windows-only, user-bound QA pairing. Only a short-lived channel key lives here.
import { execFileSync } from "node:child_process";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { join } from "node:path";
export const port = 3158;
export const endpoint = "127.0.0.1:" + port;
export function pairing(key) {
  if (process.platform !== "win32") throw Error("requires_windows");
  const shell = join(
    process.env.SystemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  const setup = String.raw`
 $ErrorActionPreference='Stop'
 $env:PSModulePath=Join-Path $PSHOME 'Modules'
 Add-Type -AssemblyName System.Security
 $dir=Join-Path $env:LOCALAPPDATA 'Fieldwork\AssistantQA'
 $file=Join-Path $dir 'session.dpapi'
 if ((Test-Path -LiteralPath $dir) -and (Get-Item -Force -LiteralPath $dir).LinkType) { throw 'Invalid directory' }
 if ((Test-Path -LiteralPath $file) -and (Get-Item -Force -LiteralPath $file).LinkType) { throw 'Invalid pairing' }
 `;
  const save = `
 [void][IO.Directory]::CreateDirectory($dir)
 $acl=Get-Acl -LiteralPath $dir
 $acl.SetAccessRuleProtection($true,$false)
 $acl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.WindowsIdentity]::GetCurrent().User,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
 Set-Acl -LiteralPath $dir -AclObject $acl
 $raw=[Convert]::FromBase64String([Console]::In.ReadToEnd())
 [IO.File]::WriteAllBytes($file,[Security.Cryptography.ProtectedData]::Protect($raw,$null,'CurrentUser'))
 `;
  const load = `
 $raw=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file),$null,'CurrentUser')
 [Console]::Out.Write([Convert]::ToBase64String($raw))
 `;
  const result = execFileSync(
    shell,
    ["-NoProfile", "-NonInteractive", "-Command", setup + (key ? save : load)],
    {
      encoding: "utf8",
      input: key?.toString("base64") ?? "",
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 9000,
    },
  );
  if (!key) return Buffer.from(result, "base64");
}
export function seal(key, scope, value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(scope));
  const body = Buffer.concat([
    cipher.update(JSON.stringify(value)),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}
export function unpack(key, scope, encoded) {
  const data = Buffer.from(encoded, "base64url");
  const d = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  d.setAAD(Buffer.from(scope));
  d.setAuthTag(data.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([d.update(data.subarray(28)), d.final()]).toString(),
  );
}
export async function exchange(input) {
  const key = pairing(),
    nonce = randomUUID();
  const response = await fetch("http://" + endpoint + "/v1/assistant", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(35000),
    headers: { "Content-Type": "application/octet-stream" },
    body: seal(key, "qa:request", { nonce, time: Date.now(), input }),
  });
  if (!response.ok) throw Error();
  return unpack(key, "qa:response:" + nonce, await response.text());
}
