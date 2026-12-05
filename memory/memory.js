(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const element=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text??''});
  const api=(action,query={},body,binary=false)=>Obifre.request('memory.php?'+new URLSearchParams({action,...query}),body?'POST':'GET',body,binary);
  const oral=(action,body)=>Obifre.request('memory-oral.php?'+new URLSearchParams({action}),'POST',body);
  const status=text=>{$('memoryProgress').textContent=text;};
  const oralStatus=text=>{$('oralStatus').textContent=text;};
  let busy=false,round=null,transcript=null;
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
  const study=$('oralDialog');
  $('openOral').onclick=()=>study.showModal();

  $('oralStart').onsubmit=async event=>{
    event.preventDefault();
    const submit=event.submitter;
    submit.disabled=true;
    oralStatus('出題を準備中…');
    try{
      round=await oral('start',{mode:$('oralMode').value,topic:$('oralTopic').value});
      transcript=null;
      $('oralQuestion').textContent=round.question;
      $('oralFeedback').textContent=round.hint?'ヒント：'+round.hint:'';
      $('oralAnswer').value='';
      $('oralRound').hidden=false;
      $('oralSubmit').disabled=false;
      $('oralFinish').hidden=true;
      oralStatus('');
    }catch(error){oralStatus(error.message);}
    finally{submit.disabled=false;}
  };
  $('oralRead').onclick=()=>{
    const speech=window.speechSynthesis;
    const voice=speech?.getVoices().find(voice=>voice.localService&&voice.lang.startsWith('ja'));
    if(!voice||!round){oralStatus('端末の日本語読み上げを利用できません');return;}
    speech.cancel();
    const message=new SpeechSynthesisUtterance(round.question);
    message.voice=voice;message.lang='ja-JP';speech.speak(message);
  };
  $('oralMic').onclick=async()=>{
    const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!Recognition?.available){oralStatus('この端末ではオフライン音声入力を利用できません。文字で回答できます。');return;}
    try{
      if(await Recognition.available({langs:['ja-JP'],processLocally:true})!=='available'){
        oralStatus('端末の日本語音声入力が利用できません。文字で回答できます。');return;
      }
      const recognition=new Recognition();
      recognition.lang='ja-JP';
      recognition.processLocally=true;
      recognition.onresult=event=>{$('oralAnswer').value=event.results[0][0].transcript;};
      recognition.onerror=()=>oralStatus('音声を認識できませんでした');
      recognition.start();
    }catch{oralStatus('端末のマイクを利用できません');}
  };
  function showFeedback(result){
    const source=result.source;
    $('oralFeedback').replaceChildren(element('p',result.feedback),element('p',source.title+' · '+source.page+'ページ'),
      element('pre',source.text),button('根拠を開く',async()=>{study.close();await showPage(source.id,source.page);}));
  }
  $('oralFinish').onclick=()=>{
    if(transcript)showFeedback(transcript);
    $('oralFinish').hidden=true;
  };
  $('oralAnswerForm').onsubmit=async event=>{
    event.preventDefault();
    if(!round)return;
    $('oralSubmit').disabled=true;
    oralStatus('資料と照合中…');
    try{
      const result=await oral('answer',{token:round.token,answer:$('oralAnswer').value});
      if(round.mode==='exam'){transcript=result;$('oralFinish').hidden=false;}
      else showFeedback(result);
      oralStatus('');
      round=null;
    }catch(error){oralStatus(error.message);$('oralSubmit').disabled=false;}
  };
  study.addEventListener('close',()=>window.speechSynthesis?.cancel());

  Obifre.boardGate(async()=>{
    try{
      await refresh();
      if(query.has('id'))await showPage(query.get('id'),query.get('page')||1);
      else if(query.get('oral')==='1'&&!study.open)study.showModal();
    }catch(error){status(error.message);}
  },()=>{
    $('documents').replaceChildren();$('memoryResults').replaceChildren();round=null;transcript=null;
    $('sourceDialog').close();study.close();
  });
})();
