/** Google Sheets -> GitHub, single repository. Bound Apps Script, V8. */
const HEADERS_ = {
  FILES: ['READY','PATH','ACTION','CONTENT','STATUS','COMMIT_SHA','UPDATED_AT'],
  SETTINGS: ['KEY','VALUE'],
  HISTORY: ['TIME','REPOSITORY','BRANCH','RESULT','COMMIT_SHA','MESSAGE']
};
function onOpen() {
  SpreadsheetApp.getUi().createMenu('GitHub')
    .addItem('1. Setup sheets','setup')
    .addItem('2. Set personal token','setToken')
    .addItem('3. Test connection','testConnection')
    .addSeparator().addItem('4. Preview changes','previewChanges')
    .addItem('5. Push reviewed changes','pushChanges')
    .addSeparator().addItem('Remove personal token','removeToken').addToUi();
}
function setup() {
  const ss=SpreadsheetApp.getActiveSpreadsheet();
  // Never overwrite an existing tab with incompatible headers.
  Object.keys(HEADERS_).forEach(name=>{
    const s=ss.getSheetByName(name);
    if(s && s.getLastRow() && JSON.stringify(s.getRange(1,1,1,HEADERS_[name].length).getValues()[0])!==JSON.stringify(HEADERS_[name])) throw Error('Existing tab has different headers: '+name);
  });
  Object.keys(HEADERS_).forEach(name=>{
    let s=ss.getSheetByName(name)||ss.insertSheet(name);
    if(!s.getLastRow()) s.getRange(1,1,1,HEADERS_[name].length).setValues([HEADERS_[name]]);
    s.setFrozenRows(1);
    s.getRange(1,1,1,HEADERS_[name].length).setBackground('#17365d').setFontColor('#ffffff').setFontWeight('bold');
    if(name==='SETTINGS') {
      const defaults=[['OWNER','hieugc'],['REPO','google_sheet_tocode'],['BRANCH','main'],['COMMIT_MESSAGE','Update source from Google Sheets']];
      const current=s.getRange('A2:B5').getValues();
      const seeded=defaults.map((row,i)=>[row[0],current[i][1]||row[1]]);
      s.getRange('A2:B5').setNumberFormat('@').setValues(seeded);
      s.setColumnWidth(1,180);s.setColumnWidth(2,440);
    }
    if(name==='FILES') {
      const n=s.getMaxRows()-1;
      s.getRange(2,1,n,1).insertCheckboxes();
      s.getRange(2,2,n,6).setNumberFormat('@');
      s.getRange(2,3,n,1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['UPSERT','DELETE'],true).setAllowInvalid(false).build());
      [85,300,115,560,180,330,190].forEach((w,i)=>s.setColumnWidth(i+1,w));
      s.getRange(2,4,n,1).setFontFamily('monospace').setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
    }
    if(name==='HISTORY') [190,240,120,140,330,520].forEach((w,i)=>s.setColumnWidth(i+1,w));
  });
  ss.toast('Setup complete. Fill SETTINGS, then add files.');
}
function props_(){return PropertiesService.getUserProperties();}
function setToken(){
  const ui=SpreadsheetApp.getUi();const r=ui.prompt('GitHub personal access token','Paste your fine-grained PAT. Input is visible; do not share your screen.',ui.ButtonSet.OK_CANCEL);
  if(r.getSelectedButton()!==ui.Button.OK)return;
  const t=r.getResponseText().trim();if(!t || /\s/.test(t))throw Error('Invalid token');
  props_().setProperty('GITHUB_TOKEN',t);props_().deleteProperty('REVIEW');ui.alert('Token stored in your User Properties.');
}
function removeToken(){props_().deleteProperty('GITHUB_TOKEN');props_().deleteProperty('REVIEW');}
function sheet_(name){const s=SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);if(!s)throw Error('Run Setup first: '+name);return s;}
function config_(){
  const s=sheet_('SETTINGS'),r=s.getRange('A2:B5');
  if(r.getFormulas().some(a=>a.some(Boolean)))throw Error('No formulas in SETTINGS');
  const x=Object.fromEntries(r.getValues().map(a=>a.map(v=>String(v).trim())));
  if(!/^[A-Za-z0-9-]+$/.test(x.OWNER||'')||!/^[A-Za-z0-9_.-]+$/.test(x.REPO||'')||['.','..'].includes(x.REPO))throw Error('Enter valid OWNER and REPO');
  if(!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(x.BRANCH||'')||x.BRANCH.includes('..')||x.BRANCH.includes('//')||x.BRANCH.endsWith('/')||x.BRANCH.split('/').some(p=>p.startsWith('.')||p.endsWith('.lock')))throw Error('Invalid BRANCH');
  if(!x.COMMIT_MESSAGE||x.COMMIT_MESSAGE.length>500)throw Error('Commit message must be 1-500 characters');
  return {owner:x.OWNER|repo:x.REPO,branch:x.BRANCH,message:x.COMMIT_MESSAGE};
}
function api_(c){
  const token=props_().getProperty('GITHUB_TOKEN');if(!token)throw Error('Set personal token first');
  return (method,path,body)=>{
    const options={method,headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},muteHttpExceptions:true,followRedirects:false};
    if(body!==undefined){options.contentType='application/json';options.payload=JSON.stringify(body);}
    const res=UrlFetchApp.fetch('https://api.github.com/repos/'+encodeURIComponent(c.owner)+'/'+encodeURIComponent(c.repo)+path,options);
    const status=res.getResponseCode();
    if(status<200||status>=300)throw Error('GitHub HTTP '+status+' ('+method.toUpperCase()+' '+path+'). Check permissions, branch protection or rate limits.');
    return JSON.parse(res.getContentText());
  };
}
function refPath_(branch){return 'heads/'+branch.split('/').map(encodeURIComponent).join('/');}
function head_(api,branch){return api('get','/git/ref/'+refPath_(branch)).object.sha;}
function testConnection(){const c=config_(),api=api_(c);const repo=api('get','');const h=head_(api,c.branch);SpreadsheetApp.getUi().alert('Connected: '+repo.full_name+'\nBranch: '+c.branch+'\nHEAD: '+h);}
function validatePath_(path){
  if(typeof path!=='string'||!path||path!==path.trim()||path.length>500||/[\\\x00-\x1f\x7f]/.test(path)||path.split('/').some(p=>!p||p==='.'||p==='..'||p.toLowerCase()==='.git'||/^\.env(?:\.|$)/i.test(p))||/^\.github\/workflows(?:\/|$)/i.test(path))throw Error('Blocked or invalid path: '+path);
  return path;
}
function validateJobs_(jobs){
  if(!jobs.length||jobs.length>100)throw Error('Select 1-100 files per commit');
  const seen=new Set();let total=0;
  jobs.forEach(j=>{
    validatePath_(j.path);
    if(seen.has(j.path))throw Error('Duplicate path: '+j.path);seen.add(j.path);
    if(!['UPSERT','DELETE'].includes(j.action))throw Error('Invalid action: '+j.path);
    if(typeof j.content!=='string'||j.content.length>45000)throw Error('Content must be plain text, max 45,000 characters per file: '+j.path);
    if(j.action==='DELETE'&&j.content!=='')throw Error('Clear CONTENT for DELETE: '+j.path);
    total+=j.content.length;
  });
  if(total>500000)throw Error('Batch exceeds 500,000 characters');
  for(const p of seen){const parts=p.split('/');for(let i=1;i<parts.length;i++)if(seen.has(parts.slice(0,i).join('/')))throw Error('Overlapping paths: '+p);}
  return jobs;
}
function jobs_(){
  const s=sheet_('FILES');if(s.getLastRow()<2)throw Error('No files');
  const r=s.getRange(2,1,s.getLastRow()-1,4),v=r.getValues(),f=r.getFormulas(),jobs=[];
  v.forEach((a,i)=>{
    if(a[0]!==true)return;
    if(f[i].some(Boolean))throw Error('Formula not allowed in row '+(i+2));
    if(typeof a[1]!=='string'||typeof a[2]!=='string'||typeof a[3]!=='string')throw Error('Use plain text in row '+(i+2));
    jobs.push({row:i+2,path:a[1],action:a[2],content:a[3]});
  });return validateJobs_(jobs);
}
function buildTree_(jobs,tree){
  const map=new Map(tree.map(e=>[e.path,e]));
  return jobs.map(j=>{
    const old=map.get(j.path),parts=j.path.split('/');
    for(let i=1;i<parts.length;i++){const parent=map.get(parts.slice(0,i).join('/'));if(parent&&parent.type!=='tree')throw Error('Parent is not a directory: '+j.path);}
    if(old&&(old.type!=='blob'||!['100644','100755'].includes(old.mode)))throw Error('Cannot change directory, symlink or submodule: '+j.path);
    const item={path:j.path,mode:old?old.mode:'100644',type:'blob'};
    if(j.action==='DELETE'){if(!old)throw Error('File not found: '+j.path);item.sha=null;}else item.content=j.content;
    return item;
  });
}
function digest_(x){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(x),Utilities.Charset.UTF_8));}
function plan_(c,jobs,api){
  const head=head_(api,c.branch);const commit=api('get','/git/commits/'+head);const tree=commit.tree.sha;
  const existing=api('get','/git/trees/'+tree+'?recursive=1');if(existing.truncated)throw Error('Repository tree truncated; use local Git instead.');
  const entries=buildTree_(jobs,existing.tree);
  return {head,tree,entries,message:c.message};
}
function previewChanges(){
  props_().deleteProperty('REVIEW');const c=config_(),jobs=jobs_(),p=plan_(c,jobs,api_(c));
  props_().setProperty('REVIEW',JSON.stringify({digest:digest_([c,jobs]),head:p.head,time:Date.now()}));
  SpreadsheetApp.getUi().alert('Review: '+c.owner+'/'+c.repo+' @ '+c.branch+'\nHEAD: '+p.head+'\n'+jobs.map(j=>j.action+' '+j.path).join('\n')+'\n\nInspect CONTENT cells before selecting Push. Preview expires in 30 minutes.');
}
function executeCommit_(api,branch,p){
  if(head_(api,branch)!==p.head)throw Error('HEAD changed. Preview again.');
  const newTree=api('post','/git/trees',{base_tree:p.tree,tree:p.entries}).sha;
  if(newTree===p.tree)return null;
  const commit=api('post','/git/commits',{message:p.message,tree:newTree,parents:[p.head]}).sha;
  // A non-fast-forward update is rejected by GitHub. Never force push.
  if(head_(api,branch)!==p.head)throw Error('HEAD changed before push. Preview again.');
  try {api('patch','/git/refs/'+refPath_(branch),{sha:commit,force:false});}
  catch(e){throw Error('Push not confirmed; check GitHub for commit '+commit+' before retrying. '+e.message);}
  return commit;
}
function log_(c,status,sha,message){
  const s=sheet_('HISTORY');const row=s.getLastRow()+1;if(row>s.getMaxRows())s.insertRowsAfter(s.getMaxRows(),1);
  const safe=v=>/^[=+\-@]/.test(String(v))?"'"+v:String(v);
  s.getRange(row,1,1,6).setNumberFormat('@').setValues([[new Date().toISOString(),safe(c.owner+'/'+c.repo),safe(c.branch),status,sha||'',safe(message)]]);
}
function pushChanges(){
  const ui=SpreadsheetApp.getUi();const answer=ui.alert('Push reviewed files directly?','No build/test gate is performed by this script. Verify the source and target branch.',ui.ButtonSet.YES_NO);if(answer!==ui.Button.YES)return;
  const lock=LockService.getDocumentLock();if(!lock.tryLock(10000))throw Error('Another push is running');
  let c,sha=null,completed=false;
  try {
    c=config_();const jobs=jobs_(),review=JSON.parse(props_().getProperty('REVIEW')||'null');
    if(!review||Date.now()-review.time>1800000||review.digest!==digest_([c,jobs]))throw Error('Preview missing, expired or content changed. Preview again.');
    const api=api_(c),p=plan_(c,jobs,api);if(p.head!==review.head)throw Error('HEAD changed since preview. Review remote changes, then preview again.');
    // Verify spreadsheet snapshot again immediately before network writes.
    if(review.digest!==digest_([config_(),jobs_()]))throw Error('Sheet changed. Preview again.');
    props_().deleteProperty('REVIEW');
    sha=executeCommit_(api,c.branch,p);completed=true;
    log_(c,sha?'PUSHED':'NO_CHANGE',sha||p.head,c.message);
    const s=sheet_('FILES');
    jobs.forEach(j=>{
      const r=s.getRange(j.row,1,1,4);const v=r.getValues()[0];
      if(!r.getFormulas()[0].some(Boolean)&&v[0]===true&&v[1]===j.path&&v[2]===j.action&&v[3]===j.content){
        s.getRange(j.row,5,1,3).setValues([[sha?'PUSHED':'NO_CHANGE',sha||p.head,new Date().toISOString()]]);s.getRange(j.row,1).setValue(false);
      }
    });
    SpreadsheetApp.getActiveSpreadsheet().toast(sha?'Pushed: '+sha:'No changes');
  }catch(e){
    if(c){try{log_(c,completed?'PUSHED_LOG_ERROR':'FAILED',sha,e.message);}catch(_){}}
    throw Error((completed?'GitHub operation completed; sheet update failed. Check commit '+(sha||'NO_CHANGE')+'. ':'')+e.message);
  }finally{lock.releaseLock();}
}
