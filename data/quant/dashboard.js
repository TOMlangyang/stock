'use strict';
const Q=window.StockLab,$=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
const n=(v,d=2,unit='')=>Number.isFinite(v)?v.toFixed(d)+unit:'—', pct=v=>n(v,1,'%'),pp=v=>n(v,2,' pp');
const tone=v=>v>0?'up':v<0?'down':'',label=k=>Q.specs[k][0],done=a=>a.filter(v=>v.ready),confirmed=a=>a.filter(v=>v.qualified);
const icons={growth:'M3 20h18M5 16v-3m6 3V9m6 7V6M3 9l6-5 4 2 7-4',lead:'M3 19h18M5 16 3 6l5 4 4-7 4 7 5-4-2 10z',pull:'M2 19 9 7l5 7 8-11m-6 0h6v6',turn:'M4 4v9a7 7 0 0 0 14 0V6m-5 5 5-5 5 5',event:'M5 2h10l5 5v15H5zM14 2v6h6M9 12h7m-7 5h5'};
let snap,result,choice,stats,scope='all',page=0,filtered=[],token=0,historyMode=false,delayed=false;
const size=15;
const get=async path=>{
  const r=await fetch(path+'?v='+Date.now(),{cache:'no-store'});
  if(!r.ok)throw Error('无法加载 '+path);
  return r.json();
};
function msg(v){$('error').hidden=!v;$('error').textContent=v;}
async function load(wanted){
  const seq=++token;
  $('board').hidden=true;$('refresh').disabled=$('dates').disabled=$('csv').disabled=true;
  $('status').textContent='正在核对交易日、公告与收盘快照…';msg('');
  try{
    const [dates,stamp,latest]=await Promise.all([get('snapshots/index.json'),get('stamp.json').catch(()=>null),get('../latest.json').catch(()=>null)]);
    if(seq!==token)return;
    const all=dates.filter(d=>/^\d{4}-\d\d-\d\d$/.test(d)).sort().reverse();
    const preview=stamp?.partial&&stamp.date>(all[0]||'')?stamp.date:null;
    if(preview)all.unshift(preview);
    if(!all.length)throw Error('尚无可读取的交易日');
    const day=all.includes(wanted)?wanted:all[0];
    $('dates').replaceChildren(...all.map(d=>new Option(d+(d===preview?' · 预览':''),d,false,d===day)));
    const data=await get('snapshots/'+(day===preview?'partial':day)+'.json');
    if(seq!==token)return;
    if(data.schema!==1||data.date!==day||!data.rows?.length||!!data.partial!==(day===preview))throw Error('日期与快照暂时不一致，请刷新重试');
    snap=data;result=Q.run(data);historyMode=day!==all[0];
    delayed=!historyMode&&(latest?.date>day||stamp?.date>day||!stamp);
    if(delayed)msg('选股数据与最新收盘状态尚未同步。以下仅展示所选日期的研究记录。');
    const keys=[...new Set([...result.m.order,...Q.ids])];
    choice=keys.find(k=>done(result.pools[k]).length)||keys.find(k=>confirmed(result.pools[k]).length)||keys.find(k=>result.pools[k].length)||keys[0];
    $('status').textContent=day+' 收盘 · '+(historyMode?'历史回看 · ':snap.partial?'部分预览 · ':'正式快照 · ')+snap.updated.slice(0,16).replace('T',' ')+' 更新';
    $('board').hidden=false;
    overview();select(choice);
  }catch(e){if(seq===token){$('status').textContent='数据暂不可用';msg(e.message+'。请尝试刷新或选择其他已有日期。');}}
  finally{if(seq===token){$('refresh').disabled=false;$('dates').disabled=!$('dates').options[0]?.value?.match(/^\d{4}/);}}
}
function overview(){
  const {m,gates,pools}=result,b=snap.breadth||{},ready=new Set(Q.ids.flatMap(k=>done(pools[k]).map(v=>v.r.code))).size;
  const metric=(a,x)=>'<div><small>'+a+'</small><b>'+pct(x)+'</b><span class="bar"><i style="width:'+(Number.isFinite(x)?Math.min(x,100):0)+'%"></i></span></div>';
  const state=historyMode?'历史回看':delayed?'仅供回看':snap.partial?'仅供预览':gates.length?'暂停新增':ready?ready+' 只条件候选':'暂无候选';
  $('market').innerHTML='<div class="state"><small>市场环境'+(snap.partial?' · 样本内':'')+'</small><div><strong>'+m.state+'</strong></div><p>'+
    (m.order.length?'优先观察 '+m.order.slice(0,2).map(label).join('、'):'等待市场与数据确认')+'</p></div><div class="metrics">'+metric('上涨家数占比',b.green)+metric('站上 20 日线',b.above20)+metric('站上 60 日线',b.above60)+
    '</div><div class="action"><small>筛选结论</small><strong>'+state+'</strong><p>已核验 '+snap.checked.length+' 只 · 待核验 '+snap.unknown.length+' 只</p></div>';
  const reason=[...gates];
  if(historyMode)reason.unshift('按当日快照重算，非当日真实发布记录');
  if(!reason.length&&!ready)reason.push('暂无同时满足风险、市场与收益风险比要求的标的');
  $('safety').textContent=reason.join('　·　')+(reason.length?'。':'')+'下方线索仅供研究，条件候选仍需次日核实。';
}
function select(k){
  choice=k;page=0;scope='all';$('order').value='default';$('search').value='';
  $('strategies').innerHTML=Q.ids.map(id=>{
    const a=result.pools[id];
    return '<button class="pick '+(id===k?'active':'')+'" data-key="'+id+'" aria-pressed="'+(id===k)+'"><span class="asset"><svg viewBox="0 0 24 24"><path d="'+icons[id]+'"/></svg><b>'+label(id)+'</b></span><span class="pair"><span><em>'+a.length+'</em>线索</span><span>'+done(a).length+' 候选</span></span></button>';
  }).join('');
  const cur=$('strategies').querySelector('.active');
  $('strategies').scrollLeft=Math.max(0,cur.offsetLeft-$('strategies').offsetLeft-16);
  render();
}
function spark(raw,large=false){
  const a=raw.slice(-60);
  if(a.length<2||!a.every(Number.isFinite))return '—';
  const lo=Math.min(...a),hi=Math.max(...a),w=large?448:116,h=large?116:38;
  const pts=a.map((x,i)=>n(2+(w-4)*i/(a.length-1),1)+','+n(h-4-(x-lo)*(h-8)/(hi-lo||1),1)).join(' ');
  return '<svg class="spark '+tone(a.at(-1)-a[0])+'" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="近 '+a.length+' 个交易日收盘走势"><title>'+n(lo)+' 至 '+n(hi)+' 元</title><polygon points="2,'+h+' '+pts+' '+(w-2)+','+h+'" fill="currentColor" fill-opacity=".06" stroke="none"/><polyline points="'+pts+'" stroke-width="'+(large?2:1.45)+'"/></svg>';
}
function reasons(v){return [...v.missing,...v.block,...result.gates];}
function stage(v){return v.ready?'条件候选':v.qualified?'策略达标':'跟踪中';}
function render(){
  document.querySelectorAll('[data-scope]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.scope===scope));
  const a=result.pools[choice],q=$('search').value.trim().toLowerCase(),key=$('order').value;
  filtered=(scope==='all'?a:scope==='ready'?done(a):confirmed(a)).filter(({r})=>!q||[r.code,r.name,r.industry,r.finance?.group,...(r.themes||[])].join(' ').toLowerCase().includes(q));
  const sort=v=>({r:v.plan.r,strength:v.r.research.excess20,vol:v.r.mult})[key]??-Infinity;
  if(key!=='default')filtered.sort((a,b)=>sort(b)-sort(a));
  $('summary').innerHTML='<b>'+label(choice)+'</b>　'+confirmed(a).length+' 条满足策略条件，'+done(a).length+' 条进入条件候选。'+(key==='default'?'优先显示已确认阶段，再按'+Q.specs[choice][3]+'排序。':'已切换池内排序。')+
    (choice==='growth'?'同财年预测可比 '+(snap.comparableCount||0)+' 只。':'')+'点击行查看依据与试算。';
  $('rows').innerHTML=filtered.slice(page*size,(page+1)*size).map((v,i)=>{
    const r=v.r,z=v.plan,a=reasons(v),name=esc(r.name);
    const t=(r.themes||[]).slice(0,2).join(' / ')||'—';
    return '<tr data-index="'+(page*size+i)+'"><td><button aria-label="查看'+name+'详情">'+name+'</button><small>'+esc(r.code)+'</small></td><td><span class="clip">'+esc(r.industry||r.finance?.group||'待核验')+'</span><small class="clip" title="'+esc(t)+'">'+esc(t)+'</small></td><td><b>'+n(r.price)+'</b><small class="'+tone(r.pct)+'">'+pct(r.pct)+'</small></td><td>'+spark(r.closes)+'</td><td><span class="clip">'+esc(v.stage)+'</span><small class="clip" title="'+esc(v.why.join(' · '))+'">'+esc(v.why[choice==='turn'?1:0])+'</small></td><td><span class="flag '+(v.ready?'good':v.qualified?'warn':'')+'">'+stage(v)+'</span><small class="clip" title="'+esc(a.join(' · '))+'">'+esc(a[0]||'待次日开盘核实')+'</small></td><td>'+n(z.trigger)+'<small>'+n(z.stop)+'</small></td><td>'+n(z.target)+'<small class="'+(z.r>=Q.MIN_R?'down':'')+'">'+n(z.r,2,' R')+'</small></td><td>›</td></tr>';
  }).join('');
  $('empty').hidden=!!filtered.length;
  $('empty').innerHTML='<strong>'+(q?'本池未找到匹配项':scope==='ready'?'暂无条件候选':'暂无符合条件的线索')+'</strong>'+esc(q?'可清空搜索或切换策略池。':result.gates.join(' · ')||'没有通过当前筛选的股票，保持观察。');
  $('counter').textContent='共 '+filtered.length+' 条 · '+snap.date;
  $('prev').disabled=!page;$('next').disabled=(page+1)*size>=filtered.length;
  $('page').textContent=(filtered.length?page+1:0)+' / '+Math.ceil(filtered.length/size);
  $('csv').disabled=!filtered.length;
}
function drawer(title,html){
  $('heading').textContent=title;$('body').innerHTML=html;
  $('drawer').showModal();$('drawer').scrollTop=0;
}
const provider=r=>r.provider==='sina'?'新浪财经':r.provider==='tencent'?'腾讯财经':'未记录';
const pair=(label,value)=>'<div class="pair">'+esc(label)+'<span>'+esc(value)+'</span></div>';
function sources(){
  const a=snap.announcements||{},roster=snap.roster||{},rows=snap.rows;
  const count=fn=>rows.filter(fn).length;
  const sina=count(r=>r.provider==='sina'),qq=count(r=>r.provider==='tencent');
  const api='https://github.com/TOMlangyang/stock/';
  const link=(url,name)=>'<a href="'+url+'" target="_blank" rel="noopener noreferrer">'+name+' ↗</a>';
  const report=(v)=>Number.isInteger(v)?v+' 只':'未记录';
  drawer('数据来源与覆盖','<p class="note">'+esc(snap.date)+' 收盘 · '+esc(snap.updated.slice(0,16).replace('T',' '))+' 更新<br>'+
    (snap.partial?'本批为预览，未进入正式验证。':'本批为正式快照，仍可能有未完成核验的股票。')+'</p>'+
    '<h3>沪深主板名单</h3>'+pair('沪市',roster['6']||'未记录')+pair('深市',roster['0']||'未记录')+
    pair('已核验 / 待核验',snap.checked.length+' / '+snap.unknown.length+' 只')+
    pair('其中基础筛查通过',report(rows.length))+
    '<p>优先读取上交所、深交所公开名单。接口异常时使用七天内的交易所备份，超期后尝试巨潮资讯，再按代码、名称、交易状态和归母净资产等条件核验。名单日期与行情日期分别记录。</p>'+
    '<h3>行情与复权</h3>'+pair('新浪财经历史日线',report(sina))+pair('腾讯财经历史日线',report(qq))+
    (rows.length>qq+sina?pair('来源未记录',report(rows.length-qq-sina)):'')+
    pair('交易边界已核实',report(count(r=>!!r.tradable)))+
    '<p>以上按基础筛查通过的股票统计，包含缓存的历史日线。腾讯提供收盘报价与涨跌停价，历史优先用腾讯前复权日线，必要时改用新浪日线和复权因子。沪深 300、中证全指用于比较。涨跌停及炸板池由 AKShare 读取东方财富数据。</p>'+
    '<h3>东方财富数据中心及公告</h3>'+pair('财务趋势字段完整',report(count(r=>r.finance?.complete)))+
    pair('当日公告读取 / 接口总数',(a.read??'—')+' / '+(a.total??'—')+' 条')+
    pair('公告分页核验',a.complete?'已完成':'待补齐')+
    pair('下一财年盈利预测',report(snap.forecastCount))+pair('可与 20 个交易日前比较',report(snap.comparableCount))+
    '<p>行业、概念、财报和机构每股收益预测按股票代码匹配。上修按同一预测财年比较，机构覆盖范围可能变化。公告按标题识别事件，在个股详情中可打开原文。分页完整不代表所有风险均已识别。</p>'+
    '<h3>获取与计算方式</h3><p>GitHub Actions 在工作日收盘后定时运行 Python，通过 HTTPS 读取公开数据、检查日期和价格、补齐缺项，将结果保存为 JSON 快照。刷新按钮读取已发布的最新快照，不触发远程采集。</p>'+
    '<p>量比、趋势、行业强度、市场状态、支撑压力和收益风险比均由代码计算。行业成交额比按价量估算，不能当作资金净流入。公开数据接口可能延迟、限流或更改字段。</p>'+
    link(api+'actions/workflows/quant.yml','查看采集任务与日志')+link(api+'tree/main/scripts','查看采集脚本')+
    link(api+'blob/main/data/quant/strategy.js','查看筛选和交易条件'));
}
function detail(v){
  const {r,plan:z}=v,x=r.research,f=r.finance||{},e=r.forecast||{};
  const row=pair;
  const news=[...(r.priorNews||[]),...(r.news||[])].filter(a=>Q.visible(a,snap.date,snap.updated));
  drawer(r.name+'　'+r.code,'<div class="pair"><b>'+snap.date+' 收盘　'+n(r.price)+' 元</b><span class="'+tone(r.pct)+'">'+pct(r.pct)+'</span></div>'+
    '<p>'+esc([r.industry,...(r.themes||[]).slice(0,5)].filter(Boolean).join(' · '))+'</p>'+spark(r.closes,true)+
    '<p class="muted">历史日线取自'+provider(r)+' · 名单来源 '+esc(snap.roster?.[r.code[0]]||'未记录')+'</p>'+
    '<h3>'+label(v.id)+'　<span class="flag">'+stage(v)+'</span></h3><p>'+esc(v.why.join(' · '))+'</p>'+
    '<div class="note">'+esc(reasons(v).join(' · ')||'需在下一交易日开盘核实价格、可交易状态和新增公告。')+'</div>'+
    '<h3>交易条件试算</h3>'+row('参考触发价 / 最高允许价',n(z.trigger)+' / '+n(z.cap))+row('支撑位 / 止损参考',n(z.support)+' / '+n(z.stop))+row('最近压力 / 触发价 R',n(z.target)+' / '+n(z.r))+
    '<label class="pair">假设开盘价（元）<input id="entry" inputmode="decimal" type="number" min="0.01" step="0.01" value="'+n(z.trigger)+'"></label><p id="calc" class="note"></p>'+
    '<small>触发价取收盘价上方一档。R 已扣假设成本 0.20%。以最近压力测算上行空间，不保证达到。隔夜跳空、涨跌停或停牌可能使止损无法成交。</small>'+
    '<h3>行业与市场</h3>'+row('对照行业 / 参与同业', (f.group||'—')+' / '+(x.sectorN??'—'))+row('20 日超额 · 对沪深 300 / 同业',pp(x.excess20)+' / '+pp(x.peer20))+row('行业 5 日 / 20 日超额',pp(x.sectorRS5)+' / '+pp(x.sectorRS20))+row('行业上涨占比 / 成交额比',pct(x.sectorBreadth)+' / '+n(x.sectorFlow,2,' 倍'))+row('20 日线 / 60 日线',n(x.ma20)+' / '+n(x.ma60))+row('当日量比 / 14 日平均真实波幅',n(r.mult)+' / '+n(x.atr14))+
    '<h3>财报与预期</h3>'+row('报告期 / 公告日',r.period+' / '+r.notice)+row('近四季归母净利 / 经营现金流（亿）',n(f.profit)+' / '+n(f.cash))+row('当季净利同比增量（亿） / 净利率变化',n(f.profitYoY)+' / '+pp(f.marginDelta))+row('财务风险',f.risk||'待核验')+'<p>'+esc((f.tags||[]).join(' · '))+'</p>'+
    row('预测财年 / 评级机构数',(e.year||'—')+' / '+(e.count??'—'))+row('预测每股收益（元） / 20 日变化',n(e.eps,3)+' / '+pct(e.change))+row('比较基准日 / 当时预测（元）',(snap.forecastBase||'—')+' / '+n(e.prior,3))+
    '<h3>公告核查</h3>'+(news.map(a=>'<a target="_blank" rel="noopener noreferrer" href="https://data.eastmoney.com/notices/detail/'+r.code+'/'+a.ref+'.html">'+esc(a.title)+' ↗<br><small>'+esc(a.time)+'</small></a>').join('')||'<p>当前记录没有匹配公告，仍需查阅最新披露。</p>')+'<p class="muted">pp 表示百分点。行业成交额比根据收盘价与成交量估算，不代表资金净流入。</p>');
  function calc(){
    const input=$('entry'),price=input.valueAsNumber,ratio=Q.ratio(z,price);
    $('calc').textContent=!input.validity.valid||!Number.isFinite(price)?'请输入有效价格，最多两位小数。':ratio==null?'缺少压力、止损或价格不高于止损，无法计算。':'R = '+n(ratio)+'　'+(price<z.trigger?'未达到触发价':price>z.cap?'超出允许价，空间不足':v.ready&&!historyMode&&!delayed?'价格落在条件区间，仍需核实成交':'仅价格条件满足，不能据此交易');
  }
  $('entry').oninput=calc;calc();
}
function rules(){
  const b=snap.breadth||{},a=snap.announcements||{};
  drawer('筛选规则与数据范围','<p class="note">'+snap.date+' · 核验 '+snap.checked.length+' 只，基础数据通过 '+snap.rows.length+' 只，风险排查后 '+result.eligible+' 只。公告读取 '+(a.read??'—')+' / '+(a.total??'—')+'。下一财年预测 '+(snap.forecastCount||0)+' 只，20 日可比 '+(snap.comparableCount||0)+' 只。</p>'+
    '<h3>市场判断</h3><p>宽度样本 '+(b.size??'—')+' 只。沪深 300 站上 20、60 日线中的 '+(result.m.index??'—')+' 条。主板涨停 '+(b.up??'—')+' 家，跌停 '+(b.down??'—')+' 家。</p>'+
    '<p>极弱、偏弱或指标缺失时暂停新增。修复期看反转与事件，震荡期看回踩与事件，结构行情优先盈利上修，强势期优先龙头与回踩。部分数据只作预览。</p>'+
    [choice,...Q.ids.filter(k=>k!==choice)].map(k=>'<h3>'+label(k)+'</h3><p>'+Q.specs[k][2]+'</p>').join('')+
    '<h3>候选限制</h3><p>沪深主板普通 A 股，排除风险警示、退市、无有效收盘、归母净资产非正和已识别的严重风险公告。对已归档风险标题保留 60 个自然日。名单和公告可能存在遗漏。财务风险高或待核验、交易边界未知或触板的线索不进入候选。允许亏损，不设估值、市值和长期低位硬门槛。</p>'+
    '<p>参考止损取支撑下方 0.35 倍平均真实波幅与收盘下方 0.8 倍波幅的较低者。上方最近的成交密集区、缺口、前高等作为压力。R 为扣费后潜在收益与潜在损失之比。初始价格风险超过 8%、R 低于 1.8 或压力不明均不入选。</p>'+
    '<h3>数据来源与限制</h3><p>交易所名单、巨潮资讯、腾讯与新浪行情、东方财富财报及公告。机构评级覆盖数仅作参考，预测均值的变化可由样本变动造成。事件按标题分类，不推断利润贡献。全部阈值均为待检验的研究假设。</p>');
}
function exportCSV(){
  const safe=v=>{const t=String(v??'');return '"'+(typeof v==='string'&&/^[\s]*[=+@-]/.test(t)?"'":'')+t.replaceAll('"','""')+'"';};
  const header=['交易日','版本','快照','市场','策略','阶段','股票代码','股票名称','行业','概念','收盘价','涨跌幅%','观察依据','状态','未满足项','条件触发价','最高允许价','支撑','止损参考','压力','R','公告日','更新时间'];
  const rows=filtered.map(v=>{
    const {r,plan:z}=v;
    return [snap.date,Q.VERSION,historyMode?'历史重算':delayed?'未同步':snap.partial?'部分预览':'正式',result.m.state,label(choice),v.stage,'\t'+r.code,r.name,r.industry,(r.themes||[]).join(' / '),r.price,n(r.pct),v.why.join(' / '),stage(v),reasons(v).join(' / '),z.trigger,z.cap,z.support,z.stop,z.target,n(z.r),r.notice,snap.updated];
  });
  header.push('历史日线来源','主板名单来源');
  rows.forEach((values,i)=>{
    const r=filtered[i].r;
    values.push(provider(r),snap.roster?.[r.code[0]]||'未记录');
  });
  const a=document.createElement('a');a.download=snap.date+'_'+label(choice)+'.csv';
  a.href=URL.createObjectURL(new Blob(['\ufeff'+[header,...rows].map(row=>row.map(safe).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function validation(){
  const period=Number($('period').value),kind=$('kind').value,skips={};
  $('evidence').textContent=!stats?'验证档案暂不可用，未展示收益数据。':stats.dates.length?'独立前瞻记录截至 '+stats.asOf+'，窗口内共 '+stats.dates.length+' 个冻结日。至少 30 条有效记录和 10 个信号日才显示收益，超额单位为百分点。':'等待首批正式信号冻结。新版单独积累样本，未达到展示门槛时显示“—”。';
  $('stats').innerHTML=Q.ids.map(k=>{
    const r=stats?.rows.find(x=>x.period===period&&x.kind===kind&&x.id===k)||{};
    for(const [name,c] of Object.entries(r.states||{}))skips[name]=(skips[name]||0)+c;
    const total=stats?(stats[kind==='entry'?'planned':'counts'][k]||0):'—';
    return '<tr>'+[label(k),total,stats?(r.n||0)+' / '+(r.total||0):'—',r.days??'—',pct(r.win),pct(r.median),n(r.excess),n(r.relative),pct(r.worst),n(r.recent)].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>';
  }).join('');
  $('excluded').textContent=Object.entries(skips).map(([k,v])=>k+' '+v+' 条').join(' · ')||'暂无可核实的到期记录。';
}
async function init(){
  load();
  try{const v=await get('snapshots/validation.json');stats=v.version===Q.VERSION?v:null;}catch{stats=null;}
  validation();
}
$('refresh').onclick=init;$('dates').onchange=e=>load(e.target.value);
$('strategies').onclick=e=>{const b=e.target.closest('button');if(b)select(b.dataset.key);};
$('scope').onclick=e=>{if(e.target.dataset.scope){scope=e.target.dataset.scope;page=0;render();}};
$('prev').onclick=()=>{page--;render();};$('next').onclick=()=>{page++;render();};
$('order').onchange=$('search').oninput=()=>{page=0;render();};
$('rows').onclick=e=>{const row=e.target.closest('tr');if(row)detail(filtered[Number(row.dataset.index)]);};
$('sources').onclick=sources;$('help').onclick=rules;$('close').onclick=()=>$('drawer').close();
$('drawer').onclick=e=>{if(e.clientX<$('drawer').getBoundingClientRect().left&&e.detail)$('drawer').close();};
$('csv').onclick=exportCSV;$('kind').onchange=$('period').onchange=validation;
init();
