(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const el = (tag,text) => Object.assign(document.createElement(tag),{textContent:text??''});
  const api = (action,body) => Obifre.request('shiori.php?action='+action,'POST',body);
  const dialog = $('shioriChat'), form = $('shioriAsk'), field = $('shioriQuestion');
  // Keep private results in the current page's memory. Do not persist them in shared device storage.
  const history=[];
  let revision=0, busy=false, previousQuestion="";
  const status = text => {$('shioriChatStatus').textContent=text;};
  function render() {
    $('shioriMessages').replaceChildren(...history.map(entry=>{
      const card=el('article');card.className='brief-card';
      const question=el('p',entry.question);question.className='shiori-user';
      card.append(question,el('p',entry.text));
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
      return card;
    }));
    $('shioriConversation').scrollTop=$('shioriConversation').scrollHeight;
  }
  async function run(question) {
    if(busy||!question)return;
    const current=revision;
    busy=true;
    form.querySelectorAll('button').forEach(button=>button.disabled=true);
    status('SHIORIが資料を確認しています…');
    try{
      let result;
      if(question==='自分の記憶を確認'){
        const {items}=await api('memory-list',{});
        result={text:items.length?items.map(item=>item.created_at.slice(0,10)+' '+item.question).join('\n'):'保存されている個人記憶はありません。'};
      }else if(question==='自分の記憶を削除'){
        if(!confirm('MySQLに保存した自分の学習記憶をすべて削除しますか？')){status('');return;}
        await api('memory-clear',{});
        history.length=0;
        previousQuestion='';
        result={text:'自分の学習記憶を削除しました。'};
      }else{
        result=await api('chat',{question,previousQuestion});
        if(current===revision)previousQuestion=question;
      }
      if(current!==revision)return;
      const sources=result.sources||[];
      history.push({question,action:'chat',sources,text:result.text||(sources.length?'関連する資料が見つかりました。':'一致する資料がありません。空港名・課目・日付などで検索してください。')});
      if(history.length>12)history.shift();
      if(field.value.trim()===question)field.value='';
      render();status('');
    }catch(error){if(current===revision)status(error.message);}
    finally{busy=false;form.querySelectorAll('button').forEach(button=>button.disabled=false);}
  }
  $('shioriOpen').onclick=()=>dialog.showModal();
  $('shioriClose').onclick=()=>dialog.close();
  $('shioriClear').onclick=()=>{revision++;history.length=0;previousQuestion='';field.value='';render();status('履歴を消去しました');};

  form.onsubmit=event=>{event.preventDefault();run(field.value.trim());};
  for(const button of dialog.querySelectorAll('[data-question]')) button.onclick=()=>{field.value=button.dataset.question;field.focus();};
})();
