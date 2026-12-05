(() => {
  'use strict';

  const library = new URL('../library/api.php', document.currentScript.src);
  let indexed;
  async function indexManual() {
    const catalog=await fetch(library,{credentials:'same-origin'});
    if(!catalog.ok)throw new Error('教材一覧を取得できません');
    const {books}=await catalog.json();
    const manual=books?.find(book=>/帯フレ\s*[\[［]X[\]］]/iu.test(book.name));
    if(!manual || !/^[a-f0-9]{32}$/i.test(manual.id))throw new Error('帯フレ[X]が見つかりません');
    const base='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
    const pdfjs=await import(base+'pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs';
    const url=new URL(library);
    url.search=new URLSearchParams({action:'pdf',id:manual.id});
    const task=pdfjs.getDocument({url:url.href,isEvalSupported:false});
    try {
      const pdf=await task.promise;
      const pages=[];
      for(let index=1;index<=Math.min(pdf.numPages,100);index++){
        const page=await pdf.getPage(index);
        const {items}=await page.getTextContent();
        const raw=items.map(item=>(item.str??'')+(item.hasEOL?'\n':'')).join('');
        const passages=raw.split(/(?<=。)|\n+/u).map(text=>text.trim()).filter(text=>text.length>=18);
        pages.push({index,passages});
        page.cleanup();
      }
      return {title:manual.name,url:url.href,pages};
    } finally {
      await task.destroy();
    }
  }

  async function load(points) {
    indexed ??= indexManual().catch(error=>{indexed=undefined;throw error;});
    const manual=await indexed;
    const relevant=[...new Set(points.filter(point=>point.length>1).map(point=>point.toUpperCase()))];
    const keywords=['航法','航路','ブリーフィング','飛行計画','NAVIGATION'];
    const hits=[];
    for(const page of manual.pages){
      for(const text of page.passages){
        const value=text.toUpperCase();
        const score=relevant.filter(term=>value.includes(term)).length*10+keywords.filter(term=>value.includes(term)).length;
        if(score>0)hits.push({page:page.index,text:[...text].slice(0,190).join(''),score});
      }
    }
    return {title:manual.title,url:manual.url,hits:hits.sort((a,b)=>b.score-a.score).slice(0,2)};
  }

  window.ObifreBriefingMaterials={load};
})();
