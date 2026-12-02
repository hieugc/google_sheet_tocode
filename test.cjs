const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(__dirname+'/Code.gs','utf8'),ctx);
const run=(s)=>vm.runInContext(s,ctx);
const rows=(a)=>JSON.stringify(a);

test('reject dangerous paths',()=>{
  for(const p of ['../a','/a','a//b','.git/config','a/.git/x','a\\b','.env','a/.env.local','.github/workflows/x.yml'])
    assert.throws(()=>run(`validatePath_(${JSON.stringify(p)})`));
});
test('allow source paths',()=>assert.equal(run('validatePath_("src/App.cs")'),'src/App.cs'));
test('reject duplicate or overlapping paths',()=>{
  for(const a of [
    [['a','UPSERT','x'],['a','DELETE','']],
    [['a','UPSERT','x'],['a/b','UPSERT','y']]
  ]) assert.throws(()=>run(`validateJobs_(${rows(a.map(([path,action,content])=>({path,action,content})))})`));
});
test('create, update and delete preserving mode',()=>{
  const out=run(`buildTree_([{path:'new/a',action:'UPSERT',content:'hello'},{path:'run.sh',action:'UPSERT',content:'echo yes'},{path:'old',action:'DELETE',content:''}],[{path:'run.sh',type:'blob',mode:'100755'},{path:'old',type:'blob',mode:'100644'}])`);
  assert.deepEqual(JSON.parse(JSON.stringify(out)),[
    {path:'new/a',mode:'100644',type:'blob',content:'hello'},
    {path:'run.sh',mode:'100755',type:'blob',content:'echo yes'},
    {path:'old',mode:'100644',type:'blob',sha:null}
  ]);
});
test('reject missing delete, symlink and parent file',()=>{
  for(const [job,tree] of [
    [{path:'x',action:'DELETE',content:''},[]],
    [{path:'x',action:'UPSERT',content:'a'},[{path:'x',type:'blob',mode:'120000'}]],
    [{path:'x/y',action:'UPSERT',content:'a'},[{path:'x',type:'blob',mode:'100644'}]]
  ]) assert.throws(()=>run(`buildTree_(${rows([job])},${rows(tree)})`));
});
test('reject replacing directory with file',()=>assert.throws(()=>run(`buildTree_([{path:'x',action:'UPSERT',content:'a'}],[{path:'x',type:'tree',mode:'040000'}])`)));
test('push detects changed branch and does not write',()=>{
  assert.throws(()=>run(`executeCommit_((method,path)=>({object:{sha:'new'}}),'main',{head:'old',tree:'tree',entries:[],message:'m'})`),/HEAD/);
});
test('atomic commit no force push',()=>{
  const out=run(`(()=>{let calls=[];const api=(m,p,b)=>{calls.push([m,p,b]);if(p.startsWith('/git/ref/'))return {object:{sha:'head'}};if(p==='/git/trees')return {sha:'tree2'};if(p==='/git/commits')return {sha:'commit2'};if(p.startsWith('/git/refs/'))return {object:{sha:'commit2'}};};let result=executeCommit_(api,'main',{head:'head',tree:'tree1',entries:[{path:'a',type:'blob',mode:'100644',content:'x'}],message:'m'});return {result,calls};})()`);
  assert.equal(out.result,'commit2');
  assert.equal(out.calls.at(-1)[2].force,false);
  assert.equal(out.calls.at(-1)[0],'patch');
});
test('no changes does not create commit',()=>{
  const out=run(`(()=>{let writes=0;const api=(m,p,b)=>{if(m==='get')return {object:{sha:'head'}};if(p==='/git/trees')return {sha:'same'};writes++;throw Error('unexpected');};return [executeCommit_(api,'main',{head:'head',tree:'same',entries:[],message:'m'}),writes]})()`);
  assert.equal(out[0],null);
  assert.equal(out[1],0);
});
test('concurrent HEAD movement before ref update aborts push',()=>{
  assert.throws(()=>run(`(()=>{let n=0;const api=(m,p,b)=>{if(m==='get')return {object:{sha:n++?'new':'head'}};if(p==='/git/trees')return {sha:'tree2'};if(p==='/git/commits')return {sha:'commit2'};throw Error('unexpected update');};return executeCommit_(api,'main',{head:'head',tree:'tree1',entries:[],message:'m'});})()`),/HEAD changed before push/);
});
test('ambiguous network error reports candidate commit SHA',()=>{
  assert.throws(()=>run(`executeCommit_((m,p,b)=>{if(m==='get')return {object:{sha:'head'}};if(p==='/git/trees')return {sha:'tree2'};if(p==='/git/commits')return {sha:'commit2'};throw Error('network');},'main',{head:'head',tree:'tree1',entries:[],message:'m'})`),/Push not confirmed.*commit2/);
});
