/**
 * firewallHelper — "the phone can't open Monitor 2 after I switched Wi-Fi".
 *
 * Windows keeps a separate firewall profile per network type (Public / Private / Domain).
 * The first time the app listened, Windows asked once and created Allow rules only for the
 * profile of THAT network (often Public). On a new Wi-Fi marked Private (or the reverse),
 * inbound connections from phones are silently blocked.
 *
 *  - checkNetwork(): reads the connected network types and this app's inbound rules.
 *  - fixFirewall(): one UAC prompt, then adds an inbound Allow rule for this exe on ALL
 *    profiles and disables any Block rules for it. Nothing else is changed.
 *
 * Windows only; on other platforms checkNetwork reports "not needed".
 */
import { spawn } from 'child_process';
import type { NetworkCheck } from '../shared/types';

const RULE_NAME = 'Basketball Scoreboard (LAN viewers)';

/** Run a PowerShell script (no profile, hidden) and return stdout. */
function runPowerShell(script: string, timeoutMs = 15000): Promise<string> {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { ps.kill(); reject(new Error('PowerShell timed out')); }, timeoutMs);
    ps.stdout.on('data', d => { out += String(d); });
    ps.stderr.on('data', d => { err += String(d); });
    ps.on('error', e => { clearTimeout(timer); reject(e); });
    ps.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve(out.trim());
      else reject(new Error(err.trim() || `PowerShell exited with ${code}`));
    });
  });
}

/** Single-quote a value for PowerShell. */
const psq = (s: string): string => `'${s.replace(/'/g, "''")}'`;

export async function checkNetwork(exePath: string = process.execPath): Promise<NetworkCheck> {
  if (process.platform !== 'win32') {
    return { profiles: [], firewallOk: true, message: 'Firewall check not needed on this system.' };
  }
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$exe = ${psq(exePath)}
$profiles = @(Get-NetConnectionProfile | ForEach-Object { [pscustomobject]@{ name = $_.InterfaceAlias; cat = [string]$_.NetworkCategory } })
$rules = @(Get-NetFirewallApplicationFilter -Program $exe | Get-NetFirewallRule | Where-Object { $_.Enabled -eq 'True' -and $_.Direction -eq 'Inbound' } | ForEach-Object { [pscustomobject]@{ action = [string]$_.Action; profile = [string]$_.Profile } })
[pscustomobject]@{ profiles = $profiles; rules = $rules } | ConvertTo-Json -Depth 4 -Compress
`;
  try {
    const raw = await runPowerShell(script);
    const data = JSON.parse(raw || '{}') as { profiles?: unknown; rules?: unknown };
    const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? v : v ? [v] : []) as T[];
    const profiles = arr<{ name: string; cat: string }>(data.profiles);
    const rules = arr<{ action: string; profile: string }>(data.rules);

    // Map NetworkCategory → firewall profile name
    const needed = profiles.map(p => (p.cat === 'DomainAuthenticated' ? 'Domain' : p.cat));
    const covers = (ruleProfile: string, prof: string): boolean =>
      ruleProfile === 'Any' || ruleProfile.split(',').map(s => s.trim()).includes(prof);
    const blockedFor = needed.filter(prof =>
      rules.some(r => r.action === 'Block' && covers(r.profile, prof)) ||
      !rules.some(r => r.action === 'Allow' && covers(r.profile, prof)));

    const profileText = profiles.map(p => `${p.name}: ${p.cat}`);
    if (profiles.length === 0) {
      return { profiles: profileText, firewallOk: null, message: 'No network connected. Connect this PC to the Wi-Fi first.' };
    }
    if (blockedFor.length > 0) {
      return {
        profiles: profileText,
        firewallOk: false,
        message: `Windows Firewall is blocking phones on this ${blockedFor.join('/')} network. Press "Fix Firewall".`,
      };
    }
    return { profiles: profileText, firewallOk: true, message: 'Firewall allows phones on this network.' };
  } catch (e) {
    return { profiles: [], firewallOk: null, message: `Could not check the firewall: ${(e as Error).message}` };
  }
}

/**
 * Allow this exe through the firewall on every network type. Shows ONE Windows UAC prompt
 * (admin rights are required to change firewall rules). Resolves false if the user said No.
 */
export async function fixFirewall(exePath: string = process.execPath): Promise<{ success: boolean; error?: string }> {
  if (process.platform !== 'win32') return { success: true };
  // The elevated script: disable Block rules for this exe, (re)create one Allow rule on all profiles.
  const inner = `
$exe = ${psq(exePath)}
Get-NetFirewallApplicationFilter -Program $exe -ErrorAction SilentlyContinue | Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object { $_.Action -eq 'Block' -and $_.Direction -eq 'Inbound' } | Disable-NetFirewallRule -ErrorAction SilentlyContinue
Remove-NetFirewallRule -DisplayName ${psq(RULE_NAME)} -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName ${psq(RULE_NAME)} -Direction Inbound -Program $exe -Action Allow -Profile Any -Protocol TCP | Out-Null
`;
  const encodedInner = Buffer.from(inner, 'utf16le').toString('base64');
  const outer = `
try {
  $p = Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand','${encodedInner}'
  exit $p.ExitCode
} catch { exit 1223 }
`;
  try {
    await runPowerShell(outer, 120000);
    return { success: true };
  } catch (e) {
    const msg = (e as Error).message;
    if (/1223|canceled|cancelled/i.test(msg)) return { success: false, error: 'Cancelled — Windows needs admin permission to change the firewall.' };
    return { success: false, error: msg };
  }
}
