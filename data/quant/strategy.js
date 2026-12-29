/* One deterministic implementation for Pages and the close-time recorder. */
(function (root, build) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = build();
  else root.StockLab = build();
})(globalThis, function () {
  'use strict';
  const VERSION='4.1.0', COST=.002, MIN_R=1.8;
  const specs={
    growth:['盈利上修','景气与盈利','同行业至少 5 家披露完整、过半营收增长。个股营收、归母利润和净利率同比改善，近四季经营现金流为正。下一财年一致预期 EPS 较 20 个交易日前上升至少 5%，两期评级机构数均不少于 3。','上修幅度、20 日行业相对收益'],
    lead:['主线龙头','行业与个股','剔除本股后至少 10 家同行。行业 5 日、20 日均跑赢宽基，过半上涨，近 5 日成交额较前 5 日扩张。个股 20 日跑赢同行至少 3 个百分点，位于组内前 20%，站上 20 日线，资金流量指标为正。','20 日行业相对收益、行业 5 日超额'],
    pull:['首次回踩','趋势与承接','20 日线高于上行的 60 日线。近 15 日放量突破前 20 日高点，首次回到突破位附近，回踩均量不超过突破日的 70%。收盘守住平台后放量转强，价格不高于平台 5%。','回踩量比由低到高、20 日相对强度'],
    turn:['困境反转','经营与结构','连续两季同比减亏或单季同比扭亏，经营现金流同比改善。收复 20 日线，近 20 日低点抬高或跌破后收回，近 5 日跑赢沪深 300。允许单季仍亏损。','5 日超额收益、低点抬升幅度'],
    event:['事件驱动','公告与响应','仅将前一交易日已归档的明确中标、签约、获批或投产公告纳入确认。下一交易日涨幅跑赢同业至少 2 个百分点、成交量达前 20 日均量 1.5 倍且收盘位于日内上部。未量化合同利润或市场预期。','行业相对涨幅、当日量比']
  };
  const ids=Object.keys(specs), finite=Number.isFinite;
  const round=v=>Math.round(v*100)/100, floor=v=>Math.floor(v*100+1e-8)/100;
  const avg=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
  const show=(v,n=1)=>finite(v)?v.toFixed(n):'—';
  const validName=r=>/^(60[0135]|00[0123])\d{3}$/.test(r.code)&&r.name&&
      !/ST|退|风险警示/.test(r.name.normalize('NFKC').replace(/\s/g,'').toUpperCase())&&
      r.equity>0&&r.price>0&&finite(r.price)&&r.volumes?.at(-1)>0&&r.closes?.at(-1)===r.price;
  function regime(b={},index){
    let state='待核验',order=[];
    if([b.green,b.above20,b.above60].every(v=>finite(v)&&v>=0&&v<=100)&&[0,1,2].includes(index)&&
        Number.isInteger(b.size)&&b.size>=500&&[b.up,b.down].every(n=>Number.isInteger(n)&&n>=0)){
      if((b.green<18&&b.above20<30)||(b.down>=50&&b.down>2*b.up)) state='极弱';
      else if(b.above20<40&&b.green>=55&&b.up>b.down){state='修复';order=['turn','event'];}
      else if(b.above20<35||index===0&&b.green<40) state='偏弱';
      else if(index===2&&b.above20>=60&&b.above60>=50){state='强势';order=['lead','pull','growth','event'];}
      else if(index>=1&&b.above20>=45){state='结构行情';order=['growth','lead','pull','event'];}
      else {state='震荡';order=['pull','event'];}
    }
    return {state,order,index};
  }
  function ratio(plan,entry){
    if(!(entry>plan.stop&&plan.stop>0&&plan.target>0))return null;
    return (plan.target-entry*(1+COST))/(entry*(1+COST)-plan.stop);
  }
  function levels(r,anchor){
    const x=r.research,p=r.price,a=x.atr14;
    const base=anchor>0&&anchor<=p?anchor:Math.max(0,...[...(x.pivotLow||[]),x.low20,x.ma20,x.floor].filter(v=>v>0&&v<p));
    // Never skip a nearer recorded ceiling to obtain a more attractive R.
    const overhead=[...(x.pivotHigh||[]),x.high20,x.platform,x.gap,x.pressure,x.resistance].filter(v=>finite(v)&&v>p).map(floor).sort((u,v)=>u-v);
    const stop=a>0&&base>0?floor(Math.min(base-.35*a,p-.8*a)):null;
    const target=overhead[0]||null, trigger=round(p+.01);
    const plan={support:base?round(base):null,stop:stop>0?stop:null,target,trigger,
      cap:target&&stop>0?floor(Math.min(stop/(.92*(1+COST)),(target+MIN_R*stop)/((1+MIN_R)*(1+COST)))):null};
    plan.r=ratio(plan,trigger);
    plan.ceiling=target?[[x.high20,'20 日高点'],[x.platform,'平台上沿'],[x.gap,'跳空缺口'],[x.pressure,'成交密集区'],[x.resistance,'历史阻力']].find(([v])=>v>p&&floor(v)===target)?.[1]||'局部前高':'';
    plan.risk=plan.stop?100*(1-plan.stop/(trigger*(1+COST))):null;
    return plan;
  }
  function firstPull(r){
    const c=r.closes,v=r.volumes;
    const b=(r.breaks||[]).filter(t=>t.days>=2&&t.days<=15&&t.mult>=1.2).sort((x,y)=>y.days-x.days);
    for(const t of b){
      const i=c.length-1-t.days,line=t.line;
      if(i<0||c[i]<=line||!(v[i]>0)||r.price<line||r.price>1.05*line)continue;
      let touch=-1,done=false,invalid=false;
      for(let j=i+1;j<c.length-1;j++){
        if(c[j]<line*.98){invalid=true;break;}
        if(c[j]<=line*1.025&&c[j]<c[i]){
          if(done){invalid=true;break;}
          if(touch<0)touch=j;
        }else if(touch>=0)done=true;
      }
      if(invalid||touch<0||done)continue;
      return {line,days:t.days,dry:avg(v.slice(touch,-1))/v[i],resumed:r.price>c.at(-2)&&v.at(-1)>v.at(-2)};
    }
    return null;
  }
  function visible(a,day,stamp){
    return a&&/^AN\d{12,28}$/.test(a.ref)&&typeof a.title==='string'&&/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(a.time)&&
      a.time.slice(0,10)<=day&&Date.parse(a.time.replace(' ','T')+'+08:00')<=Date.parse(stamp);
  }
  function classify(a){
    const title=a.title.split(/[:：]/).at(-1);
    if(/终止|取消|减持|澄清|风险提示|未中标|候选|拟签|意向|框架|诉讼|更正|撤回|补充|辞退|未获|未通过|延期|否决|回购.*注销|法律意见/.test(title))return '';
    if(/中标|签订.*合同|签署.*合同|重大合同.*签署/.test(title))return '订单合同';
    if(!/债券|增发|定增|发行股票|发行股份|发行A股|股权转让|资产收购|出售资产|工商变更|临床试验/.test(title)&&
        /(?:药品|新药|医疗器械|产品|疫苗|制剂|药物|试剂).*(?:获批上市|获准上市|获批生产|获准注册|注册证|批准上市|上市许可|取得.*生产批件)|(?:取得|获得|收到).*(?:药品|医疗器械|产品)注册证|通过.*一致性评价/.test(title))return '产品获批';
    if(/正式投产|建成投产/.test(title))return '产能落地';
    if(/业绩预告|业绩快报|重组|收购|股东增持|回购股份|战略合作|股权激励|投资建设/.test(title))return '待核影响';
    return '';
  }
  function run(s){
    const checked=new Set(s.checked||[]),byGroup=new Map(),pools=Object.fromEntries(ids.map(k=>[k,[]]));
    const veto=new Set(s.riskBlocked||[]);
    // Apply the same severe-risk veto to already public filings with a later cover date.
    // Do not turn every informational label or financing announcement into a veto.
    for(const a of s.watch?.items||[]){
      if(visible(a,s.date,s.updated)&&(a.risk===true||/债务违约|贷款逾期|借款逾期|申请破产清算|被实施退市风险警示/.test(a.title)))veto.add(a.code);
    }
    const rows=s.rows.filter(r=>checked.has(r.code)&&!veto.has(r.code)&&validName(r)&&r.notice&&r.notice<=s.date&&r.period<=r.notice&&
      r.research&&![...(r.news||[]),...(r.priorNews||[])].some(a=>visible(a,s.date,s.updated)&&(a.risk||/立案|行政处罚|重大违法|风险警示|退市风险|停牌公告/.test(a.title))));
    const indexes=new Set(rows.map(r=>r.research.market).filter(v=>[0,1,2].includes(v)));
    const m=regime(s.breadth,indexes.size===1?[...indexes][0]:null);
    for(const r of rows){
      const g=r.finance?.group;
      if(!g)continue;
      if(!byGroup.has(g))byGroup.set(g,[]);
      byGroup.get(g).push(r);
    }
    const gates=[];
    if(s.partial)gates.push('部分样本，仅预览');
    if(!s.announcements?.complete)gates.push('当日公告未查全');
    if(s.watch?.early?.complete!==true)gates.push('提前公开公告待核验');
    if(!s.riskChecked)gates.push('风险复核未完成');
    if(!m.order.length)gates.push('市场'+m.state+'，暂停新增');
    const universe=[];
    for(const r of rows){
      const x=r.research,f=r.finance||{},tags=f.tags||[],p=r.price,group=byGroup.get(f.group)||[];
      const peers=group.filter(z=>z.code!==r.code),reports=peers.filter(z=>z.finance.complete);
      const improving=reports.length>=5?100*reports.filter(z=>z.finance.tags.includes('营收同比增长')).length/reports.length:null;
      const excess=finite(r.pct)&&peers.filter(z=>finite(z.pct)).length>=5?r.pct-avg(peers.map(z=>z.pct).filter(finite)):null;
      const risk=[];
      if(!f.complete||!['低','中'].includes(f.risk))risk.push(f.risk==='高'?'财务风险高':'财务风险待核验');
      if(!r.tradable)risk.push('交易边界未核实');
      else if(r.tradable!=='normal')risk.push('收盘触及涨跌停');
      if(!risk.length)universe.push(r.code);
      function add(id,stage,why,missing,priority,anchor){
        const plan=levels(r,anchor),block=[...risk];
        if(m.order.length&&!m.order.includes(id))block.push('市场状态不匹配');
        if(!plan.stop)block.push('缺有效止损位');
        if(!plan.target)block.push('上方压力待确认');
        else if(plan.stop&&plan.r<MIN_R)block.push('收益风险比不足 1.8');
        if(plan.stop>0&&1-plan.stop/(plan.trigger*(1+COST))>.08)block.push('初始风险超过 8%');
        const qualified=!missing.length;
        pools[id].push({id,r,stage,why,missing,priority,plan,block,qualified,ready:qualified&&!block.length&&!gates.length});
      }
      const eps=r.forecast||{},rev=eps.change;
      const revOK=eps.year===Number(s.date.slice(0,4))+1&&eps.count>=3&&eps.priorCount>=3&&finite(rev)&&rev>=5;
      if(revOK||(tags.includes('营收同比增长')&&(tags.includes('经营现金流同比改善')||f.profitYoY>0)&&f.quarter>0)){
        const missing=[];
        if(!revOK)missing.push(finite(rev)?'上修幅度或覆盖不足':'缺同财年 20 日可比预测');
        if(!(improving>=50))missing.push('行业扩张待确认');
        if(!tags.includes('营收同比增长')||!(f.profitYoY>0&&f.marginDelta>0&&f.cash>0))missing.push('盈利质量待确认');
        if(!(x.ma20>0&&p>x.ma20&&x.excess20>0&&finite(x.ret20)&&x.ret20<=20))missing.push('趋势未确认或涨幅过大');
        add('growth',revOK?'上修跟踪':'经营跟踪',['同行营收增长占比 '+show(improving)+'%', '预测 EPS 变化 '+show(rev)+'%','净利率变化 '+show(f.marginDelta)+' 个百分点'],missing,[rev,x.peer20],x.ma20);
      }
      if(x.sectorN>=10&&x.sectorRS5>0&&x.sectorRS20>0&&x.peer20>0&&finite(x.ret20)){
        const missing=[],siblings=peers.filter(z=>z.research.start20===x.start20&&finite(z.research.ret20));
        const place=1+siblings.filter(z=>z.research.ret20>x.ret20).length;
        if(!(x.sectorBreadth>=50&&x.sectorFlow>1))missing.push('行业参与度或成交扩张不足');
        if(!(siblings.length>=10&&place<=Math.ceil((siblings.length+1)*.2)&&x.peer20>=3))missing.push('相对强度未入前排');
        if(!(x.ma20>0&&p>x.ma20&&x.cmf20>0&&finite(x.ret5)&&x.ret5<=18))missing.push('承接待确认或短线过热');
        const role=r.limits?.repeat?'情绪活跃':place===1?'涨幅领先':'趋势跟踪';
        add('lead',role,['行业 5 日超额 '+show(x.sectorRS5)+' 个百分点','20 日跑赢同行 '+show(x.peer20)+' 个百分点','组内第 '+place+' / '+(siblings.length+1)],missing,[x.peer20,x.sectorRS5],x.ma20);
      }
      if(x.ma20>x.ma60&&x.slope>0&&p>x.ma60){
        const q=firstPull(r);
        if(q){
          const missing=[];
          if(q.dry>.7)missing.push('回踩缩量不足');
          if(!q.resumed||p<x.ma20)missing.push('等待放量转强并站上 20 日线');
          add('pull',q.resumed?'回踩后转强':'首次回踩',[q.days+' 日前突破 '+show(q.line,2),'回踩量为突破日的 '+show(q.dry*100)+'%','60 日线升幅 '+show(x.slope)+'%'],missing,[-q.dry,x.excess20],q.line);
        }
      }
      const turn=tags.find(t=>['连续同比减亏','同比扭亏'].includes(t));
      if(turn){
        const missing=[];
        if(!tags.includes('经营现金流同比改善'))missing.push('现金流未确认改善');
        if(!(x.ma20>0&&p>x.ma20&&(x.lift>0||x.reclaim?.line>0)&&x.excess5>0&&x.freshLow===false))missing.push('底部结构或相对强度未确认');
        add('turn',turn,[turn,'20 日低点变化 '+show(x.lift)+'%','5 日超额 '+show(x.excess5)+' 个百分点'],missing,[x.excess5,x.lift],x.reclaim?.line||x.ma20);
      }
      const old=(r.priorNews||[]).filter(a=>s.priorDate&&s.priorDate<s.date&&visible(a,s.priorDate,s.updated)&&a.time.slice(0,10)===s.priorDate&&classify(a)&&classify(a)!=='待核影响');
      const fresh=(r.news||[]).filter(a=>visible(a,s.date,s.updated)&&classify(a));
      if(old.length||fresh.length){
        const a=old[0]||fresh[0],missing=[];
        if(!old.length)missing.push(s.priorDate?'等待前日明确事件与次日响应':'缺前一交易日公告快照');
        if(!(excess>=2&&r.pct>0&&r.mult>=1.5&&x.closePos>=65))missing.push('量价响应不足');
        if([...(r.news||[]),...(s.watch?.items||[]).filter(t=>t.code===r.code)].some(n=>visible(n,s.date,s.updated)&&n.time>=a.time&&/终止|更正|取消|澄清|风险提示|撤回/.test(n.title)))missing.push('有后续变更需复核');
        add('event',classify(a),[a.title,'当日跑赢同行 '+show(excess)+' 个百分点','当日量比 '+show(r.mult,2)],missing,[excess,r.mult],x.ma20);
      }
    }
    for(const list of Object.values(pools))list.sort((a,b)=>{
      const diff=Number(b.ready)-Number(a.ready)||Number(b.qualified)-Number(a.qualified)||a.missing.length-b.missing.length;
      if(diff)return diff;
      for(let i=0;i<a.priority.length;i++){
        const d=(b.priority[i]??-Infinity)-(a.priority[i]??-Infinity);
        if(d)return d;
      }
      return a.r.code.localeCompare(b.r.code);
    });
    return {version:VERSION,m,gates,pools,universe,eligible:rows.length};
  }
  function freeze(s){
    const {m,gates,pools,universe}=run(s);
    return {version:VERSION,market:m.state,gates,universe,signals:ids.flatMap(id=>pools[id]
      .filter(v=>v.qualified&&universe.includes(v.r.code)).map((v,rank)=>({id,code:v.r.code,ready:v.ready,price:v.r.price,plan:v.plan,rank:rank+1,
        group:v.r.finance?.group||v.r.industry||'',marketFit:m.order.includes(id)})))};
  }
  return {run,freeze,specs,ids,regime,levels,ratio,firstPull,VERSION,COST,MIN_R,visible};
});
