(() => {
  'use strict';

  // Render Japanese with the device's fonts, then embed each page as a JPEG in an A4 PDF.
  function packPDF(pages,width,height) {
    const encoder=new TextEncoder();
    const parts=[];
    const offsets=[0];
    let length=0;
    function append(value) {
      const bytes=typeof value==='string'?encoder.encode(value):value;
      parts.push(bytes);
      length+=bytes.byteLength;
    }
    function object(id,write) {
      offsets[id]=length;
      append(id+' 0 obj\n');
      write();
      append('\nendobj\n');
    }
    append('%PDF-1.4\n');
    object(1,()=>append('<< /Type /Catalog /Pages 2 0 R >>'));
    object(2,()=>append('<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,index)=>(3+index*3)+' 0 R').join(' ')+'] >>'));
    for(const [index,jpeg] of pages.entries()){
      const page=3+index*3;
      object(page,()=>append('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Sheet '+(page+1)+' 0 R >> >> /Contents '+(page+2)+' 0 R >>'));
      object(page+1,()=>{
        append('<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+
          ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.byteLength+' >>\nstream\n');
        append(jpeg);
        append('\nendstream');
      });
      const operations='q\n595.28 0 0 841.89 0 0 cm\n/Sheet Do\nQ\n';
      object(page+2,()=>append('<< /Length '+operations.length+' >>\nstream\n'+operations+'endstream'));
    }
    const xref=length;
    append('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
    offsets.slice(1).forEach(offset=>append(String(offset).padStart(10,'0')+' 00000 n \n'));
    append('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }

  async function createPDF({subtitle,items}) {
    if(document.fonts?.ready)await document.fonts.ready;
    const canvas=document.createElement('canvas');
    canvas.width=1191;
    canvas.height=1684;
    const context=canvas.getContext('2d');
    if(!context)throw new Error('このブラウザではPDFを作成できません');
    const width=canvas.width,height=canvas.height,margin=72,lineHeight=36;
    const pages=[];
    let y;
    const font=' system-ui, "Hiragino Sans", "Yu Gothic", sans-serif';
    function startPage() {
      context.fillStyle='#fff';
      context.fillRect(0,0,width,height);
      context.fillStyle='#17395c';
      context.fillRect(0,0,width,18);
      y=95;
    }
    async function finishPage() {
      context.fillStyle='#385473';
      context.font='22px'+font;
      context.fillText('OBIFRE  /  '+(pages.length+1),margin,height-45);
      const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.94));
      if(!jpeg)throw new Error('ページ画像を作成できません');
      pages.push(new Uint8Array(await jpeg.arrayBuffer()));
    }
    async function write(text,{size=27,bold=false,color='#152e49'}={}) {
      context.font=(bold?'bold ':'')+size+'px'+font;
      const rows=[];
      for(const paragraph of String(text??'').replace(/\r/g,'').split('\n')){
        let line='';
        for(const character of paragraph){
          if(line && context.measureText(line+character).width>width-margin*2){
            rows.push(line);
            line='';
          }
          line+=character;
        }
        rows.push(line);
      }
      for(const line of rows){
        if(y>height-95){
          await finishPage();
          startPage();
        }
        context.font=(bold?'bold ':'')+size+'px'+font;
        context.fillStyle=color;
        context.fillText(line,margin,y);
        y+=lineHeight;
      }
    }
    startPage();
    await write('OBIFRE / BRIEFING SCRIPT',{size:41,bold:true});
    y+=18;
    await write(subtitle,{size:24});
    for(const [index,item] of items.entries()){
      if(y+lineHeight*3>height-95){
        await finishPage();
        startPage();
      }
      y+=19;
      await write((index+1)+'. '+item.title,{size:31,bold:true});
      await write(item.text);
      if(item.evidence)await write('根拠：'+item.evidence,{size:22,color:'#385473'});
    }
    await finishPage();
    return packPDF(pages,width,height);
  }

  async function download(options){
    const pdf=await createPDF(options);
    const url=URL.createObjectURL(pdf);
    const link=document.createElement('a');
    link.href=url;
    link.download=options.filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }

  window.ObifreBriefingPDF={download};
})();
