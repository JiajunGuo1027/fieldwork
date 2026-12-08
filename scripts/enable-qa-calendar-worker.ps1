# Run from the repository root only after the owner approves QA secret transfer
# and recurring execution. Production has a separate release and secret store.
$ErrorActionPreference = 'Stop'
$qaRef = 'mfpaslmieuhdradwvynv'
$qaUrl = "https://$qaRef.supabase.co"
$root = (Resolve-Path -LiteralPath '.').Path
if (!(Test-Path -LiteralPath (Join-Path $root 'supabase/functions/calendar-worker/index.ts'))) { throw 'Fieldwork checkout required' }
$privateDir = Join-Path $root 'private'
[void][IO.Directory]::CreateDirectory($privateDir)
$file = Join-Path $privateDir ('calendar-worker-' + [Guid]::NewGuid().ToString('N') + '.env')
try {
  # Parse dotenv with Node's parser, copy only the three approved QA settings.
  $env:FIELDWORK_SECRETS_FILE = $file
  @'
const {readFileSync,writeFileSync}=require('node:fs');
const env=require('node:util').parseEnv(readFileSync('.env.local','utf8'));
if(env.NEXT_PUBLIC_SUPABASE_URL!=='https://mfpaslmieuhdradwvynv.supabase.co' || env.GOOGLE_REDIRECT_URI!=='http://127.0.0.1:3000/api/google/callback') throw Error('QA environment required');
const names=['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_TOKEN_ENCRYPTION_KEY'];
if(names.some(k=>!env[k] || !/^[A-Za-z0-9_+.=/:-]+$/.test(env[k]))) throw Error('Incomplete QA credentials');
writeFileSync(process.env.FIELDWORK_SECRETS_FILE,names.map(k=>k+'='+env[k]).join('\n')+'\n',{flag:'wx',mode:0o600});
'@ | node
  if ($LASTEXITCODE) { throw 'QA secret selection failed' }
  & pnpm.cmd dlx supabase@3.4.0 secrets set "--remote=$qaRef" --env-file $file --yes
  if ($LASTEXITCODE) { throw 'QA secret upload failed' }
} finally {
  Remove-Item Env:FIELDWORK_SECRETS_FILE -ErrorAction SilentlyContinue
  if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
}
& pnpm.cmd dlx supabase@3.4.0 functions deploy calendar-worker "--remote=$qaRef" --use-api --yes
if ($LASTEXITCODE) { throw 'QA worker deployment failed' }
& pnpm.cmd dlx supabase@3.4.0 db query "--remote=$qaRef" --file scripts/calendar-worker-qa.sql --yes
if ($LASTEXITCODE) { throw 'QA scheduler activation failed' }
