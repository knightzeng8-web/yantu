const BOOK = 'YOUR_SPREADSHEET_ID'; // 换成你自己的表格 ID（地址栏 /d/ 与 /edit 之间那段）
const TZ = 'Asia/Shanghai';
const SLOTS = [['08:00','待办'],['12:00','复盘'],['13:30','待办'],['18:00','复盘'],['19:00','待办'],['23:00','复盘']];
const props = () => PropertiesService.getScriptProperties();
const TABS = [['任务',['编号','任务','计划时间','状态','进度','更新时间','来源']],
  ['发件记录',['编号','主题','正文','快照','状态','时间']],
  ['回复记录',['编号','时间','原文','状态','结果','快照','提案','附件类型']]];
function ensureTabs() {
  const book=SpreadsheetApp.openById(BOOK);
  for (const [name,head] of TABS)
    if (!book.getSheetByName(name)) book.insertSheet(name).getRange(1,1,1,head.length).setValues([head]);
}
const sheet = name => {
  const tab=SpreadsheetApp.openById(BOOK).getSheetByName(name);
  if (!tab) throw Error('缺少工作表「'+name+'」，请执行一次「学习秘书 → 检查状态」自动补建。');
  return tab;
};
const stamp = date => Utilities.formatDate(date, TZ, 'yyyy-MM-dd HH:mm');
const key = () => Utilities.getUuid().replace(/-/g,'');
const rows = tab => tab.getDataRange().getDisplayValues().slice(1);
function put(tab, row, col, values) {
  const cell = tab.getRange(row,col,1,values.length);
  cell.setNumberFormat('@').setValues([values.map(v => /^[=+@'-]/.test(String(v)) ? "'" + v : String(v))]);
}
function append(tab, values) { put(tab,tab.getLastRow()+1,1,values); }
function locked(work) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return work(); } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}
function install() {
  ensureTabs();
  const book = SpreadsheetApp.openById(BOOK);
  const me = Gmail.Users.getProfile('me').emailAddress;
  book.setSpreadsheetTimeZone(TZ);
  const p = props();
  p.setProperty('owner',me);
  if (!p.getProperty('started')) p.setProperty('started',String(Date.now()));
  if (!p.getProperty('pair')) p.setProperty('pair',key()+key());
  if (!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='tick'))
    ScriptApp.newTrigger('tick').timeBased().everyMinutes(5).create();
}
function uninstall() {
  ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='tick').forEach(t=>ScriptApp.deleteTrigger(t));
  props().deleteProperty('pair'); props().deleteProperty('started');
}
function onOpen() {
  SpreadsheetApp.getUi().createMenu('学习秘书').addItem('启用邮件提醒','install')
    .addItem('连接本机','showPair').addItem('保存网页应用地址','saveExec')
    .addItem('检查状态','status').addItem('立即检查一次','runNow')
    .addItem('暂停提醒及本机连接','uninstall').addToUi();
}
function showPair() {
  const p=props(), token=p.getProperty('pair'), live=ScriptApp.getService().getUrl()||'';
  if (!token) throw Error('请先运行 install 并部署为网页应用。');
  const url=p.getProperty('exec')||(/\/exec$/.test(live)?live:'');
  const ui=SpreadsheetApp.getUi();
  ui.alert('复制到本机配对窗口',(url?'网页应用地址：\n'+url+'\n\n':
    '还没有保存网页应用地址：请在「部署 → 管理部署」复制以 /exec 结尾的网址，'
    +'再点「学习秘书 → 保存网页应用地址」存一次。\n\n')
    +'配对密钥：\n'+token,ui.ButtonSet.OK);
}
function saveExec() {
  const ui=SpreadsheetApp.getUi();
  const r=ui.prompt('保存网页应用地址','粘贴「部署 → 管理部署」中以 /exec 结尾的网页应用地址。\n'
    +'以 /dev 结尾的测试地址只有登录的浏览器能打开，本机程序用不了。',ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton()!==ui.Button.OK) return;
  const url=r.getResponseText().trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url))
    throw Error('请粘贴以 /exec 结尾的网页应用地址。表格菜单里拿到的 /dev 地址不算。');
  props().setProperty('exec',url);
  showPair();
}
function status() {
  ensureTabs();
  const p=props();
  if (p.getProperty('started')&&!ScriptApp.getProjectTriggers().some(x=>x.getHandlerFunction()==='tick'))
    ScriptApp.newTrigger('tick').timeBased().everyMinutes(5).create();
  const ago=v=>v?stamp(new Date(Number(v))):'无';
  const reply=rows(sheet('回复记录')), out=rows(sheet('发件记录')), list=rows(sheet('任务'));
  const tail=reply.slice(-3).map(r=>r[1]+'  '+r[3]).join('\n')||'（还没有收到任何回复邮件）';
  SpreadsheetApp.getUi().alert('学习秘书状态',[
    '账号：'+(p.getProperty('owner')||'未安装'),
    '安装：'+ago(p.getProperty('started'))+'　最近成功检查：'+ago(p.getProperty('cursor')),
    'tick 触发器：'+ScriptApp.getProjectTriggers().filter(x=>x.getHandlerFunction()==='tick').length+' 个',
    '任务 '+list.length+' 行｜发件 '+out.length+' 行｜回复 '+reply.length+' 行',
    '待解析 '+reply.filter(r=>r[3]==='待解析').length+' 封｜未发出 '+out.filter(r=>r[4]!=='已发送').length+' 封',
    '最近回复：\n'+tail].join('\n'),SpreadsheetApp.getUi().ButtonSet.OK);
}
function runNow() {
  const before=rows(sheet('回复记录')).length;
  try { tick(); } catch (e) { throw Error('执行失败：'+e.message); }
  ensureTabs();
  SpreadsheetApp.getUi().alert('已立即检查一次',
    '回复记录 '+before+' → '+rows(sheet('回复记录')).length+' 行。结果见表格与邮箱。',
    SpreadsheetApp.getUi().ButtonSet.OK);
}
function tasks() {
  const tab=sheet('任务');
  const seen=new Set();
  return rows(tab).flatMap(([id,title,due,status,progress,updated,op],i)=>{
    if (!title.trim()) return [];
    if (!id) { id=key(); put(tab,i+2,1,[id]); }
    if (seen.has(id)) throw Error('任务编号重复，请检查第 '+(i+2)+' 行');
    seen.add(id);
    return [{id,title,due,status:status||'待办',progress:Number(progress||0),updated,op,row:i+2}];
  });
}
function view(t) { return [t.id,t.title,t.due,t.status,t.progress]; }
function listing(day,review) {
  const all=tasks();
  const selected=all.filter(t=>(t.status!=='已完成' && (!t.due || t.due.slice(0,10)<=day)) ||
    (review && t.updated.slice(0,10)===day)).sort((a,b)=>a.due.localeCompare(b.due)||a.title.localeCompare(b.title));
  const waiting=rows(sheet('回复记录')).filter(r=>['待解析','待归档'].includes(r[3])).length;
  const lines=selected.map((t,i)=>(i+1)+'. '+t.title+'　'+t.status+' '+t.progress+'%'+(t.due?'　'+t.due:''));
  if (review) lines.unshift('今日已完成 '+all.filter(t=>t.status==='已完成'&&t.updated.startsWith(day)).length+' 项');
  if (!selected.length) lines.push('当前没有到期任务。');
  lines.push('待本机解析的回复：'+waiting+' 封。','可回复“完成 2”“新增 任务名”或直接描述进度。');
  return {body:lines.join('\n'),snap:selected.map(view)};
}
function enqueue(id,title,body,snap) {
  const tab=sheet('发件记录');
  if (!rows(tab).some(r=>r[0]===id))
    append(tab,[id,'[学习秘书] '+title+' [SS-'+id+']',body,JSON.stringify(snap),'待发送',stamp(new Date())]);
}
function encodeHeader(s) { return '=?UTF-8?B?'+Utilities.base64Encode(s,Utilities.Charset.UTF_8)+'?='; }
function flushMail() {
  const tab=sheet('发件记录'), me=props().getProperty('owner');
  rows(tab).forEach(([id,subject,body,,state],i)=>{
    if (state==='已发送') return;
    const mid='ss.'+id+'@study-planner.local';
    if (state.startsWith('发送中') && Date.now()-Number(state.split(' ')[1])<600000) return;
    const found=state.startsWith('发送中') && (Gmail.Users.Messages.list('me',{q:'in:sent rfc822msgid:'+mid,maxResults:1}).messages||[]).length;
    if (!found) {
      put(tab,i+2,5,['发送中 '+Date.now()]); SpreadsheetApp.flush();
      const encoded=Utilities.base64Encode(body,Utilities.Charset.UTF_8).match(/.{1,76}/g)||[];
      const mime=['To: '+me,'Subject: '+encodeHeader(subject),'Message-ID: <'+mid+'>','X-Study-Secretary: 1','MIME-Version: 1.0','Content-Type: text/plain; charset=utf-8','Content-Transfer-Encoding: base64','',...encoded].join('\r\n');
      Gmail.Users.Messages.send({raw:Utilities.base64EncodeWebSafe(mime,Utilities.Charset.UTF_8)},'me');
    }
    put(tab,i+2,5,['已发送']);
  });
}
function bodyOf(text) {
  return text.split(/\r?\n(?=>|On .{1,500}wrote:|在.{1,500}写道[：:]|.{0,350}<[^<>\n]+@[^<>\n]+>.{0,30}(?:写道|wrote)[：:]|[- ]*(?:Original Message|原始邮件|Forwarded message)[- ]*)/i)[0].trim();
}
function ingest() {
  const p=props(), previous=Number(p.getProperty('cursor')||p.getProperty('started'));
  const now=Date.now(), tab=sheet('回复记录'), known=new Set(rows(tab).map(r=>r[0]));
  const out=rows(sheet('发件记录')), owner=p.getProperty('owner').toLowerCase();
  const messages=[]; let page;
  do {
    const response=Gmail.Users.Messages.list('me',{labelIds:['SENT'],q:'to:'+owner+' subject:"学习秘书" after:'+Math.floor((previous-300000)/1000),maxResults:100,pageToken:page});
    for(const item of response.messages||[]) {
      if(known.has('m'+item.id)) continue;
      const m=GmailApp.getMessageById(item.id);
      if(m.getDate().getTime()<Number(p.getProperty('started'))||m.getHeader('X-Study-Secretary')==='1') continue;
      if(!/^((re|回复)[：:]\s*)*(\[学习秘书\]|学习秘书)/i.test(m.getSubject())) continue;
      messages.push(m);
    }
    page=response.nextPageToken;
  } while(page);
  messages.sort((a,b)=>a.getDate()-b.getDate());
  for(const m of messages) {
    const parent=m.getSubject().match(/\[SS-([a-zA-Z0-9_-]+)\]/);
    const source=parent && out.find(r=>r[0]===parent[1]);
    const raw=bodyOf(m.getPlainBody()).slice(0,12000);
    const snap=source?JSON.parse(source[3]):tasks().filter(t=>t.status!=='已完成').map(view);
    const archive=/^学习秘书[\s｜:：-]+存档(?:$|[\s｜:：-])/.test(m.getSubject());
    const media=archive?'存档':attachmentsOf(m).length?'附件':'';
    append(tab,['m'+m.getId(),stamp(m.getDate()),raw,'新回复','',JSON.stringify(snap),'',media]);
  }
  p.setProperty('cursor',String(now));
}
function validTime(s) {
  if(!/^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d$/.test(s)) return false;
  const d=new Date(s.replace(' ','T')+':00+08:00'); return !isNaN(d) && stamp(d)===s;
}
function planChanges(ops,snap,current,mailId,when) {
  if(!Array.isArray(ops)||ops.length>30) throw Error('操作数量无效');
  const seen=new Set();
  return ops.map(o=>{
    const previous=snap.find(t=>t[0]===o.id), t=current.find(t=>t.id===o.id);
    if(!previous||!t||seen.has(o.id)) throw Error('任务不明确，请回复新清单重新指定');
    seen.add(o.id);
    if(o.progress!==null && (!Number.isInteger(o.progress)||o.progress<0||o.progress>100)) throw Error('进度无效');
    if(o.due!==null && !validTime(o.due)) throw Error('计划时间无效');
    if(o.due===null && o.progress===null) throw Error('没有更新内容');
    if(t.op!==mailId && JSON.stringify(view(t))!==JSON.stringify(previous)) throw Error('清单发出后任务已变化，请查看最新清单');
    const percent=o.progress===null?t.progress:o.progress;
    const state=o.progress===null?t.status:percent===100?'已完成':percent===0?'待办':'进行中';
    return {row:t.row,values:[o.due||t.due,state,percent,when,mailId],note:t.title+'：'+state+' '+percent+'%'+(o.due?'，改至 '+o.due:''),skip:t.op===mailId};
  });
}
function createTasks(items,mailId,when,day) {
  const tab=sheet('任务'), made=[];
  items.forEach((a,i)=>{
    const nid='t'+mailId.slice(1)+'_'+i;
    if(!tasks().some(t=>t.id===nid)) append(tab,[nid,a.title,a.due||day+' 08:00','待办',0,when,mailId]);
    made.push(a.title);
  });
  return made;
}
function attachmentsOf(message) {
  return message.getAttachments({includeInlineImages:false,includeAttachments:true});
}
function queuedJob(row) {
  const job={id:row[0],sent:row[1],text:row[2],tasks:JSON.parse(row[5])};
  if(!['附件','存档','图片'].includes(row[7])) return job;
  job.archiveOnly=row[7]==='存档' || !job.text.trim() || /^(存档|只存档|保存附件)[。！!]?$/.test(job.text.trim());
  const message=GmailApp.getMessageById(job.id.slice(1));
  if(!message) {
    job.fileError='找不到原邮件，请重新发送。';
    return job;
  }
  const files=attachmentsOf(message);
  if(files.length>12 || files.reduce((n,file)=>n+file.getSize(),0)>12*1024*1024) {
    job.fileError='请分封发送，每封最多 12 个附件，合计不超过 12 MB。';
    return job;
  }
  job.files=files.map(file=>({name:file.getName(),data:Utilities.base64Encode(file.getBytes())}));
  if(row[7]==='存档') {
    job.note=bodyOf(message.getPlainBody()).trim();
    if(job.note.length>200000) job.fileError='正文过长，请作为文本附件发送。';
  }
  if(!files.length && !job.note) job.fileError='未找到可保存的正文或普通附件。';
  return job;
}
function processInbox() {
  const tab=sheet('回复记录');
  rows(tab).forEach(([id,when,raw,state,result,snapshot,proposal,media],i)=>{
    if (!['新回复','待解析','待归档'].includes(state)) return;
    const snap=JSON.parse(snapshot), day=when.slice(0,10), text=raw.trim();
    let replySnap=snap, final='已处理', note='', ops=null;
    const complete=text.match(/^完成\s*(\d+)[。！!]?$/);
    const addLines=text.split(/\r?\n/).map(l=>l.trim()).filter(l=>/^新增\s+/.test(l))
      .map(l=>l.replace(/^新增\s+/,'').slice(0,180)).slice(0,20);
    if(state!=='新回复'&&!proposal) return;
    if(!proposal && ['附件','存档','图片'].includes(media)) {
      enqueue('q'+id,'收到回复','已收到，等待本机定时归档。',snap);
      put(tab,i+2,4,['待归档']);
      return;
    }
    let archiveNote='';
    if(proposal) {
      const p=JSON.parse(proposal), adds=p.adds||[];
      archiveNote=p.archiveNote||'';
      if (p.kind==='update') ops=p.ops;
      else if(p.kind==='noop') note=archiveNote?'':'已记录，无任务变更。';
      else if(p.kind==='clarify') {final='需澄清';note=media?'任务未更改。请核对附件或补充任务名称、时间和操作。':'请说明任务名称、进度或要调整的日期；新增任务请单独一行写「新增 任务名」。';}
      if(adds.length) {
        if(adds.some(a=>!a||typeof a.title!=='string'||!a.title.trim()||a.title.length>180||(a.due&&!validTime(a.due)))) {
          final='需澄清'; note='新增内容不完整，请写「新增 任务名」，时间用 YYYY-MM-DD HH:mm。';
        } else {
          const names=createTasks(adds.map(a=>({title:a.title.trim(),due:a.due})),id,when,day);
          note=(note?note+'\n':'')+'已新增：'+names.join('、');
        }
      }
    } else if(complete) {
      const row=snap[Number(complete[1])-1];
      if(!row || !/\[SS-/.test(GmailApp.getMessageById(id.slice(1)).getSubject())) {final='需澄清';note='请在带编号的清单邮件下回复对应编号。';}
      else ops=[{id:row[0],progress:100,due:null}];
    } else if(addLines.length) {
      note='已新增：'+createTasks(addLines.map(x=>({title:x,due:null})),id,when,day).join('、');
    } else if(/^(查询|待办|今天还有什么|今天的待办)[？?。]?$/.test(text)) {
      const list=listing(stamp(new Date()).slice(0,10),false);note=list.body;replySnap=list.snap;
    } else if(/^(收到|知道了|好的|好|ok|谢谢)[。！!]?$/i.test(text)||!text) note='已记录，无任务变更。';
    else {
      enqueue('q'+id,'收到回复','已收到，等待本机解析。',snap);
      put(tab,i+2,4,['待解析']);return;
    }
    if(ops!==null) {
      let changes;
      try {changes=planChanges(ops,snap,tasks(),id,when);}
      catch(e){final='需澄清';note=e.message;}
      if(changes) {
        for(const c of changes) if(!c.skip) put(sheet('任务'),c.row,3,c.values);
        note=changes.map(c=>c.note).join('\n')||'已记录，无任务变更。';
      }
    }
    note=[archiveNote,note].filter(Boolean).join('\n');
    enqueue('r'+id,'回复结果',note,replySnap);
    put(tab,i+2,4,[final,note]);
  });
}
function tick() {
  locked(()=>{
    if(!props().getProperty('started')) return;
    ingest(); processInbox();
    const now=new Date(), local=stamp(now), day=local.slice(0,10);
    for(const [time,kind] of SLOTS) {
      const scheduled=new Date(day+'T'+time+':00+08:00');
      if(scheduled>now||scheduled.getTime()<Number(props().getProperty('started'))) continue;
      const id='s'+day.replace(/-/g,'')+time.replace(':','');
      if(rows(sheet('发件记录')).some(r=>r[0]===id)) continue;
      const list=listing(day,kind==='复盘');
      enqueue(id,day+' '+time+' '+kind,list.body,list.snap);
    }
    flushMail();
  });
}
function doPost(e) {
  const json=x=>ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON);
  try {
    const req=JSON.parse(e.postData.contents), token=props().getProperty('pair');
    if(!token||req.token!==token) return json({error:'配对失败'});
    return json(locked(()=>{
      const tab=sheet('回复记录'), entries=rows(tab);
      if(req.action==='next') {
        const r=entries.find(r=>!r[6] && (r[3]==='待解析'||(req.archive===true && r[3]==='待归档')));
        const response={job:r?queuedJob(r):null};
        if(req.brief===true) {
          response.briefTasks=tasks().map(({title,due,status,progress,updated})=>
            ({title,due,status,progress,updated}));
        }
        return response;
      }
      if(req.action==='mail') {
        const subject=String(req.subject||'').trim().slice(0,200), body=String(req.body||'').slice(0,20000);
        if(!subject||!body) throw Error('邮件内容为空');
        enqueue('b'+String(req.id||Date.now()).slice(0,60),subject,body,[]);
        flushMail();
        return {ok:true};
      }
      if(req.action!=='submit') throw Error('未知请求');
      const idx=entries.findIndex(r=>r[0]===req.id);
      if(idx<0) throw Error('邮件不存在');
      const p=req.proposal;
      if(!p || !['update','add','noop','clarify'].includes(p.kind)||!Array.isArray(p.ops)
        ||!Array.isArray(p.adds)||p.ops.length+p.adds.length>30||JSON.stringify(p).length>16000)
        throw Error('解析格式无效');
      if(entries[idx][3]==='待归档'&&!p.archiveNote) throw Error('本机尚未确认文件保存结果');
      if(['待解析','待归档'].includes(entries[idx][3])&&!entries[idx][6]) put(tab,idx+2,7,[JSON.stringify(p)]);
      return {ok:true};
    }));
  } catch(err) {return json({error:String(err.message).slice(0,180)});}
}
