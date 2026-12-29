'use strict';
// Supplemental evidence is read only. It cannot change a strategy's score or release gates.
let versions={},inputHealth={},catalysts=new Map(),replay=null,studySeq=0;
const watchTags=[
  ['政策与采购',/政府补助|产业政策|退税|关税|出口管制|医保目录|集采|政府采购|补贴|税收优惠/,'核实受益范围、执行期和持续性，区分补助与经常性利润。'],
  ['合同与订单',/中标|合同|订单/,'核对约束力、交付周期、利润率和回款，合同金额不能直接计作利润。'],
  ['审批与投产',/投产|产能|注册证|获批|批准|一致性评价|投资建设/,'核实商业化日期、产能利用率、投入和订单覆盖。'],
  ['业绩披露',/业绩预告|业绩快报/,'核对同比基数、非经常性损益和现金回收。'],
  ['资本运作',/重组|回购|增持|股权激励|战略合作|收购/,'区分意向、方案与已执行金额，关注后续变更。']
];
function indexEvents(){
  catalysts=new Map();
  const seen=new Set();
  for(const a of [...(snap.watch?.items||[]),...snap.rows.flatMap(r=>[...(r.priorNews||[]),...(r.news||[])].map(x=>({...x,code:r.code})))].sort((a,b)=>b.time.localeCompare(a.time))){
    const key=a.code+'/'+a.ref;
    if(seen.has(key)||!book.byCode.has(a.code)||!Q.visible(a,snap.date,snap.updated)||a.time.slice(0,10)<book.start)continue;
    seen.add(key);
    const tag=watchTags.find(x=>x[1].test(a.title));
    if(!tag||/减持|违约|诉讼|立案|行政处罚/.test(a.title))continue;
    const change=a.risk||/取消|终止|未中标|未获|未通过|澄清|否决|更正|撤回|风险|延期|预亏|预减|亏损/.test(a.title);
    if(!catalysts.has(a.code))catalysts.set(a.code,[]);
    catalysts.get(a.code).push({...a,tag:change?'变更或风险':tag[0],note:change?'先核对最新进展和变更原因。':tag[2]});
  }
}
function facts(a){
  const d=snap.documents?.items?.[a.ref];
  return d&&Array.isArray(d.fields)&&Date.parse(d.readAt)<=Date.parse(snap.updated)&&d.readAt.slice(0,10)<=snap.date?d:null;
}
function documentFacts(a){
  const d=facts(a);
  if(!d)return '';
  return '<div class="extract"><small>已读正文 '+esc(d.pages)+' 页 · '+(d.fields.length?'自动提取，需对照原文':'未匹配到明确数值')+'</small>'+
    d.fields.map(([k,v])=>pair(k,v)).join('')+(d.fields.length?'<small>单项摘录，可能只涉及部分股东或项目。</small>':'')+'</div>';
}
function documentCount(){
  if(!snap.documents)return '暂无正文采集记录。';
  const ds=Object.keys(snap.documents.items||{}).map(ref=>facts({ref})).filter(Boolean);
  return '重点正文已读 '+ds.length+' / '+snap.documents.eligible+' 份，其中 '+ds.filter(x=>x.fields.length).length+' 份提取到字段。';
}
function eventCard(a,company=false){
  const r=book.byCode.get(a.code);
  return '<article class="filing">'+(company?'<b>'+esc(r.name+'　'+r.code)+'</b>　<small>'+snap.date+' 收盘 '+n(r.price)+' 元</small><br>':'')+
    '<span class="flag">'+esc(a.tag)+'</span><small>'+esc(a.time)+'</small><a target="_blank" rel="noopener noreferrer" href="'+esc(noticeUrl(a))+'">'+esc(a.title)+' ↗</a>'+
    '<p>'+esc(a.note)+'</p>'+documentFacts(a)+'</article>';
}
function companyEvents(r){
  const a=catalysts.get(r.code)||[];
  if(!a.length)return '';
  const f=r.finance||{};
  return '<h3>公告线索与经营核对</h3>'+a.map(x=>eventCard(x)).join('')+
    pair('当季归母利润同比增量',n(f.profitYoY,2,' 亿元'))+pair('近四季经营现金流',n(f.cash,2,' 亿元'))+
    '<small>经营数据来自已披露财报，不能证明近期事件的收益已经兑现。</small>';
}
function allPlans(){return Q.ids.flatMap(k=>result.pools[k]);}
function funnel(){
  const ok=confirmed(allPlans()),codes=new Set(result.universe),safe=ok.filter(v=>codes.has(v.r.code));
  const ratios=safe.map(v=>v.plan.r).filter(Number.isFinite);
  const hi=ratios.length?Math.max(...ratios):null;
  const text='策略达标 '+ok.length+' 条，财务与交易核验通过 '+safe.length+' 条'+
    (hi===null?'':('，其中最高 R 为 '+(hi<1.8&&hi>=1.795?n(hi,4):n(hi))+'（门槛 1.80）'));
  return {text,ok,safe,hi};
}
function health(){
  const list=allPlans(),{ok,safe,hi}=funnel(),tallies=new Map();
  for(const v of ok)for(const why of new Set(v.block))tallies.set(why,(tallies.get(why)||0)+1);
  const news=x=>x?(x.complete?'完整 ':'待补 ')+x.read+' / '+(x.total??'未知'):'缺失';
  const count=fn=>snap.rows.filter(fn).length;
  drawer('数据体检 · '+snap.date,'<div class="note">'+esc((historyMode?'历史快照，按当前规则重算。':delayed?'同步待核验。':'')+(result.gates.join(' · ')||'当前无全局拦截。个股仍需通过全部筛选。'))+'</div>'+
    '<h3>从信号到候选</h3>'+pair('基础样本 / 通过财务与交易核验',snap.rows.length+' / '+result.universe.length+' 只')+
    pair('策略达标 / 财务交易核验通过 / 候选',[ok.length,safe.length,done(list).length].join(' / ')+' 条')+
    pair('通过核验后最高 R / 达到 1.8',n(hi)+' / '+safe.filter(v=>v.plan.r>=Q.MIN_R).length+' 条')+
    '<h3>全部达标信号的受限原因</h3>'+
    [...tallies].sort((a,b)=>b[1]-a[1]).map(([k,v])=>pair(k,v+' 条')).join('')+
    '<small>按策略计数，同一股票可入多个池，拦截原因也可重叠。</small>'+
    '<h3>采集与缺失</h3>'+pair('快照更新',snap.updated.slice(0,19).replace('T',' '))+pair('最新收盘看板 / 量化', (inputHealth.board||'—')+' / '+(inputHealth.stamp||'—'))+
    pair('行情与财报待核验',snap.unknown.length+' 只')+pair('可核验开盘和涨跌停价',count(r=>r.tradable)+' 只')+
    pair('行业已知 / 概念已知',count(r=>r.industry)+' / '+count(r=>r.themes?.length)+' 只')+
    pair('有一致预期 / 有同期可比值',count(r=>Number.isFinite(r.forecast?.eps))+' / '+count(r=>Number.isFinite(r.forecast?.change))+' 只')+
    pair('已核对的近期涨跌停看板',drivers.dates.length+' / 5 天')+
    pair('当日公告列表',news(snap.announcements))+pair('已提前公开的公告列表',news(snap.watch?.early))+
    '<p>'+esc(coverage())+'</p><a target="_blank" rel="noopener noreferrer" href="https://github.com/TOMlangyang/stock/actions/workflows/quant.yml">查看采集任务与重试记录 ↗</a>');
}
async function sectors(){
  const origin=snap,group=new Map();
  for(const r of snap.rows){
    const g=r.finance?.group;
    if(!g)continue;
    if(!group.has(g))group.set(g,[]);
    group.get(g).push(r);
  }
  const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
  const groups=[...group].map(([g,rows])=>{
    const est=k=>avg(rows.map(r=>r.research?.[k]).filter(Number.isFinite));
    const f=rows.filter(r=>r.finance?.complete);
    return {g,rows,rs:est('sectorRS20'),near:est('sectorRS5'),breadth:est('sectorBreadth'),flow:est('sectorFlow'),
      rev:f.length>=5?100*f.filter(r=>r.finance.tags?.includes('营收同比增长')).length/f.length:null,
      qualified:confirmed(allPlans()).filter(v=>v.r.finance?.group===g)};
  }).filter(x=>x.rows.length>=11&&Number.isFinite(x.rs)).sort((a,b)=>b.rs-a.rs);
  const files=[...catalysts.values()].flat().sort((a,b)=>b.time.localeCompare(a.time));
  drawer('产业与催化 · '+snap.date,'<div class="note">行业按 20 日相对宽基的平均超额排列，至少 11 家基础样本。公告按披露时间排列，含进展与变更，仅供交叉核实。</div>'+
    '<div id="reviewBrief"></div><h3>公司事件 · 近 7 日</h3><div class="tools"><select id="eventTag" aria-label="事件类型"><option value="">全部类型</option>'+
    [...watchTags.map(x=>x[0]),'变更或风险'].map(x=>'<option>'+esc(x)+'</option>').join('')+'</select>'+
    '<select id="eventSector" aria-label="事件行业"><option value="">所有行业</option>'+[...new Set(files.map(a=>book.byCode.get(a.code).finance?.group).filter(Boolean))].sort().map(g=>'<option>'+esc(g)+'</option>').join('')+'</select></div>'+
    '<div id="eventList"></div><button id="moreEvents" class="lite">再显示 5 条</button>'+
    '<h3>行业强弱与营收变化</h3><small>同行指标按组内可比样本取均值，成交额比为估算值。营收增长占比只统计财报齐全的公司。</small><div id="sectorList"></div><button id="moreSectors" class="lite">更多行业</button>');
  let size=3,top=8;
  function show(){
    const hits=files.filter(a=>(!$('eventTag').value||$('eventTag').value===a.tag)&&(!$('eventSector').value||$('eventSector').value===book.byCode.get(a.code).finance?.group));
    $('eventList').innerHTML='<p>'+hits.length+' 条公司公告线索</p>'+hits.slice(0,size).map(a=>eventCard(a,true)).join('');
    $('moreEvents').hidden=hits.length<=size;
  }
  function showSectors(){
    $('sectorList').innerHTML=groups.slice(0,top).map(({g,rows,rs,near,flow,breadth,rev,qualified},i)=>
      '<article class="filing"><b>'+esc(g)+'</b>　'+rows.length+' 家 · 达标 '+qualified.length+' 条'+pair('5 日 / 20 日超额',pp(near)+' / '+pp(rs))+
      pair('上涨占比 / 成交额比',pct(breadth)+' / '+n(flow,2,' 倍'))+pair('营收同比增长占比',pct(rev))+
      [...new Set(qualified.map(v=>v.id))].map(id=>'<button class="lite" data-group="'+i+'" data-id="'+id+'">'+label(id)+' ↗</button>').join('')+'</article>').join('')||'<p>暂无可比较的行业数据</p>';
    $('moreSectors').hidden=top>=groups.length;
  }
  $('eventTag').onchange=$('eventSector').onchange=()=>{size=3;show();};
  $('moreEvents').onclick=()=>{size+=5;show();};
  $('moreSectors').onclick=()=>{top+=10;showSectors();};
  $('sectorList').onclick=e=>{
    const b=e.target.closest('[data-group]');if(!b)return;
    $('drawer').close();select(b.dataset.id);scope='qualified';$('search').value=groups[+b.dataset.group].g;render();
    $('scope').scrollIntoView({block:'center'});
  };
  show();showSectors();
  const brief=$('reviewBrief');
  for(const day of snap.updates?.reviews||[]){
    if(!/^\d{4}-\d\d-\d\d$/.test(day)||day>snap.date||Date.parse(snap.date)-Date.parse(day)>6*86400000)continue;
    const v=await get('../reviews/'+day+'.json').catch(()=>null);
    if(snap!==origin||!brief.isConnected)return;
    if(v?.date!==day||!/^\d\d:\d\d$/.test(v.time)||!(Date.parse(day+'T'+v.time+':00+08:00')<=Date.parse(snap.updated)))continue;
    brief.innerHTML='<h3>'+esc(day+' '+v.time)+' · 复盘观点</h3>'+v.drivers.map(([k,t])=>'<p><b>'+esc(k)+'</b>　'+esc(t)+'</p>').join('')+
      '<details><summary>复盘来源</summary>'+v.sources.filter(([,url])=>/^https:\/\//.test(url)).map(([k,url])=>'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(k)+' ↗</a>').join('')+'</details>';
    return;
  }
  brief.innerHTML='<p class="muted">本期暂无可核验的近期复盘。政策与采购仅覆盖已收录的公司公告。</p>';
}
function study(){
  const lab=versions[Q.VERSION];
  drawer('组合推演 · 规则 4.1','<div class="note">基于当时冻结的前瞻样本，每组独立使用 10 万元模拟资金。各组均保留财务、交易和全局数据限制，试验条件不改变正式候选。</div>'+
    '<p>'+esc(lab?.lastFrozenAt?'最近一次冻结 '+lab.lastFrozenAt.slice(0,19).replace('T',' ')+' · 统计至 '+lab.asOf:'正在等待新版有效冻结记录')+'</p>'+
    '<label class="pair">最长持有期<select id="simPeriod" aria-label="推演持有期">'+[5,20,60].map(x=>'<option value="'+x+'">'+x+' 个交易日</option>').join('')+'</select></label><div id="simTable"></div>'+
    '<h3>模拟执行假设</h3><p>下一交易日开盘检查触发价、上限和涨跌停。模拟买入按 100 股取整，最多同时持有 5 只。同股不重复入场，新增时单股上限 20%，同行业合计上限 30%。</p>'+
    '<p>单次计划风险预算为净值的 0.5%，组合回撤超过 5% 时降至 0.25%。每边假设费用 0.10%、滑点 0.05%。收盘触及止损或目标后等次日开盘，届期按收盘退出，跌停无法退出则延后。无法覆盖盘中路径和真实成交。</p>'+
    '<p>至少 30 次模拟入场、10 个不同入场日且相关行情无缺失才显示累计收益与最大回撤。净值按收盘估值，可能含未平仓头寸。试验只用于检验假设。</p>');
  const tags={official:'正式条件',noMarket:'放开策略与市场匹配',lowerR:'R 门槛降至 1.5',tighterStop:'止损距离缩短 20%',widerStop:'止损距离扩大 20%'};
  $('simPeriod').value=$('period').value;
  function draw(){
    const rows=(lab?.simulations||[]).filter(r=>r.period===+$('simPeriod').value);
    $('simTable').innerHTML=rows.map(r=>{
      const c=r.counts,miss=(c.noEntryMark||0)+(c.noHoldMark||0);
      return '<article class="filing"><b>'+esc(tags[r.variant])+'</b>　<span class="flag">'+(r.variant==='official'?'基准':'仅作对照')+'</span>'+
        pair('可观察计划 / 模拟入场 / 入场日',[c.plans||0,c.entries||0,r.entryDays].join(' / '))+
        pair('开盘不符 / 仓位受限 / 当前持有',[c.notTriggered||0,c.capacity||0,r.holding].join(' / '))+
        pair('止损 / 目标 / 到期退出',[c.stop||0,c.target||0,c.time||0].join(' / '))+
        pair('跌停延迟持仓日 / 缺行情条次',[c.locked||0,miss].join(' / '))+
        pair('累计收益 / 最大回撤',Number.isFinite(r.net)?pct(r.net)+' / '+pct(r.drawdown):miss||r.missing?'行情有缺失':'样本积累中')+'</article>';
    }).join('')||'<p>暂无可推演样本，未计算收益。</p>';
  }
  $('simPeriod').onchange=draw;draw();
}
function sizing(v,price){
  const c=$('capital').valueAsNumber,z=v.plan;
  if(!Number.isFinite(c)||c<=0||!$('capital').validity.valid)return '请输入有效的假设本金。';
  if(!(Number.isFinite(price)&&price>=z.trigger&&price<=z.cap&&price>z.stop&&z.stop>0&&$('entry').validity.valid))
    return '价格区间无效或条件不齐，不计算手数。';
  const buy=price*1.0015,loss=buy-z.stop*.9985,shares=100*Math.floor(Math.min(.20*c/buy,.005*c/loss)/100);
  return '独立试算 '+shares+' 股 · 含摩擦成本约 '+n(shares*buy)+' 元 · 按参考止损退出约损失 '+n(shares*loss)+' 元。';
}
function openingStatus(m,day,updated,clock){
  const cn=new Date(clock+8*3600000).toISOString(),hm=cn.slice(11,16);
  if(!m||m.base!==day||m.updated!==updated||m.date!==cn.slice(0,10)||!(m.date>day)||!Array.isArray(m.rows))return '暂无匹配本次收盘快照的盘中记录';
  const age=clock-Date.parse(m.fetched);
  if(!(age>=0&&age<=180000)||hm<'09:25'||hm>='15:00'||(hm>'11:30'&&hm<'13:00'))return '仅供回看，采样已过期或处于休市时段';
  if(hm>'09:35')return '已过开盘核验窗口，仅作后续跟踪';
  return '开盘窗口内的延迟采样，需独立复核';
}
async function monitor(){
  const plans=done(allPlans()),origin=snap;
  drawer('盘中核验','<div class="note">只跟踪上一收盘正式快照的条件候选。北京时间 09:25–09:35 核对开盘与现价，随后仅跟踪。定时任务可能延迟或缺失，无实时行情保证。</div>'+
    '<p>'+esc(snap.date)+' 收盘 · '+plans.length+' 条条件候选</p><div id="intraday" role="status"></div>'+
    '<small>报价来自腾讯财经，公告标题来自东方财富。盘中不重新选股，不能确认成交。请独立核查停复牌、公告原文和交易状态。</small><a target="_blank" rel="noopener noreferrer" href="https://github.com/TOMlangyang/stock/actions/workflows/monitor.yml">查看盘中任务 ↗</a>');
  const target=$('intraday');
  if(historyMode||delayed||snap.partial||result.gates.length||!plans.length){
    target.textContent=historyMode||delayed||snap.partial?'当前为历史、过期或部分数据，暂停盘中核验。':result.gates.join(' · ')||'没有可核验的候选，不向行情源请求报价。';
    return;
  }
  target.textContent='读取最近一次盘中记录…';
  const m=await get('https://raw.githubusercontent.com/TOMlangyang/stock/main/data/quant/monitor.json').catch(()=>null);
  if(!target.isConnected||snap!==origin)return;
  function draw(){
    if(!target.isConnected||!$('drawer').open||snap!==origin)return;
    const clock=Date.now(),state=openingStatus(m,snap.date,snap.updated,clock);
    target.innerHTML='<p><b>'+esc(state)+'</b></p>'+plans.map(({id,r,plan})=>{
      const t=state.startsWith('暂无')?null:m.rows.find(x=>x.code===r.code&&x.id===id);
      const age=clock-Date.parse(t?.asOf),fresh=age>=0&&age<=180000&&state.startsWith('开盘窗口内');
      return '<article class="filing"><b>'+esc(r.name+'　'+r.code+' · '+label(id))+'</b>'+pair('收盘 / 触发区间',n(r.price)+' / '+n(plan.trigger)+' 至 '+n(plan.cap))+
        (t?pair('报价时间',t.asOf?.slice(0,19).replace('T',' ')||'—')+pair('开盘 / 采样价',n(t.open)+' / '+n(t.price))+
          pair('价格核验',(fresh?'':'仅回看 · ')+t.status)+pair('公告复查',t.news?'新增公告需核实':m.news?'本次标题未命中，仍需核实':'列表未核全'):'<p>待核验</p>')+'</article>';
    }).join('');
    setTimeout(draw,15000);
  }
  draw();
}
function replayTable(){
  const v=replay;
  if(!v)return;
  $('historical').innerHTML='<p>'+esc(v.start+' 至 '+v.end)+' · 固定样本 '+v.total+' 只，完成扫描 '+v.scanned+' 只。仅还原旧版量价信号，存在幸存者偏差、重叠持有和缺失样本，不能推断 4.1 收益。</p>'+
    '<div class="scroll"><table><thead><tr><th>持有期</th><th>有效 / 总信号</th><th>胜率</th><th>净收益均值</th><th>中位数</th><th>对沪深 300 超额</th></tr></thead><tbody>'+
    [5,20,60].map(d=>{const x=v.periods?.[d]?.['全部'];return x?'<tr>'+[d+' 日',x.valid+' / '+x.total,pct(x.positive*100),n(x.avg*100,2,'%'),n(x.median*100,2,'%'),pp(x.excess*100)].map(k=>'<td>'+esc(k)+'</td>').join('')+'</tr>':'';}).join('')+'</tbody></table></div>';
}
