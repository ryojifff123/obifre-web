(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const element=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text??''});
  const api=(action,query={},body,binary=false)=>Obifre.request('memory.php?'+new URLSearchParams({action,...query}),body?'POST':'GET',body,binary);
  const oral=(action,body)=>Obifre.request('memory-oral.php?'+new URLSearchParams({action}),'POST',body);
  const status=text=>{$('memoryProgress').textContent=text;};
  const oralStatus=text=>{$('oralStatus').textContent=text;};
  let busy=false;
  const query=new URLSearchParams(location.search);

  function button(label,operation) {
    const result=element('button',label);
    result.type='button';
    result.onclick=async()=>{
      try{await operation();}catch(error){status(error.message);}
    };
    return result;
  }
  async function showPage(id,page){
    const response=await api('page',{id,page});
    $('sourceTitle').textContent=response.document.title+' · '+response.page+'ページ';
    $('sourceText').textContent=response.text||'テキストを抽出できませんでした';
    $('sourceDialog').showModal();
  }
  async function original(document){
    const blob=await api('file',{id:document.id},undefined,true);
    return new File([blob],document.filename,{type:blob.type});
  }
  async function download(document){
    const file=await original(document);
    const url=URL.createObjectURL(file);
    const link=element('a');
    link.download=file.name;
    link.href=url;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  async function refresh(){
    const response=await api('list');
    $('documents').replaceChildren(...response.documents.map(doc=>{
      const item=element('li');
      const actions=element('div');
      actions.className='memory-actions';
      actions.append(button('原本を保存',()=>download(doc)));
      if(!doc.pages_expected||Number(doc.scanned)<Number(doc.pages_expected)||Number(doc.indexed)<Number(doc.scanned)){
        actions.append(button('解析をやり直す',async()=>run(async()=>index(doc.id,await original(doc)))));
      }
      if(response.admin){
        actions.append(button('名前・分類を変更',async()=>{
          const title=prompt('資料名',doc.title);
          if(title===null)return;
          const category=prompt('分類',doc.category);
          if(category===null)return;
          await api('metadata',{},{id:doc.id,title,category});await refresh();
        }),button('削除',async()=>{
          if(!confirm('「'+doc.title+'」の原本と索引を削除しますか？'))return;
          await api('delete',{},{id:doc.id});await refresh();
        }));
      }
      item.append(element('h3',doc.title),element('p',[doc.category,
        doc.pages_expected?doc.indexed+' / '+doc.pages_expected+'ページを検索可能':'未解析',
        Number(doc.scanned)>Number(doc.indexed)?'抽出できなかったページあり':''].filter(Boolean).join(' · ')),actions);
      return item;
    }));
  }
  async function index(id,file){
    let pages=[];
    const byteLimit=new TextEncoder();
    function bounded(raw){
      let text=[...raw].slice(0,13000).join('');
      while(byteLimit.encode(text).length>39500)text=text.slice(0,Math.floor(text.length*.9));
      return text;
    }
    await window.ObifreMemoryExtract.extract(file,async(number,total,raw)=>{
      pages.push({number,text:bounded(raw)});
      status(file.name+' · '+number+' / '+total+'ページを解析');
      if(pages.length===6||number===total){
        await api('index',{},{id,total,pages});
        pages=[];
      }
    });
  }
  async function upload(file,title){
    const form=new FormData();
    form.append('file',file);
    form.append('category',$('uploadForm').elements.category.value.trim()||'未分類');
    if(title)form.append('title',title);
    status(file.name+' を登録中…');
    const response=await api('upload',{},form);
    if(!response.already_exists||!response.document.pages_expected)await index(response.document.id,file);
  }
  async function run(operation){
    if(busy)return;
    busy=true;
    try{await operation();status('更新しました');}catch(error){status(error.message+'。原本が登録済みなら解析をやり直せます。');}
    finally{busy=false;try{await refresh();}catch{}}
  }
  async function uploadMany(files){
    await run(async()=>{
      const failed=[];
      for(const file of files){
        try{await upload(file);}catch(error){failed.push(file.name+'：'+error.message);}
      }
      if(failed.length)throw new Error(failed.join(' / '));
    });
  }
  const fileInput=$('uploadForm').elements.file;
  fileInput.onchange=async()=>{
    await uploadMany([...fileInput.files]);
    fileInput.value='';
  };
  $('uploadForm').onsubmit=event=>event.preventDefault();
  const drop=$('dropArea');
  drop.ondragover=event=>{event.preventDefault();drop.dataset.active='';};
  drop.ondragleave=()=>delete drop.dataset.active;
  drop.ondrop=event=>{event.preventDefault();delete drop.dataset.active;uploadMany([...event.dataTransfer.files]);};
  $('addText').onclick=()=>{
    const title=$('textTitle').value.trim(),text=$('textBody').value.trim();
    if(!title||!text){status('資料名と本文を入力してください');return;}
    run(()=>upload(new File([text],title+'.txt',{type:'text/plain'}),title));
  };
  $('queryForm').onsubmit=async event=>{
    event.preventDefault();
    const value=$('query').value.trim();
    if(!value)return;
    const root=$('memoryResults');
    root.textContent='検索中…';
    try{
      const {sources}=await api('search',{q:value});
      root.replaceChildren(...sources.map(source=>{
        const card=element('article');
        const id=new URL(source.link,location.href).searchParams.get('id');
        const label=source.title+' · '+source.page+'ページ';
        if(source.type==='memory')card.append(button(label,()=>showPage(id,source.page)));
        else {
          const link=element('a',label);
          link.href=new URL(source.link,location.href).href;
          card.append(link);
        }
        card.append(element('p',source.text));
        return card;
      }));
      if(!sources.length)root.textContent='見つかりませんでした';
    }catch(error){root.textContent=error.message;}
  };
  document.querySelectorAll('[data-close]').forEach(control=>control.onclick=()=>control.closest('dialog').close());
  const isOral=query.get('oral')==='1';
  const page=$(isOral?'oralPage':'memoryPage');
  page.hidden=false;
  if(isOral){
    document.title='OBIFRE | ORAL ASSIST';
    document.querySelector('.obifre-section').textContent='ORAL ASSIST';
  }
  const conversation=$('oralConversation');
  const field=$('oralMessage');
  const send=$('oralSend');
  const finish=$('oralFinish');
  let round=null, deferredFeedback=null, latestQuestion='', requestPending=false, accessRevision=0;
  function addMessage(speaker,text){
    const message=element('article');
    message.className=speaker==='あなた'?'oral-message oral-user':'oral-message';
    message.append(element('strong',speaker),element('p',text));
    conversation.append(message);
    conversation.scrollTop=conversation.scrollHeight;
    return message;
  }
  function showOralFeedback(result){
    const feedback=addMessage('詩織',result.feedback);
    if(result.source){
      const {id,page,title}=result.source;
      feedback.append(button(title+' · '+page+'ページ',()=>showPage(id,page)));
    }
  }
  finish.onclick=()=>{
    if(deferredFeedback)showOralFeedback(deferredFeedback);
    deferredFeedback=null;
    finish.hidden=true;
    send.disabled=false;
    field.focus();
  };
  $('oralComposer').onsubmit=async event=>{
    event.preventDefault();
    const message=field.value.trim();
    if(!message||requestPending||deferredFeedback)return;
    if(!round&&[...message].length>85){oralStatus('練習したい内容を85文字以内で入力してください。');return;}
    const requestRevision=accessRevision;
    const currentRound=round;
    requestPending=true;
    send.disabled=true;
    oralStatus(currentRound?'資料と照合中…':'詩織が出題を準備しています…');
    try{
      const result=await oral(currentRound?'answer':'start',currentRound
        ?{token:currentRound.token,answer:message}:{topic:message});
      if(requestRevision!==accessRevision)return;
      addMessage('あなた',message);
      field.value='';
      if(currentRound){
        round=null;
        if(currentRound.mode==='exam'){
          deferredFeedback=result;
          finish.hidden=false;
        }else showOralFeedback(result);
      }else{
        round=result;latestQuestion=result.question;
        addMessage('詩織',result.question+(result.hint?'\nヒント：'+result.hint:''));
      }
      $('oralRead').hidden=!latestQuestion;
      $('oralMic').hidden=!round;
      field.placeholder=round?'詩織に回答する':'次に練習したいことを入力';
      oralStatus('');
    }catch(error){
      if(requestRevision===accessRevision)oralStatus(error.message);
    }finally{
      if(requestRevision===accessRevision){requestPending=false;send.disabled=!!deferredFeedback;field.focus();}
    }
  };
  $('oralRead').onclick=()=>{
    const speech=window.speechSynthesis;
    const voice=speech?.getVoices().find(voice=>voice.localService&&voice.lang.startsWith('ja'));
    if(!voice||!latestQuestion){oralStatus('端末の日本語読み上げを利用できません');return;}
    speech.cancel();
    const message=new SpeechSynthesisUtterance(latestQuestion);
    message.voice=voice;message.lang='ja-JP';speech.speak(message);
  };
  $('oralMic').onclick=async()=>{
    const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!Recognition?.available){oralStatus('この端末では音声入力を利用できません。文字で回答できます。');return;}
    const revision=accessRevision;
    try{
      const available=await Recognition.available({langs:['ja-JP'],processLocally:true});
      if(revision!==accessRevision)return;
      if(available!=='available'){oralStatus('この端末では日本語の音声入力を利用できません。');return;}
      const recognition=new Recognition();
      recognition.lang='ja-JP';
      recognition.processLocally=true;
      recognition.onresult=event=>{if(revision===accessRevision)field.value=event.results[0][0].transcript;};
      recognition.onerror=()=>{if(revision===accessRevision)oralStatus('音声を認識できませんでした');};
      recognition.start();
    }catch{if(revision===accessRevision)oralStatus('端末のマイクを利用できません');}
  };
  Obifre.boardGate(async()=>{
    if(isOral){
      page.inert=false;
      addMessage('詩織','今日は何を練習しようか？');
      return;
    }
    try{
      await refresh();
      if(query.has('id'))await showPage(query.get('id'),query.get('page')||1);
    }catch(error){status(error.message);}
  },()=>{
    $('documents').replaceChildren();$('memoryResults').replaceChildren();
    $('sourceDialog').close();
    if(isOral){
      accessRevision++;
      page.inert=true;
      conversation.replaceChildren();
      round=null;deferredFeedback=null;finish.hidden=true;latestQuestion='';requestPending=false;send.disabled=false;
      field.value='';$('oralRead').hidden=true;$('oralMic').hidden=true;
      window.speechSynthesis?.cancel();oralStatus('');
    }
  });
})();
