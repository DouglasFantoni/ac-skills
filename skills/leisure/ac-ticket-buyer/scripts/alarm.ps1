# Alarme no Windows, NAO-BLOQUEANTE: dispara um processo separado e retorna na hora.
# Uso (Windows-MCP PowerShell):  powershell -File alarm.ps1 -Title 'x' -Message 'y'     (retorna em <1 s)
# O som/balao roda no processo filho (~12 s). Nao usa [console]::beep (mudo em sessao nao interativa): usa SoundPlayer + SystemSounds.
param([string]$Title='Alarme de ingressos',[string]$Message='Ha novidade na fila/venda.',[string]$Title64='',[string]$Message64='',[switch]$Child)
if($Title64){$Title=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Title64))}
if($Message64){$Message=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Message64))}
if(-not $Child){
  # textos em Base64 (UTF-8): aspas ou acentos no Title/Message quebrariam o -ArgumentList
  $b64={param($t)[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($t))}
  $a=@('-NoProfile','-WindowStyle','Hidden','-File',"`"$PSCommandPath`"",'-Child','-Title64',(& $b64 $Title),'-Message64',(& $b64 $Message))
  Start-Process -FilePath powershell.exe -ArgumentList $a -WindowStyle Hidden | Out-Null
  'alarme disparado'; return }
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$n=New-Object System.Windows.Forms.NotifyIcon
$n.Icon=[System.Drawing.SystemIcons]::Warning;$n.Visible=$true
$n.ShowBalloonTip(10000,$Title,$Message,'Warning')
$w="$env:WINDIR\Media\Alarm01.wav"
1..4|ForEach-Object{
  if(Test-Path $w){(New-Object System.Media.SoundPlayer $w).PlaySync()}else{[System.Media.SystemSounds]::Exclamation.Play();Start-Sleep -Milliseconds 900}
  [System.Windows.Forms.Application]::DoEvents()}
Start-Sleep 2;$n.Dispose()
