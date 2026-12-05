(() => {
  'use strict';
  const pdfURL='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
  const libraries=new Map();
  function loadScript(url,name) {
    if(!libraries.has(url))libraries.set(url,new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=url;
      script.onload=()=>window[name]?resolve(window[name]):reject(new Error('解析ライブラリを初期化できません'));
      script.onerror=()=>reject(new Error('解析ライブラリを取得できません'));
      document.head.append(script);
    }).catch(error=>{libraries.delete(url);throw error;}));
    return libraries.get(url);
  }

  async function extract(file,emit) {
    const kind=file.name.split('.').at(-1).toLowerCase();
    let ocrWorker;
    async function ocr(image){
      if(!ocrWorker){
        const library=await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js','Tesseract');
        ocrWorker=await library.createWorker('jpn+eng',1,{workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js'});
      }
      return (await ocrWorker.recognize(image)).data.text.trim();
    }
    try {
      if(kind==='pdf'){
        const lib=await import(pdfURL+'pdf.min.mjs');
        lib.GlobalWorkerOptions.workerSrc=pdfURL+'pdf.worker.min.mjs';
        const task=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false});
        try{
          const pdf=await task.promise;
          for(let number=1;number<=pdf.numPages;number++){
            let text='';
            try {
              const page=await pdf.getPage(number);
              try{
                const {items}=await page.getTextContent();
                text=items.map(item=>(item.str??'')+(item.hasEOL?'\n':' ')).join('').trim();
                if(text.length<12){
                  const viewport=page.getViewport({scale:1.7});
                  const canvas=document.createElement('canvas');
                  canvas.width=Math.ceil(viewport.width);
                  canvas.height=Math.ceil(viewport.height);
                  if(canvas.width*canvas.height>12000000)throw new Error('ページ画像が大きすぎます');
                  await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
                  text=(await ocr(canvas))||text;
                }
              }finally{page.cleanup();}
            } catch { /* Empty index entries are shown as unparsed and can be retried. */ }
            await emit(number,pdf.numPages,text);
          }
        }finally{await task.destroy();}
      }else if(kind==='docx'||kind==='pptx'){
        const jszip=await loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js','JSZip');
        const zipped=await jszip.loadAsync(await file.arrayBuffer());
        const paths=kind==='docx'?['word/document.xml']:Object.keys(zipped.files)
          .filter(path=>/^ppt\/slides\/slide\d+\.xml$/.test(path)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
        if(!paths.length)throw new Error('文章またはスライドが見つかりません');
        for(const [index,path] of paths.entries()){
          const entry=zipped.file(path);
          if(!entry||entry._data?.uncompressedSize>8*1024*1024)throw new Error('文書の展開サイズが上限を超えています');
          const dom=new DOMParser().parseFromString(await entry.async('text'),'application/xml');
          const paragraphs=[...dom.getElementsByTagNameNS('*','p')];
          const text=paragraphs.map(p=>[...p.getElementsByTagNameNS('*','t')].map(t=>t.textContent).join('')).join('\n');
          await emit(index+1,paths.length,text);
        }
      }else if(kind==='txt'){
        const text=await file.text();
        const paragraphs=Array.from(text.matchAll(/[\s\S]{1,9000}/gu),m=>m[0]);
        for(const [index,page] of paragraphs.entries())await emit(index+1,paragraphs.length,page);
      }else{
        await emit(1,1,await ocr(file));
      }
    }finally{await ocrWorker?.terminate();}
  }
  window.ObifreMemoryExtract={extract};
})();
