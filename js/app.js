// Carregado como ES module (index.html usa type="module"). A lógica pura vive em
// js/lib/** e é compartilhada com os testes unitários — sem código duplicado.
import { migrateData, migrateRec, parseChaveMes } from './lib/migracao.js';
import { escaparHtml } from './lib/html.js';

const MONTHS=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const now=new Date();let y=now.getFullYear(),m=now.getMonth(),editIdx=null,editRecId=null;

// ── storage helpers ───────────────────────────────────────────────────────────
const key     = ()=>`mb_${y}_${m}`;
const load    = ()=>{
  try{
    const raw=JSON.parse(localStorage.getItem(key())||'[]');
    const migrated=migrateData(raw);
    // persist migration silently if anything changed
    if(JSON.stringify(raw)!==JSON.stringify(migrated))lsSet(key(),JSON.stringify(migrated));
    return migrated;
  }catch(e){return[];}
};
const save    = d=>lsSet(key(),JSON.stringify(d));
const loadRec = ()=>{
  try{
    const raw=JSON.parse(localStorage.getItem('mb_recorrentes')||'[]');
    const migrated=migrateRec(raw);
    if(JSON.stringify(raw)!==JSON.stringify(migrated))lsSet('mb_recorrentes',JSON.stringify(migrated));
    return migrated;
  }catch(e){return[];}
};
const saveRec = d=>lsSet('mb_recorrentes',JSON.stringify(d));
const fmt     = n=>{ const num=parseFloat(n)||0; return 'R$ '+Math.abs(num).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}); };
const fmtNum  = n=>{ const num=parseFloat(n)||0; return Math.abs(num).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}); };
const uid     = ()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);

// ── inject recorrentes into month if not yet present ─────────────────────────
function loadRaw(){
  try{
    const raw=JSON.parse(localStorage.getItem(key())||'[]');
    const migrated=migrateData(raw);
    if(JSON.stringify(raw)!==JSON.stringify(migrated))lsSet(key(),JSON.stringify(migrated));
    return migrated;
  }catch(e){return[];}
}
function injectRecorrentes(){
  const recs=loadRec();
  if(!recs.length)return;
  const data=loadRaw();
  let changed=false;
  const recsToRemove=[];
  recs.forEach(r=>{
    const startY=r.inicio_ano||0,startM=r.inicio_mes!==undefined?r.inicio_mes:0;
    const afterStart=(y>startY)||(y===startY&&m>=startM);
    if(!afterStart)return;
    // check meses limit
    if(r.rec_tipo==='meses'){
      const startDate=new Date(startY,startM);
      const curDate=new Date(y,m);
      const monthsElapsed=((curDate.getFullYear()-startDate.getFullYear())*12)+(curDate.getMonth()-startDate.getMonth());
      if(monthsElapsed>=r.rec_meses){recsToRemove.push(r.id);return;} // expired
    }
    const alreadyIn=data.some(d=>d.recorrente_id===r.id);
    if(!alreadyIn){data.push({tipo:r.tipo,descricao:r.descricao,valor:r.valor,categoria:r.categoria,recorrente_id:r.id,...(r.rec_tipo?{rec_tipo:r.rec_tipo}:{}),...(r.rec_meses?{rec_meses:r.rec_meses}:{}),...(r.inicio_ano!=null?{inicio_ano:r.inicio_ano,inicio_mes:r.inicio_mes}:{})});changed=true;}
  });
  if(recsToRemove.length){
    saveRec(loadRec().filter(r=>!recsToRemove.includes(r.id)));
  }
  if(changed)save(data);
}

// ── varredura de meses ────────────────────────────────────────────────────────
// Percorre SÓ as chaves de mês (mb_YYYY_M). Antes isso era feito com
// k.split('_') + parseInt, que aceitava qualquer chave mb_* e reescrevia o valor
// como se fosse um array de lançamentos. parseChaveMes() devolve null para
// mb_recorrentes, mb_metodo, mb_cat_regras etc., então essas chaves ficam intactas.
function forEachMes(fn){
  Object.keys(localStorage).forEach(k=>{
    const mes=parseChaveMes(k);
    if(!mes)return;
    try{
      const arr=JSON.parse(localStorage.getItem(k)||'[]');
      if(!Array.isArray(arr))return;
      fn(k,arr,mes.ano,mes.mes);
    }catch(e){}
  });
}

// ── recorrente state ─────────────────────────────────────────────────────────
const recState={ent:{tipo:'fixa',meses:3},sai:{tipo:'fixa',meses:3}};

function toggleRec(which){
  const row=document.getElementById('rec-'+which);
  const tw=document.getElementById('tw-'+which);
  const isOn=tw.classList.contains('on');
  if(isOn){tw.classList.remove('on');row.classList.remove('active');updateRecSub(which);}
  else{tw.classList.add('on');row.classList.add('active');updateRecInfo(which);updateRecSub(which);}
}
function isRecOn(which){return document.getElementById('tw-'+which).classList.contains('on');}
function setRecUI(which,on,tipo,meses){
  const tw=document.getElementById('tw-'+which);
  const row=document.getElementById('rec-'+which);
  if(on){
    tw.classList.add('on');row.classList.add('active');
    if(tipo){recState[which].tipo=tipo;recState[which].meses=meses||3;}
    selectRecOpt({stopPropagation:()=>{}},which,recState[which].tipo);
    updateRecInfo(which);updateRecSub(which);
  } else {
    tw.classList.remove('on');row.classList.remove('active');
    // reset to defaults
    recState[which]={tipo:'fixa',meses:3};
    selectRecOpt({stopPropagation:()=>{}},which,'fixa');
    updateRecSub(which);
  }
}
function selectRecOpt(e,which,tipo){
  e.stopPropagation();
  recState[which].tipo=tipo;
  document.getElementById('rec-opt-fixa-'+which).classList.toggle('active',tipo==='fixa');
  document.getElementById('rec-opt-meses-'+which).classList.toggle('active',tipo==='meses');
  document.getElementById('meses-wrap-'+which).classList.toggle('show',tipo==='meses');
  updateRecInfo(which);updateRecSub(which);
}
function stepMeses(e,which,delta){
  e.stopPropagation();
  recState[which].meses=Math.max(1,Math.min(24,recState[which].meses+delta));
  document.getElementById('meses-val-'+which).textContent=recState[which].meses;
  updateRecInfo(which);updateRecSub(which);
}
function updateRecInfo(which){
  const {tipo,meses}=recState[which];
  const infoEl=document.getElementById('rec-info-'+which);
  const hintEl=document.getElementById('meses-hint-'+which);
  if(tipo==='fixa'){
    infoEl.textContent='Este valor será adicionado automaticamente todo mês. Para cancelar, apague o lançamento.';
    hintEl.textContent='';
  } else {
    const end=new Date(y,m+meses-1);
    const endLabel=MONTHS[end.getMonth()]+' '+end.getFullYear();
    hintEl.textContent='Aparece até '+endLabel;
    infoEl.textContent='Este valor será adicionado nos próximos '+meses+(meses===1?' mês':' meses')+' e para automaticamente.';
  }
}
function updateRecSub(which){
  const subEl=document.getElementById('rec-sub-'+which);
  const isOn=isRecOn(which);
  if(!isOn){subEl.textContent='Repetir automaticamente todo mês';return;}
  const {tipo,meses}=recState[which];
  if(tipo==='fixa') subEl.textContent='Recorrência fixa — repete todo mês';
  else {
    const end=new Date(y,m+meses-1);
    subEl.textContent='Por '+meses+(meses===1?' mês':' meses')+' — até '+MONTHS[end.getMonth()]+' '+end.getFullYear();
  }
}

// ── render ────────────────────────────────────────────────────────────────────
// ATENÇÃO: descrição e categoria passam por escaparHtml() antes de entrar no
// innerHTML. Desde a importação de extrato, esse texto pode vir de um arquivo
// CSV/OFX — conteúdo não confiável. Uma fatura forjada com
// `<img src=x onerror=...>` na descrição executaria script na origem do app,
// com acesso ao Firestore da vítima, e voltaria a executar em todo aparelho
// dela porque o lançamento fica gravado. Não remova o escape.
function render(){
  injectRecorrentes();
  document.getElementById('period-label').textContent=MONTHS[m]+' '+y;
  const data=load();
  const ents=data.filter(d=>d.tipo==='e'),sais=data.filter(d=>d.tipo==='s');
  const totE=ents.reduce((s,d)=>s+d.valor,0),totS=sais.reduce((s,d)=>s+d.valor,0),saldo=totE-totS;
  document.getElementById('tot-ent').textContent=fmt(totE);
  document.getElementById('tot-sai').textContent=fmt(totS);

  const bw=document.getElementById('bar-wrap');
  if(totE>0||totS>0){
    bw.style.display='block';
    // saldo
    const sel=document.getElementById('saldo');
    sel.textContent=(saldo<0?'- ':'')+fmt(saldo);
    sel.style.color=saldo>0?'var(--green)':saldo<0?'var(--red)':'var(--text)';
    // bar
    const pct=totE>0?Math.min(100,Math.round(totS/totE*100)):100;
    const f=document.getElementById('bar-fill');
    f.style.width=pct+'%';
    f.style.background=pct>80?'#D85A30':pct>60?'#F4A261':'#1D9E75';
    const bp=document.getElementById('bar-pct');
    bp.textContent=pct+'%';
    bp.style.color=pct>80?'#D85A30':pct>60?'#F4A261':'#1D9E75';
  } else bw.style.display='none';

  const ll=document.getElementById('lanc-list');
  if(!data.length){
    ll.innerHTML=`<div class="empty"><i class="ti ti-pig-money"></i>Nenhum lançamento ainda<span>Adicione uma entrada ou saída para começar</span></div>`;
    return;
  }
  ll.innerHTML=[...data].reverse().map((d,ri)=>{
    const i=data.length-1-ri,isE=d.tipo==='e',desc=d.descricao||d.categoria;
    let recBadge='';
    if(d.recorrente_id){
      // all data lives on the item itself — no template lookup needed
      let recTipo=d.rec_tipo, recMeses=d.rec_meses;
      let inicioAno=d.inicio_ano, inicioMes=d.inicio_mes;
      // fallback to template only for old items that predate this fix
      if(!recTipo||inicioAno==null){
        const tpl=loadRec().find(r=>r.id===d.recorrente_id);
        if(tpl){
          if(!recTipo){recTipo=tpl.rec_tipo;recMeses=tpl.rec_meses;}
          if(inicioAno==null){inicioAno=tpl.inicio_ano;inicioMes=tpl.inicio_mes;}
        }
      }
      let label='mensal';
      if(recTipo==='meses'&&recMeses&&inicioAno!=null){
        const elapsed=((y-inicioAno)*12+(m-inicioMes));
        const restantes=Math.max(1, recMeses-elapsed);
        label=restantes+'m';
      }
      recBadge=`<span class="${isE?'badge-rec':'badge-rec-red'}"><i class="ti ti-repeat" style="font-size:9px;" aria-hidden="true"></i> ${label}</span>`;
    }
    return `<div class="lanc-item">
      <div class="lanc-dot ${isE?'dot-entrada':'dot-saida'}"><i class="ti ti-${isE?'arrow-down':'arrow-up'}" aria-hidden="true"></i></div>
      <div class="lanc-info">
        <div class="lanc-desc">${escaparHtml(desc)}</div>
        <div class="lanc-cat" style="display:flex;align-items:center;gap:5px;">${escaparHtml(d.categoria)} ${recBadge}</div>
      </div>
      <div class="lanc-valor ${isE?'v-entrada':'v-saida'}">${isE?'+':'-'} ${fmt(d.valor)}</div>
      <div class="item-actions">
        <button class="btn-icon btn-edit" onclick="openEdit(${i})" aria-label="Editar"><i class="ti ti-pencil" aria-hidden="true"></i></button>
        <button class="btn-icon btn-del"  onclick="del(${i})"      aria-label="Remover"><i class="ti ti-trash"  aria-hidden="true"></i></button>
      </div>
    </div>`;
  }).join('');
}

// ── delete ────────────────────────────────────────────────────────────────────
function del(i){
  const data=load();
  const item=data[i];
  if(item.recorrente_id){
    const rid=item.recorrente_id;
    // 1. remove template so it stops injecting
    saveRec(loadRec().filter(r=>r.id!==rid));
    // 2. remove from current month and future months only
    forEachMes((k,arr,ky,km)=>{
      const isFutureOrNow=(ky>y)||(ky===y&&km>=m);
      if(!isFutureOrNow)return; // keep past months intact
      const filtered=arr.filter(d=>d.recorrente_id!==rid);
      if(filtered.length!==arr.length)lsSet(k,JSON.stringify(filtered));
    });
    // 3. detach recorrente_id from past months (keep item, remove badge)
    forEachMes((k,arr,ky,km)=>{
      const isPast=(ky<y)||(ky===y&&km<m);
      if(!isPast)return;
      const updated=arr.map(d=>d.recorrente_id===rid?{tipo:d.tipo,descricao:d.descricao,valor:d.valor,categoria:d.categoria}:d);
      if(JSON.stringify(arr)!==JSON.stringify(updated))lsSet(k,JSON.stringify(updated));
    });
  } else {
    data.splice(i,1);
    save(data);
  }
  render();
}

// ── edit ──────────────────────────────────────────────────────────────────────
function openEdit(i){
  const data=load(),item=data[i];
  editIdx=i;
  editRecId=item.recorrente_id||null;
  if(item.tipo==='e'){
    document.getElementById('ent-title').innerHTML='<i class="ti ti-pencil"></i> Editar entrada';
    const edesc=item.descricao||item.categoria||'';
    document.getElementById('ent-desc').value=edesc;
    if(edesc) { document.getElementById('ent-desc').classList.add('filled'); onTypeChip('ent',edesc); }
    document.getElementById('ent-val').value=item.valor;
    if(item.recorrente_id){const tpl=loadRec().find(r=>r.id===item.recorrente_id);setRecUI('ent',true,tpl?.rec_tipo||'fixa',tpl?.rec_meses||3);}else{setRecUI('ent',false);}
    document.getElementById('save-ent').textContent='Salvar alterações';
    document.getElementById('save-ent').disabled=false;
    openOv('ov-ent');
  } else {
    document.getElementById('sai-title').innerHTML='<i class="ti ti-pencil"></i> Editar saída';
    const sdesc=item.descricao||item.categoria||'';
    document.getElementById('sai-desc').value=sdesc;
    if(sdesc) { document.getElementById('sai-desc').classList.add('filled'); onTypeChip('sai',sdesc); }
    document.getElementById('sai-val').value=item.valor;
    if(item.recorrente_id){const tpl=loadRec().find(r=>r.id===item.recorrente_id);setRecUI('sai',true,tpl?.rec_tipo||'fixa',tpl?.rec_meses||3);}else{setRecUI('sai',false);}
    document.getElementById('save-sai').textContent='Salvar alterações';
    document.getElementById('save-sai').disabled=false;
    openOv('ov-sai');
  }
}

function setSel(id,val){const s=document.getElementById(id);for(let i=0;i<s.options.length;i++)if(s.options[i].value===val){s.selectedIndex=i;return;}}
function resetEnt(){editIdx=null;editRecId=null;document.getElementById('ent-title').innerHTML='<i class="ti ti-arrow-down-circle"></i> Nova entrada';document.getElementById('ent-desc').value='';document.getElementById('ent-desc').classList.remove('filled');document.getElementById('ent-val').value='';document.getElementById('chips-ent').querySelectorAll('.chip').forEach(c=>c.classList.remove('active','active-red'));document.getElementById('save-ent').textContent='Adicionar entrada';document.getElementById('save-ent').disabled=true;recState.ent={tipo:'fixa',meses:3};document.getElementById('meses-val-ent').textContent=3;setRecUI('ent',false);}
function resetSai(){editIdx=null;editRecId=null;document.getElementById('sai-title').innerHTML='<i class="ti ti-arrow-up-circle"></i> Nova saída';document.getElementById('sai-desc').value='';document.getElementById('sai-desc').classList.remove('filled');document.getElementById('sai-val').value='';document.getElementById('chips-sai').querySelectorAll('.chip').forEach(c=>c.classList.remove('active','active-red'));document.getElementById('save-sai').textContent='Adicionar saída';document.getElementById('save-sai').disabled=true;recState.sai={tipo:'fixa',meses:3};document.getElementById('meses-val-sai').textContent=3;setRecUI('sai',false);}

// ── save entrada ──────────────────────────────────────────────────────────────
document.getElementById('save-ent').onclick=()=>{
  const desc=document.getElementById('ent-desc').value.trim();
  const val=parseFloat(document.getElementById('ent-val').value);
  const cat=desc; // categoria = descrição (campo unificado)
  if(!val||val<=0||!desc)return;
  const recOn=isRecOn('ent');

  if(editIdx!==null){
    // editing existing
    const data=load();
    const oldItem=data[editIdx];
    const rid=editRecId||(recOn?uid():null);
    const item={tipo:'e',descricao:desc,valor:val,categoria:cat,...(rid?{recorrente_id:rid}:{})};
    data[editIdx]=item;
    save(data);
    if(rid){
      // update or create recorrente template — preserve original inicio
      const recs=loadRec();
      const ri=recs.findIndex(r=>r.id===rid);
      const {tipo:rTipo,meses:rMeses}=recState['ent'];
      const prev=ri>=0?recs[ri]:null;
      const inicioA=prev&&prev.inicio_ano!=null?prev.inicio_ano:(oldItem.inicio_ano!=null?oldItem.inicio_ano:y);
      const inicioM=prev&&prev.inicio_mes!=null?prev.inicio_mes:(oldItem.inicio_mes!=null?oldItem.inicio_mes:m);
      const template={id:rid,tipo:'e',descricao:desc,valor:val,categoria:cat,inicio_ano:inicioA,inicio_mes:inicioM,rec_tipo:rTipo,...(rTipo==='meses'?{rec_meses:rMeses}:{})};
      if(ri>=0)recs[ri]=template;else recs.push(template);
      saveRec(recs);
      // propagate value + rec config to all months holding this rid
      forEachMes((k,arr)=>{
        const updated=arr.map(d=>{
          if(d.recorrente_id!==rid)return d;
          const nd={...d,descricao:desc,valor:val,categoria:cat,rec_tipo:rTipo,inicio_ano:inicioA,inicio_mes:inicioM};
          if(rTipo==='meses')nd.rec_meses=rMeses;else delete nd.rec_meses;
          return nd;
        });
        if(JSON.stringify(arr)!==JSON.stringify(updated))lsSet(k,JSON.stringify(updated));
      });
    }
  } else {
    // new item
    const data=load();
    if(recOn){
      const rid=uid();
      const {tipo:rTipo,meses:rMeses}=recState['ent'];
      const template={id:rid,tipo:'e',descricao:desc,valor:val,categoria:cat,inicio_ano:y,inicio_mes:m,rec_tipo:rTipo,...(rTipo==='meses'?{rec_meses:rMeses}:{})};
      const recs=loadRec();recs.push(template);saveRec(recs);
      data.push({tipo:'e',descricao:desc,valor:val,categoria:cat,recorrente_id:rid,rec_tipo:rTipo,...(rTipo==='meses'?{rec_meses:rMeses}:{}),inicio_ano:y,inicio_mes:m});
    } else {
      data.push({tipo:'e',descricao:desc,valor:val,categoria:cat});
    }
    save(data);
  }
  closeOv('ov-ent');resetEnt();render();
};

// ── save saida ────────────────────────────────────────────────────────────────
document.getElementById('save-sai').onclick=()=>{
  const desc=document.getElementById('sai-desc').value.trim();
  const val=parseFloat(document.getElementById('sai-val').value);
  const cat=desc; // categoria = descrição (campo unificado)
  if(!val||val<=0||!desc)return;
  const recOn=isRecOn('sai');

  if(editIdx!==null){
    const data=load();
    const oldItem=data[editIdx];
    const rid=editRecId||(recOn?uid():null);
    const item={tipo:'s',descricao:desc,valor:val,categoria:cat,...(rid?{recorrente_id:rid}:{})};
    data[editIdx]=item;
    save(data);
    if(rid){
      const recs=loadRec();
      const ri=recs.findIndex(r=>r.id===rid);
      const {tipo:rTipo,meses:rMeses}=recState['sai'];
      const prev=ri>=0?recs[ri]:null;
      const inicioA=prev&&prev.inicio_ano!=null?prev.inicio_ano:(oldItem.inicio_ano!=null?oldItem.inicio_ano:y);
      const inicioM=prev&&prev.inicio_mes!=null?prev.inicio_mes:(oldItem.inicio_mes!=null?oldItem.inicio_mes:m);
      const template={id:rid,tipo:'s',descricao:desc,valor:val,categoria:cat,inicio_ano:inicioA,inicio_mes:inicioM,rec_tipo:rTipo,...(rTipo==='meses'?{rec_meses:rMeses}:{})};
      if(ri>=0)recs[ri]=template;else recs.push(template);
      saveRec(recs);
      forEachMes((k,arr)=>{
        const updated=arr.map(d=>{
          if(d.recorrente_id!==rid)return d;
          const nd={...d,descricao:desc,valor:val,categoria:cat,rec_tipo:rTipo,inicio_ano:inicioA,inicio_mes:inicioM};
          if(rTipo==='meses')nd.rec_meses=rMeses;else delete nd.rec_meses;
          return nd;
        });
        if(JSON.stringify(arr)!==JSON.stringify(updated))lsSet(k,JSON.stringify(updated));
      });
    }
  } else {
    const data=load();
    if(recOn){
      const rid=uid();
      const {tipo:rTipo,meses:rMeses}=recState['sai'];
      const template={id:rid,tipo:'s',descricao:desc,valor:val,categoria:cat,inicio_ano:y,inicio_mes:m,rec_tipo:rTipo,...(rTipo==='meses'?{rec_meses:rMeses}:{})};
      const recs=loadRec();recs.push(template);saveRec(recs);
      data.push({tipo:'s',descricao:desc,valor:val,categoria:cat,recorrente_id:rid,rec_tipo:rTipo,...(rTipo==='meses'?{rec_meses:rMeses}:{}),inicio_ano:y,inicio_mes:m});
    } else {
      data.push({tipo:'s',descricao:desc,valor:val,categoria:cat});
    }
    save(data);
  }
  closeOv('ov-sai');resetSai();render();
};

// ── chip helpers ─────────────────────────────────────────────────────────────
function selectChip(which, el) {
  const container = document.getElementById('chips-'+which);
  const input = document.getElementById(which==='ent'?'ent-desc':'sai-desc');
  const cls = which==='ent'?'active':'active-red';
  const wasActive = el.classList.contains(cls);
  container.querySelectorAll('.chip').forEach(c=>c.classList.remove('active','active-red'));
  if(!wasActive){
    el.classList.add(cls);
    input.value = el.textContent.trim();
    input.classList.add('filled');
  } else {
    input.value='';
    input.classList.remove('filled');
  }
  checkReady(which);
}
function onTypeChip(which, val) {
  const container = document.getElementById('chips-'+which);
  const cls = which==='ent'?'active':'active-red';
  container.querySelectorAll('.chip').forEach(c=>{
    c.classList.remove('active','active-red');
    if(c.textContent.trim()===val) c.classList.add(cls);
  });
  document.getElementById(which==='ent'?'ent-desc':'sai-desc').classList.toggle('filled', val.trim().length>0);
  checkReady(which);
}
function checkReady(which) {
  const val  = parseFloat(document.getElementById(which==='ent'?'ent-val':'sai-val').value);
  const desc = document.getElementById(which==='ent'?'ent-desc':'sai-desc').value.trim();
  const btn  = document.getElementById(which==='ent'?'save-ent':'save-sai');
  btn.disabled = !(val>0 && desc.length>0);
}

// ── navigation ────────────────────────────────────────────────────────────────
document.getElementById('prev').onclick=()=>{m--;if(m<0){m=11;y--;}render();};
document.getElementById('next').onclick=()=>{m++;if(m>11){m=0;y++;}render();};
const openOv=id=>document.getElementById(id).classList.add('open');
const closeOv=id=>document.getElementById(id).classList.remove('open');
document.getElementById('open-ent').onclick=()=>{resetEnt();openOv('ov-ent');};
document.getElementById('cancel-ent').onclick=()=>{closeOv('ov-ent');resetEnt();};
document.getElementById('open-sai').onclick=()=>{resetSai();openOv('ov-sai');};
document.getElementById('cancel-sai').onclick=()=>{closeOv('ov-sai');resetSai();};
document.querySelectorAll('.overlay').forEach(o=>o.addEventListener('click',e=>{if(e.target===o){o.classList.remove('open');resetEnt();resetSai();}}));

// ── EXPORT ───────────────────────────────────────────────────────────────────
document.getElementById('open-exp').onclick=()=>{
  document.getElementById('exp-period-label').textContent=MONTHS[m]+' / '+y;
  openOv('ov-exp');
};
document.getElementById('cancel-exp').onclick=()=>closeOv('ov-exp');

// share or download helper
function shareOrDownload(blob,filename){
  // Try Web Share API only on mobile where it works reliably
  const isMobile=/iphone|ipad|ipod|android/i.test(navigator.userAgent);
  const file=new File([blob],filename,{type:blob.type});
  if(isMobile&&navigator.canShare&&navigator.canShare({files:[file]})){
    navigator.share({files:[file],title:'Meu Balanço — '+MONTHS[m]+' '+y}).catch(()=>triggerDownload(blob,filename));
  } else {
    triggerDownload(blob,filename);
  }
}
function triggerDownload(blob,filename){
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;
  a.download=filename;
  a.style.display='none';
  document.body.appendChild(a);
  a.click();
  // small delay before cleanup so browser has time to start download
  setTimeout(()=>{
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },1000);
}

// JSON export
document.getElementById('exp-json').onclick=()=>{
  const data=load();
  const payload={periodo:`${MONTHS[m]} ${y}`,mes:m,ano:y,lancamentos:data};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
  shareOrDownload(blob,`meubalanco_${y}_${String(m+1).padStart(2,'0')}.json`);
};

// XLSX export
document.getElementById('exp-xlsx').onclick=()=>{
  const data=load();
  const ents=data.filter(d=>d.tipo==='e'),sais=data.filter(d=>d.tipo==='s');
  const totE=ents.reduce((s,d)=>s+d.valor,0),totS=sais.reduce((s,d)=>s+d.valor,0);
  const periodo=`${MONTHS[m]} / ${y}`;

  const wb=XLSX.utils.book_new();

  // ── sheet 1: resumo ──────────────────────────────────────────────────────
  const resumo=[
    ['MEU BALANÇO — RELATÓRIO MENSAL'],
    ['Período:',periodo],
    [],
    ['RESUMO'],
    ['Total Entradas','R$ '+fmtNum(totE)],
    ['Total Saídas','R$ '+fmtNum(totS)],
    ['Saldo do Mês','R$ '+fmtNum(totE-totS)],
    ['% Renda comprometida',totE>0?(Math.round(totS/totE*1000)/10)+'%':'—'],
  ];
  const wsResumo=XLSX.utils.aoa_to_sheet(resumo);
  wsResumo['!cols']=[{wch:32},{wch:18}];
  XLSX.utils.book_append_sheet(wb,wsResumo,'Resumo');

  // ── sheet 2: lançamentos ─────────────────────────────────────────────────
  const rows=[['Tipo','Descrição','Valor (R$)']];
  data.forEach(d=>{
    rows.push([
      d.tipo==='e'?'Entrada':'Saída',
      d.descricao||d.categoria||'',
      d.valor
    ]);
  });
  const wsLanc=XLSX.utils.aoa_to_sheet(rows);
  wsLanc['!cols']=[{wch:10},{wch:30},{wch:22},{wch:14}];
  XLSX.utils.book_append_sheet(wb,wsLanc,'Lançamentos');

  const wbout=XLSX.write(wb,{bookType:'xlsx',type:'array'});
  const blob=new Blob([wbout],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  shareOrDownload(blob,`meubalanco_${y}_${String(m+1).padStart(2,'0')}.xlsx`);
};

// PDF via print
document.getElementById('exp-pdf').onclick=()=>{
  const data=load();
  const ents=data.filter(d=>d.tipo==='e'),sais=data.filter(d=>d.tipo==='s');
  const totE=ents.reduce((s,d)=>s+d.valor,0),totS=sais.reduce((s,d)=>s+d.valor,0),saldo=totE-totS;


  const pa=document.getElementById('print-area');
  pa.innerHTML=`
    <style>
      * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      body, html { background: #fff !important; }
      #print-area { font-family: Arial, sans-serif; color: #111; background: #fff !important; padding: 32px; max-width: 640px; margin: 0 auto; }
      #print-area h1 { font-size: 22px; margin-bottom: 4px; color: #0d0d0d; }
      #print-area .sub { font-size: 13px; color: #666; margin-bottom: 24px; }
      #print-area .grid { display: grid; grid-template-columns: repeat(3,1fr); gap: 12px; margin-bottom: 24px; }
      #print-area .card { border: 1px solid #e0e0e0; border-radius: 8px; padding: 12px 14px; }
      #print-area .card-label { font-size: 11px; color: #999; text-transform: uppercase; letter-spacing: .04em; margin-bottom: 5px; }
      #print-area .card-val { font-size: 18px; font-weight: 600; }
      #print-area .green { color: #1D9E75; } #print-area .red { color: #D85A30; }
      #print-area h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: #999; margin: 20px 0 10px; }
      #print-area table { width: 100%; border-collapse: collapse; font-size: 13px; }
      #print-area th { text-align: left; border-bottom: 2px solid #e0e0e0; padding: 6px 8px; font-size: 11px; color: #999; text-transform: uppercase; }
      #print-area td { padding: 8px 8px; border-bottom: 1px solid #f0f0f0; }
      #print-area .amt { text-align: right; font-weight: 500; }
      #print-area .footer { margin-top: 32px; font-size: 11px; color: #bbb; border-top: 1px solid #e0e0e0; padding-top: 12px; }
    </style>
    <h1>Meu Balanço</h1>
    <div class="sub">Relatório mensal — ${MONTHS[m]} / ${y}</div>
    <div class="grid">
      <div class="card"><div class="card-label">Entradas</div><div class="card-val green">R$ ${fmtNum(totE)}</div></div>
      <div class="card"><div class="card-label">Saídas</div><div class="card-val red">R$ ${fmtNum(totS)}</div></div>
      <div class="card"><div class="card-label">Saldo</div><div class="card-val ${saldo>=0?'green':'red'}">${saldo<0?'- ':''}R$ ${fmtNum(saldo)}</div></div>
    </div>

    <h2>Lançamentos</h2>
    <table><thead><tr><th>Tipo</th><th>Descrição</th><th class="amt">Valor</th></tr></thead><tbody>
    ${data.map(d=>{
      const isE=d.tipo==='e';
      return `<tr><td>${isE?'Entrada':'Saída'}</td><td>${escaparHtml(d.descricao||d.categoria||'')}</td><td class="amt ${isE?'green':'red'}">${isE?'+':'-'} R$ ${fmtNum(d.valor)}</td></tr>`;
    }).join('')}
    </tbody></table>
    <div class="footer">Gerado por Meu Balanço • ${new Date().toLocaleDateString('pt-BR')}</div>
  `;
  pa.style.display='block';
  setTimeout(()=>{
    window.print();
    setTimeout(()=>{pa.style.display='none';pa.innerHTML='';},500);
  },100);
};

// ── IMPORT ───────────────────────────────────────────────────────────────────
document.getElementById('import-input').onchange=function(){
  const file=this.files[0];if(!file)return;
  const reader=new FileReader();
  reader.onload=e=>{
    try{
      const parsed=JSON.parse(e.target.result);
      const items=parsed.lancamentos||parsed;
      if(!Array.isArray(items))throw new Error();
      save(migrateData(items));render();closeOv('ov-exp');
      alert('Dados importados com sucesso!');
    } catch(err){
      alert('Arquivo inválido. Use um backup gerado pelo Meu Balanço.');
    }
  };
  reader.readAsText(file);
  this.value='';
};

// ── PWA ──────────────────────────────────────────────────────────────────────
let deferredPrompt=null;
const isIOS=/iphone|ipad|ipod/i.test(navigator.userAgent)&&!window.MSStream;
const isStandalone=window.matchMedia('(display-mode: standalone)').matches||navigator.standalone;
if(isIOS&&!isStandalone)setTimeout(()=>document.getElementById('ios-tip').classList.add('show'),2000);
document.getElementById('btn-ios-x').onclick=()=>document.getElementById('ios-tip').classList.remove('show');
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredPrompt=e;document.getElementById('install-banner').classList.add('show');});
document.getElementById('btn-inst-ok').onclick=async()=>{if(!deferredPrompt)return;deferredPrompt.prompt();await deferredPrompt.userChoice;deferredPrompt=null;document.getElementById('install-banner').classList.remove('show');};
document.getElementById('btn-inst-x').onclick=()=>document.getElementById('install-banner').classList.remove('show');
window.addEventListener('appinstalled',()=>document.getElementById('install-banner').classList.remove('show'));
if('serviceWorker' in navigator)navigator.serviceWorker.register('service-worker.js');

// ── ponte para os handlers inline do index.html ───────────────────────────────
// Como este arquivo agora é um ES module, nada vai pro escopo global sozinho.
// Estes são exatamente os nomes chamados por onclick/oninput no HTML, pelos
// botões gerados em render() e pelo cloud.js (window.render no fim do sync).
Object.assign(window, {
  render, del, openEdit,
  selectChip, onTypeChip, checkReady,
  toggleRec, selectRecOpt, stepMeses,
});

render();
