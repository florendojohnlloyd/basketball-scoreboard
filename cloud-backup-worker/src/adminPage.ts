// Self-contained admin portal. No framework; all dynamic data is written with textContent.
// NOTE: do not use backticks, ${ or backslashes inside this template.
export const ADMIN_HTML = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LigaControl Backups - Admin</title>
<style>
body{font-family:system-ui,Segoe UI,sans-serif;margin:0;background:#0f172a;color:#e2e8f0}
header{padding:14px 20px;background:#1e293b;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
h1{font-size:18px;margin:0;flex:1}
main{padding:16px 20px}
input,button{font:inherit;padding:6px 10px;border-radius:6px;border:1px solid #475569;background:#0b1220;color:inherit}
button{cursor:pointer;background:#2563eb;border-color:#2563eb}
button.sec{background:#334155;border-color:#334155}
button.danger{background:#b91c1c;border-color:#b91c1c}
table{border-collapse:collapse;width:100%;margin-top:12px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #334155;font-size:14px}
tr.stale td{background:#3b2a12}
.flag{color:#fbbf24;font-weight:600}
.code{font-family:ui-monospace,Consolas,monospace;font-size:15px;letter-spacing:1px}
#msg{margin:8px 0;color:#f87171;min-height:1.2em}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
</style></head><body>
<header><h1>LigaControl cloud backups</h1>
<div class="row"><input id="search" placeholder="Search venue..." aria-label="Search venue">
<button id="refresh" class="sec">Refresh</button><button id="logout" class="sec">Sign out</button></div></header>
<main>
<div id="login" class="row"><input id="token" type="password" placeholder="Admin token" autocomplete="off"><button id="go">Sign in</button></div>
<div id="msg" role="alert"></div>
<div id="summary"></div>
<table id="tbl" hidden><thead><tr><th>Venue</th><th>Version</th><th>Created</th><th>Last backup</th><th>Backups</th><th>Size</th><th>HW id</th><th>Actions</th></tr></thead><tbody id="body"></tbody></table>
</main>
<script>
(function(){
var KEY='liga_admin_token', installs=[];
var $=function(id){return document.getElementById(id)};
function tok(){return sessionStorage.getItem(KEY)||''}
function api(path,opts){
  opts=opts||{};opts.headers=Object.assign({'Authorization':'Bearer '+tok()},opts.headers||{});
  return fetch(path,opts).then(function(r){
    if(r.status===401){sessionStorage.removeItem(KEY);show(false);throw new Error('Unauthorized - enter the admin token')}
    return r.json().then(function(j){if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j});
  });
}
function msg(t){$('msg').textContent=t||''}
function show(loggedIn){$('login').hidden=loggedIn;$('tbl').hidden=!loggedIn;$('logout').hidden=!loggedIn;$('refresh').hidden=!loggedIn;$('search').hidden=!loggedIn}
function fmtDate(s){return s?new Date(s).toLocaleString():'never'}
function fmtSize(n){n=Number(n)||0;return n>1048576?(n/1048576).toFixed(1)+' MB':Math.round(n/1024)+' KB'}
function cell(tr,text,cls){var td=document.createElement('td');td.textContent=text;if(cls)td.className=cls;tr.appendChild(td);return td}
function btn(label,cls,fn){var b=document.createElement('button');b.textContent=label;if(cls)b.className=cls;b.addEventListener('click',fn);return b}
function isStale(i){var ref=i.lastBackupAt||i.createdAt;return (Date.now()-Date.parse(ref))>7*86400000}
function render(){
  var q=$('search').value.trim().toLowerCase(), body=$('body');
  body.textContent='';
  var shown=installs.filter(function(i){return !q||(i.venueName||'').toLowerCase().indexOf(q)>=0||i.id.indexOf(q)>=0});
  var stale=installs.filter(isStale).length;
  $('summary').textContent=installs.length+' installs, '+stale+' stale (no backup for more than 7 days)';
  shown.forEach(function(i){
    var tr=document.createElement('tr');if(isStale(i))tr.className='stale';
    cell(tr,i.venueName||'(unnamed)');cell(tr,i.appVersion||'');cell(tr,fmtDate(i.createdAt));
    var td=cell(tr,fmtDate(i.lastBackupAt));
    if(isStale(i)){var f=document.createElement('span');f.className='flag';f.textContent=' STALE';td.appendChild(f)}
    cell(tr,String(i.backupCount));cell(tr,fmtSize(i.totalSize));cell(tr,i.hasHwId?'yes':'no');
    var act=document.createElement('td'),code=document.createElement('span');code.className='code';
    act.appendChild(btn('Recovery code','sec',function(){
      api('/admin/api/installs/'+encodeURIComponent(i.id)+'/recovery-code').then(function(j){
        code.textContent=' '+j.recoveryCode+' ';
        var c=btn('Copy','sec',function(){navigator.clipboard.writeText(j.recoveryCode).then(function(){c.textContent='Copied'})});
        code.appendChild(c);
      }).catch(function(e){msg(e.message)});
    }));
    act.appendChild(code);
    act.appendChild(btn('Rename','sec',function(){
      var n=window.prompt('Venue name',i.venueName||'');if(n===null)return;
      api('/admin/api/installs/'+encodeURIComponent(i.id),{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({venueName:n})}).then(load).catch(function(e){msg(e.message)});
    }));
    act.appendChild(btn('Delete','danger',function(){
      if(!window.confirm('Delete this install and ALL its cloud backups? This cannot be undone.'))return;
      api('/admin/api/installs/'+encodeURIComponent(i.id),{method:'DELETE'}).then(load).catch(function(e){msg(e.message)});
    }));
    tr.appendChild(act);body.appendChild(tr);
  });
}
function load(){msg('');return api('/admin/api/installs').then(function(j){installs=j.installs||[];show(true);render()}).catch(function(e){msg(e.message)})}
$('go').addEventListener('click',function(){sessionStorage.setItem(KEY,$('token').value.trim());$('token').value='';load()});
$('token').addEventListener('keydown',function(e){if(e.key==='Enter')$('go').click()});
$('refresh').addEventListener('click',load);
$('search').addEventListener('input',render);
$('logout').addEventListener('click',function(){sessionStorage.removeItem(KEY);installs=[];render();show(false)});
show(false);if(tok())load();
})();
</script></body></html>`;
