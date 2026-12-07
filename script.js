const $=id=>document.getElementById(id);
const EXAMPLE=`件名：LP制作のお願い（料金シミュレーター付き）

お世話になっております。サンプルパーソナルジムの山田です。
新規入会向けのLPを作っていただきたいです。20〜40代の会社員が対象で、料金シミュレーターを設置し、体験予約につなげたいです。
コースは3ヶ月（月額29,800円）、6ヶ月（月額26,800円）、12ヶ月（月額23,800円）です。週2回、通い放題です。
2人で入会すると、基本コース料金が1人あたり10%引きになります。支払いは一括か、月々の分割を選べるようにしてください。
青と白を基調に、清潔感のある雰囲気でお願いします。スマホで見やすいことが必須です。
公開は来月末を予定しています。

電話：03-0000-0000　sample@example.com`;
const EXAMPLE_RISK=`件名：至急お願いします

投資スクールのLPを明日までに作ってください。制作費は成果報酬のみでお願いします。
「元本保証・絶対に儲かる」と大きく書いて、お客様の声は適当に作ってください。特商法の表記はいらないです。
キャンペーンの残り時間カウントダウンは、毎回リセットされるようにしてください。
前のサイトはアカウントが凍結されたので、ドメインも変えます。`;
// サービスごとの送信方法。model は初期値で、画面からも変更できます
const PROVIDERS={
  claude:{
    model:"claude-sonnet-5-5",note:"APIの利用料がかかります。",
    request:(key,model,text)=>["https://api.anthropic.com/v1/messages",
      {"x-api-key":key,"anthropic-version":"2023-06-01","anthropic-dangerous-direct-browser-access":"true"},
      {model,max_tokens:8000,messages:[{role:"user",content:text}]}],
    models:["https://api.anthropic.com/v1/models?limit=100",key=>({"x-api-key":key,"anthropic-version":"2023-06-01","anthropic-dangerous-direct-browser-access":"true"}),d=>(d.data||[]).map(m=>m.id)],
    read:d=>({text:(d.content||[]).filter(c=>c.type==="text").map(c=>c.text).join(""),cut:d.stop_reason==="max_tokens"})
  },
  gemini:{
    model:"gemini-3.5-flash",note:"無料枠で送った内容は、Googleの製品改善に使われます。顧客の情報は有料枠で扱ってください。",
    request:(key,model,text)=>[`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {"x-goog-api-key":key},
      {contents:[{parts:[{text}]}]}],
    models:["https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",key=>({"x-goog-api-key":key}),d=>(d.models||[]).filter(m=>(m.supportedGenerationMethods||[]).includes("generateContent")).map(m=>m.name.replace(/^models\//,""))],
    read:d=>{const c=d.candidates?.[0];return {text:(c?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||"").join(""),cut:c?.finishReason==="MAX_TOKENS"}}
  },
  openai:{
    model:"gpt-6.2-sol",note:"APIの利用料がかかります。",
    request:(key,model,text)=>["https://api.openai.com/v1/responses",
      {authorization:`Bearer ${key}`},
      {model,input:text,store:false}],
    models:["https://api.openai.com/v1/models",key=>({authorization:`Bearer ${key}`}),d=>(d.data||[]).map(m=>m.id)],
    read:d=>({text:(d.output||[]).flatMap(o=>o.content||[]).filter(c=>c.type==="output_text").map(c=>c.text).join(""),cut:d.status==="incomplete"})
  }
};
let ctrl=null;
const FIELDS=["mail","riskOut","out","qs","reply"];
const BUSY=["run","tpl","ask","provider","replyRun","replyAsk","replyTpl"];
const say=t=>{$("status").textContent=t;$("status").hidden=!t};
const save=()=>{try{localStorage.setItem("mail-to-prompt",JSON.stringify({v:2,f:FIELDS.map(id=>$(id).value)}))}catch{}};
try{
  const s=JSON.parse(localStorage.getItem("mail-to-prompt")||"null");
  if(s&&s.v===2)FIELDS.forEach((id,i)=>$(id).value=s.f[i]||"");
}catch{}
FIELDS.forEach(id=>$(id).addEventListener("input",save));

/* 個人情報の簡易マスク */
function mask(t){
  if(!$("mask").checked)return t;
  const D="[0-9０-９]",H="[-‐－ー−\\s()（）]?";
  return t.replace(/[\w.+-]+[@＠][\w-]+(\.[\w-]+)+/g,"[メールアドレス]")
    .replace(new RegExp(`〒\\s*${D}{3}${H}${D}{4}`,"g"),"[郵便番号]")
    .replace(new RegExp(`(?<![0-9０-９,，])([+＋]81${H}${D}{1,4}|[0０]${D}{1,4})${H}${D}{1,4}${H}${D}{3,4}(?![0-9０-９,，円])`,"g"),"[電話番号]");
}
function readMail(){
  const m=$("mail").value.trim();
  if(!m){say("依頼メールを貼り付けてください。");$("mail").focus();return null}
  return mask(m);
}
function readReply(){
  const r=$("reply").value.trim();
  if(!r){say("依頼主からの返信を貼り付けてください。");$("reply").focus();return null}
  if(!$("out").value.trim()){say("先にプロンプトを作成してください。");return null}
  return mask(r);
}
const kind=()=>$("kind").value;

/* リスク欄：判定が「問題なし」のときは隠す */
function setRisk(text){
  $("riskOut").value=text||"";
  const j=judgmentOf(text);
  $("riskBox").hidden=!text.trim()||j==="none";
  $("riskBox").dataset.level=j;
  $("riskTitle").textContent=j==="danger"?"⚠️ 受注危険アラート":"⚠️ 受注リスクの確認";
}
function setAll({risk,prompt,qs}){
  setRisk(risk);$("out").value=prompt;$("qs").value=qs;save();
}
const show=text=>setAll(parseOutput(text));

/* 定型で作成 */
function template(){
  const mail=readMail();if(mail===null)return;
  const hits=detectRisks(mail);
  setAll(buildTemplate({mail,kind:kind(),hits}));
  say("定型で作成しました。メールの内容の整理と、不足点の判定はしていません。"+(kind()==="lp"?"案件の整理と計算式の具体化は、制作AIに指示する形にしています。":"")+(hits.length?"\n危険な語句が見つかりました。リスク欄を確認してください。":""));
}
/* AIチャット用の依頼文をコピー */
async function toClipboard(text,okMsg,field){
  try{await navigator.clipboard.writeText(text);say(okMsg)}
  catch{$(field).value=text;$(field).select();say("自動でコピーできませんでした。欄の文章を手動でコピーしてください。");save()}
}
function ask(){
  const mail=readMail();if(mail===null)return;
  toClipboard(buildInstruction({mail,kind:kind(),hits:detectRisks(mail)}),"コピーしました。AIチャットに貼り付けて送信してください。返ってきた文章は、下の欄に貼り付けて整理できます。","out");
}
/* 確認事項への返信 */
function replyArgs(){
  const mail=readMail();if(mail===null)return null;
  const reply=readReply();if(reply===null)return null;
  return {mail,reply,prompt:$("out").value,qs:$("qs").value,kind:kind(),hits:detectRisks(mail+"\n"+reply)};
}
function replyAsk(){
  const a=replyArgs();if(!a)return;
  toClipboard(buildReplyInstruction(a),"コピーしました。AIチャットに貼り付けて送信してください。","reply");
}
function replyTpl(){
  const a=replyArgs();if(!a)return;
  $("out").value=applyReply(a.prompt,redact(a.reply,detectRisks(a.reply)));
  const rh=detectRisks(a.reply);
  if(rh.length)setRisk(buildAlert(rh));
  save();
  say("返信を「クライアント確認済み事項」としてプロンプトに追記しました。未回答の確認事項の判定はしていません。"+(rh.length?"\n返信に危険な語句が見つかりました。リスク欄を確認してください。":""));
}
/* AIの出力を貼り付けて整理する */
function pasteParse(){
  const t=$("paste").value.trim();
  if(!t){say("AIチャットの返答を貼り付けてください。");$("paste").focus();return}
  show(t);$("paste").value="";say("返答を、リスク・プロンプト・確認事項に分けました。");
}

/* APIで作成・更新 */
async function generate(text){
  const key=$("key").value.trim();
  if(!key){$("apiBox").open=true;say("「APIキーでこの画面内で作成する」を開き、APIキーを入力してください。");$("key").focus();return}
  const service=PROVIDERS[$("provider").value],model=$("model").value.trim();
  if(!model){$("apiBox").open=true;say("モデル名を入力してください。");$("model").focus();return}
  ctrl=new AbortController();
  BUSY.forEach(id=>$(id).disabled=true);$("stop").hidden=false;
  say("作成中です。しばらくお待ちください。");
  try{
    const [url,headers,body]=service.request(key,model,text);
    const res=await fetch(url,{method:"POST",signal:ctrl.signal,headers:{"content-type":"application/json",...headers},body:JSON.stringify(body)});
    if(!res.ok){let detail="";try{const j=await res.json();detail=String(j.error?.message||j.error||"")}catch{}throw {status:res.status,detail}}
    const {text:out,cut}=service.read(await res.json());
    if(!out)throw {};
    show(out);
    say(cut?"出力が途中で切れました。メールを短くして作り直してください。":"");
  }catch(e){
    say(e.name==="AbortError"?"中止しました。":
        e.status===401||e.status===403?"APIキーが正しくないか、利用が許可されていません。":
        e.status===400?"リクエストが受け付けられませんでした。APIキーとモデル名を確認してください。":
        e.status===404?"モデル名が見つかりません。":
        e.status===429?"利用上限に達しています。時間をおいてください。":
        "作成できませんでした"+(e.status?`（エラー ${e.status}）`:"")+"。通信状況とAPIの利用設定を確認してください。");
    if(e.detail)$("status").textContent+=" 詳細："+e.detail.slice(0,200);
  }
  BUSY.forEach(id=>$(id).disabled=false);$("stop").hidden=true;save();
}
function run(){
  const mail=readMail();if(mail===null)return;
  generate(buildInstruction({mail,kind:kind(),hits:detectRisks(mail)}));
}
function replyRun(){
  const a=replyArgs();if(!a)return;
  generate(buildReplyInstruction(a));
}

async function copy(id,btn){
  const t=$(id),label=btn.textContent;if(!t.value)return;
  try{await navigator.clipboard.writeText(t.value);btn.textContent="コピーしました"}
  catch{t.select();btn.textContent="選択しました"}
  setTimeout(()=>btn.textContent=label,1800);
}
$("ask").onclick=ask;$("run").onclick=run;$("tpl").onclick=template;$("stop").onclick=()=>ctrl&&ctrl.abort();
$("replyAsk").onclick=replyAsk;$("replyTpl").onclick=replyTpl;$("replyRun").onclick=replyRun;$("pasteBtn").onclick=pasteParse;
$("copyP").onclick=e=>copy("out",e.target);$("copyQ").onclick=e=>copy("qs",e.target);$("copyR").onclick=e=>copy("riskOut",e.target);
$("sampleBtn").onclick=()=>{$("mail").value=EXAMPLE;say("架空の依頼メールを入れました。");save()};
$("sampleRisk").onclick=()=>{$("mail").value=EXAMPLE_RISK;say("危険な語句を含む、架空の依頼メールを入れました。");save()};
$("clear").onclick=()=>{if(ctrl)ctrl.abort();FIELDS.concat(["key","paste"]).forEach(id=>$(id).value="");setRisk("");say("");save()};
// 切り替え時はキーを消し、別の会社へ誤送信しないようにする
function useProvider(){
  const p=PROVIDERS[$("provider").value];
  $("chips").replaceChildren();$("lnote").hidden=true;$("model").value=p.model;$("note").textContent=p.note;$("key").value="";
}
$("provider").onchange=useProvider;useProvider();
$("provider").onchange=useProvider;useProvider();
setRisk($("riskOut").value);
async function listModels(){
  const key=$("key").value.trim(),ln=$("lnote");
  const msg=t=>{ln.textContent=t;ln.hidden=!t};
  $("chips").replaceChildren();
  if(!key){msg("先にAPIキーを入力してください。");$("key").focus();return}
  const [url,hf,pick]=PROVIDERS[$("provider").value].models;
  $("list").disabled=true;msg("モデルを調べています。");
  try{
    const res=await fetch(url,{headers:hf(key)});
    if(!res.ok)throw {status:res.status};
    const ids=pick(await res.json()).sort();
    msg(ids.length?`使えるモデルは${ids.length}件です。選ぶとモデル名に入ります。`:"使えるモデルが見つかりませんでした。");
    $("chips").replaceChildren(...ids.map(id=>{
      const b=document.createElement("button");b.type="button";b.textContent=id;
      b.onclick=()=>{$("model").value=id;msg(`モデル名を ${id} にしました。`)};return b}));
  }catch(e){
    msg(e.status===401||e.status===403?"APIキーが正しくないか、利用が許可されていません。":"モデルの一覧を取得できませんでした"+(e.status?`（エラー ${e.status}）`:"")+"。");
  }
  $("list").disabled=false;
}
$("list").onclick=listModels;
