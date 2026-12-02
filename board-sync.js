'use strict';

const DRAFT_KEY='obifre.mysql.boardDraft:'+location.pathname;
const draftStorage=window.Capacitor?.isNativePlatform?.()===true?localStorage:sessionStorage;
let version=null, pending=false, lastSync=null, writeRunning=false, readRunning=false, cloudReady=false;
let blocked=false, editNumber=0;
const pendingWarning=document.getElementById('pendingSyncWarning');
const retry=document.createElement('button');
retry.type='button';retry.className='btn';retry.textContent='再同期';retry.hidden=true;
const backup=document.createElement('button');
backup.type='button';backup.className='btn';backup.textContent='未同期データを保存';backup.hidden=true;
const useLatest=document.createElement('button');
useLatest.type='button';useLatest.className='btn';useLatest.textContent='最新データを読み込む';useLatest.hidden=true;
pendingWarning.after(retry,backup,useLatest);
retry.onclick=()=>{if(pending)flushWrites();else refreshBoard()};
backup.onclick=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='obifre-unsynced.json';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
useLatest.onclick=()=>{
  if(!confirm('このタブの未同期の編集を破棄して最新データを読み込みますか？'))return;
  pending=false;blocked=false;version=null;persistDraft();refreshBoard();
};
function paintSyncMeta(){
  document.getElementById('lastSyncTime').textContent='最終同期：'+(lastSync?lastSync.toLocaleString('ja-JP',{hour12:false}):'未確認');
  pendingWarning.hidden=!pending;
  backup.hidden=!pending;
  useLatest.hidden=!blocked;
}
function setSyncStatus(message, canRetry=false){
  document.getElementById('syncStatus').textContent=message;
  retry.hidden=!canRetry;
  paintSyncMeta();
}
function persistDraft(){
  try{
    if(pending)draftStorage.setItem(DRAFT_KEY,JSON.stringify({data,version}));
    else draftStorage.removeItem(DRAFT_KEY);
  }catch(error){console.error(error)}
}
function applyBoard(record){
  version=record.version;
  data=record.data;
  flightTemplate=Array.isArray(data.flightTemplate)&&data.flightTemplate.length
    ?data.flightTemplate:DEFAULT_FLIGHT_TEMPLATE.map(x=>({...x}));
  lastSync=new Date();
  render();
  if(activeCommentTaskId)renderComments();
}
function save(){
  if(!cloudReady||!version)return;
  pending=true;editNumber++;
  persistDraft();render();flushWrites();
}
async function flushWrites(){
  if(writeRunning||!cloudReady||blocked||!version)return;
  writeRunning=true;
  try{
    while(pending&&cloudReady){
      const before=editNumber;
      const snapshot=structuredClone(data);
      setSyncStatus('保存中…');
      const record=await Obifre.request('board.php','PUT',{version,data:snapshot});
      if(!cloudReady)return;
      version=record.version;
      if(before===editNumber)pending=false;
      persistDraft();
      lastSync=new Date();
      setSyncStatus('同期済み');
    }
  }catch(error){
    if(error.status===401||error.status===403){lockBoard();return}
    blocked=error.status===409;
    setSyncStatus('同期エラー: '+error.message,!blocked);
  }finally{writeRunning=false}
}
async function refreshBoard(){
  if(!cloudReady||readRunning||pending||writeRunning)return;
  readRunning=true;
  const before=editNumber;
  const previousVersion=version;
  try{
    const record=await Obifre.request('board.php');
    if(!cloudReady||pending||editNumber!==before)return;
    if(version!==record.version)applyBoard(record);
    lastSync=new Date();
    document.querySelector('main').inert=false;
    setSyncStatus('オンライン同期中');
    if(!previousVersion&&(ensureRequestedGroups() | ensureMixGroup() | ensureRequestedInstructors() | ensureRequestedMembersAndTraining()))save();
  }catch(error){
    if(error.status===401||error.status===403){lockBoard();return}
    setSyncStatus('接続失敗: '+error.message,true);
  }finally{readRunning=false}
}
function initCloud(gate=Obifre.boardGate){
  const unlock=()=>{
    cloudReady=true;
    try{
      const draft=JSON.parse(draftStorage.getItem(DRAFT_KEY)||'null');
      if(draft?.version){
        applyBoard(draft);
        pending=true;
        document.querySelector('main').inert=false;
        flushWrites();
        return;
      }
    }catch(error){console.error(error)}
    refreshBoard();
  };
  lockBoard=gate(unlock,(explicitLogout)=>{
    cloudReady=false;
    pending=false;blocked=false;version=null;data={members:[],tasks:[]};
    if(explicitLogout)persistDraft();
    undoSnapshot=null;hideUndo();
    document.querySelector('main').inert=true;
    lastSync=null;render();
    if(activeCommentTaskId)closeComments();
    setSyncStatus('未接続');
  },()=>!pending||confirm('未同期の編集はログアウトすると消去されます。ログアウトしますか？'));
  setInterval(()=>{
    if(cloudReady&&!document.hidden){if(pending&&!blocked)flushWrites();else refreshBoard()}
  },15000);
  window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
}
let lockBoard;
