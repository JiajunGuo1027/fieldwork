param([switch]$dryRun)
$ErrorActionPreference = 'Stop'
# Explorer has no dependency on pnpm, Node, the local server or an open IDE.
try {
  $profilePath = Join-Path (Split-Path -Parent $PSScriptRoot) '.env.fieldwork-qa-regression'
  $lines = [IO.File]::ReadAllLines($profilePath, [Text.Encoding]::UTF8)
  $email = 'fieldwork-qa-regression-b@example.test'
  $saved = @($lines | Where-Object { $_ -cmatch '^FIELDWORK_QA_PASSWORD_B=' })
  if ($lines -cnotcontains 'FIELDWORK_QA_PROJECT_REF=mfpaslmieuhdradwvynv' -or
      $lines -cnotcontains 'FIELDWORK_QA_URL=https://mfpaslmieuhdradwvynv.supabase.co' -or
      $lines -cnotcontains ('FIELDWORK_QA_EMAIL_B=' + $email) -or
      $saved.Count -ne 1 -or $saved[0] -cnotmatch '^FIELDWORK_QA_PASSWORD_B=[A-Za-z0-9._+=!~@#%\-]{10,160}$') { exit 1 }
  $qa = @{ email = $email; password = $saved[0].Substring('FIELDWORK_QA_PASSWORD_B='.Length) }
  $lines = $null
  $saved = $null
} catch { exit 1 }
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object Windows.Forms.Form
$form.Text = 'Fieldwork QA · 本机测试账号'
$form.ClientSize = [Drawing.Size]::new(490, 302)
$form.Font = [Drawing.Font]::new('Microsoft YaHei UI', 10)
$form.FormBorderStyle = 'FixedDialog'
$form.StartPosition = 'CenterScreen'
$form.MaximizeBox = $false
$form.MinimizeBox = $false
function Add-LoginField($type, $top, $value) {
  $control = New-Object ('Windows.Forms.' + $type)
  $control.SetBounds(18,$top,452,30)
  $control.Text = $value
  $form.Controls.Add($control)
  return $control
}
$null = Add-LoginField Label 14 '仅本人接管云端浏览器后，在下列地址登录'
$null = Add-LoginField Label 44 'https://fieldwork-qa-assistant.netlify.app/'
$null = Add-LoginField Label 74 'QA 邮箱'
$mail = Add-LoginField TextBox 98 $qa.email
$mail.ReadOnly = $true
$null = Add-LoginField Label 138 'QA 密码'
$secret = Add-LoginField TextBox 162 $qa.password
$secret.ReadOnly = $true
$secret.UseSystemPasswordChar = $true
$reveal = Add-LoginField CheckBox 201 '在本机显示密码'
$reveal.Add_CheckedChanged({ $secret.UseSystemPasswordChar = !$reveal.Checked })
$null = Add-LoginField Label 234 '请勿发往聊天、截图或保存密码。窗口将在两分钟后关闭。'
$close = Add-LoginField Button 263 '关闭'
$close.Add_Click({ $form.Close() })
$form.CancelButton = $close
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 120000
$timer.Add_Tick({ $form.Close() })
$timer.Start()
try {
  if (!$dryRun) { $null = $form.ShowDialog() }
} finally {
  $secret.Clear()
  $timer.Dispose()
  $form.Dispose()
}
