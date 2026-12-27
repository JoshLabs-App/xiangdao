import fs from 'node:fs'; import path from 'node:path';
// 打开链接里的本机路径：只放行已存在的普通文件和文件夹；程序、脚本、安装包、系统扩展一律不碰。
// 先解开符号链接、去掉尾部斜杠再判，路径本身和解开后的名字都查，真正交给 open 的也是解开后的路径。
const NO_OPEN = /\.(app|command|tool|sh|zsh|bash|csh|ksh|fish|terminal|workflow|wflow|action|service|scpt|scptd|applescript|osa|pkg|mpkg|dmg|iso|exe|bat|cmd|com|jar|webloc|url|inetloc|fileloc|prefpane|saver|plugin|bundle|kext|xpc|appex|mobileconfig|configprofile|ps1|vbs|py|pyw|pl|rb|php)$/i;
export function localOpenable(v: string): { path: string } | string {
  let real: string, st: fs.Stats;
  try { real = fs.realpathSync(v); st = fs.statSync(real); } catch { return '这个路径不存在'; }
  const name = (x: string): string => path.basename(x.replace(/\/+$/, ''));
  if (!st.isFile() && !st.isDirectory()) return '这类文件不从这里打开';
  if (NO_OPEN.test(name(v)) || NO_OPEN.test(name(real)) || (st.isFile() && (st.mode & 0o111) !== 0)) return '这类文件不从这里打开';
  return { path: real };
}
