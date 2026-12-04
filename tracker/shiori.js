(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const el = (tag,text) => Object.assign(document.createElement(tag),{textContent:text??''});
  const api = (action,body) => Obifre.request('shiori.php?action='+action,'POST',body);
  const dialog = $('shioriChat'), form = $('shioriAsk'), field = $('shioriQuestion');
  // Keep private results in the current page's memory. Do not persist them in shared device storage.
  const history=[];
  let revision=0, busy=false;
  const status = text => {$('shioriChatStatus').textContent=text;};
  function render() {
    $('shioriMessages').replaceChildren(...history.map(entry=>{
      const card=el('article');card.className='brief-card';
      card.append(el('h3',entry.question),el('p',entry.text));
      for(const source of entry.sources){
        const group=el('div');
        const url=new URL(source.link,location.href);
        if(url.origin===location.origin||url.protocol==='https:'){
          const link=el('a',source.title);link.href=url.href;
          group.append(link);
        }else group.append(el('strong',source.title));
        if(source.date||source.page)group.append(el('p',[source.date,source.page?'PDF p.'+source.page:''].filter(Boolean).join(' · ')));
        if(source.text)group.append(el('p',source.text));
        card.append(group);
      }
      const controls=el('div');controls.className='brief-actions';
      const copy=el('button','コピー');
      copy.onclick=async()=>{
        try{await navigator.clipboard.writeText(entry.text+'\n'+entry.sources.map(s=>s.title+' '+(s.text||'')).join('\n'));status('コピーしました');}
        catch{status('端末のコピー機能を使ってください');}
      };
      const retry=el('button','もう一度');retry.onclick=()=>run(entry.question,entry.action);
      controls.append(copy,retry);
      if(entry.sources.length){
        const draft=el('button','台本に追記');
        draft.onclick=()=>{dialog.close();document.dispatchEvent(new CustomEvent('shiori-draft',{detail:entry}));};
        controls.append(draft);
      }
      card.append(controls);
      return card;
    }));
  }
  async function run(question,action) {
    if(busy||!question)return;
    const current=revision;
    busy=true;
    form.querySelectorAll('button').forEach(button=>button.disabled=true);
    status(action==='answer'?'承認済みの公開資料を整理しています…':'OBIFRE内の資料を検索しています…');
    try{
      const result=await api(action,{question});
      if(current!==revision)return;
      const sources=result.sources||[];
      history.unshift({question,action,sources,text:result.text||(sources.length?'関連する資料が見つかりました。':'一致する資料がありません。空港名・課目・日付などで検索してください。')});
      history.splice(12);
      render();status('');
    }catch(error){if(current===revision)status(error.message);}
    finally{busy=false;form.querySelectorAll('button').forEach(button=>button.disabled=false);}
  }
  $('shioriOpen').onclick=()=>dialog.showModal();
  $('shioriClose').onclick=()=>dialog.close();
  $('shioriClear').onclick=()=>{revision++;history.length=0;field.value='';render();status('履歴を消去しました');};
  $('shioriBoard').onsubmit=async event=>{
    event.preventDefault();
    const code=$('shioriBoardCode');
    try{await Obifre.login('board',code.value);status('チームアクセスを確認しました');}
    catch(error){status(error.message);}
    finally{code.value='';}
  };
  form.onsubmit=event=>{event.preventDefault();run(field.value.trim(),event.submitter?.value||'search');};
  for(const button of dialog.querySelectorAll('[data-question]')) button.onclick=()=>{field.value=button.dataset.question;field.focus();};
  $('shioriAdminStatus').onclick=async()=>{
    try{
      const data=await api('admin',{});
      status('AI '+(data.enabled?'有効':'無効')+' · '+data.model+' · 今日の回数 '+data.requests+' · 入力 '+data.input+' / 出力 '+data.output+' トークン · PDF '+data.pages+'ページ');
    }catch(error){status(error.message);}
  };
  $('shioriIndex').onsubmit=async event=>{
    event.preventDefault();
    try{
      await api('index',{id:$('shioriDocId').value.trim(),page:Number($('shioriDocPage').value),text:$('shioriDocText').value});
      status('PDF検索テキストを更新しました');
    }catch(error){status(error.message);}
  };
  $('shioriOpen').addEventListener('click',async()=>{
    try{$('shioriAdmin').hidden=!(await Obifre.getSession()).roles?.admin;}
    catch{$('shioriAdmin').hidden=true;}
  });
})();
