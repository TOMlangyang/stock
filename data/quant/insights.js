/* Stock-specific context only. No writes to the signal engine or the snapshots. */
(function(root,build){
  if(typeof module==='object'&&module.exports)module.exports=build();
  else root.StockInsights=build();
})(globalThis,function(){
  'use strict';
  const categories=['股东减持','定增融资','限售解禁','质押冻结','业绩预警','监管风险','诉讼债务','经营变化','交易异动','其他股权融资'];
  const labels=['进展说明','留意','重点核查'];
  const kinds={up:'涨停',down:'跌停',broken:'炸板'};
  function classify(a){
    const t=String(a.title||'').replace(/^[^:：]{1,18}[:：]/,'').replace(/\s+/g,'');
    if(!a.risk&&/(?:管理制度|控制制度|管理办法|工作制度|操作规程|实施细则)(?:[（(].*?[）)])?$/.test(t))return null;
    const out=[];
    const add=(id,stage,level,note)=>out.push({category:categories[id],stage,level,note});
    const ended=/终止|撤回|撤销|取消|不再实施|提前结束|不予实施|放弃实施/.test(t);
    const finished=/已完成|实施完[成毕]|已实施完|实施结果|减持结果|届满|期满|完成减持|减持完毕|时间区间结束|期限结束/.test(t);
    const unlock=/解禁|解除限售|限售.*(流通|上市)|限售期届满/.test(t);
    const privateOffer=/定向增发|定增|向特定对象发行|非公开发行|简易程序发行/.test(t)&&
        !/债券|可转债|公司债|债务融资|新三板/.test(t);
    const nextPlan=/(?:届满|完毕|完成|终止|结果|未减持).*(?:暨|并|新一轮|下一期|下期).*(?:拟减持|减持.{0,8}预披露|减持计划|计划减持)/.test(t)&&!/承诺.*不减持/.test(t);
    if(/减持/.test(t)&&!/减持可转债|减持.*债券|减持.*可转换公司债/.test(t)){
      if(nextPlan)add(0,'计划披露',2,'旧计划与下一期安排同时披露，请分别核实已实施数量、新计划上限和期限。');
      else if(/不减持|未减持|未实施减持|未发生减持|不会减持|未进行减持|未减持公司股份|不进行减持|不再减持|未通过.*减持/.test(t)&&!/新.*减持计划|暨.*减持.*预披露/.test(t))
        add(0,'未减持或承诺',0,'核对承诺适用的股东及期限，标题没有确认新增卖出。');
      else if((ended||finished)&&!/新.*减持计划|暨.*减持.*预披露|暨.*拟减持/.test(t))
        add(0,ended?'计划终止或结束':'结果或届满',0,'核对实际减持数量、剩余持股和是否另有新计划。');
      else if(/预披露|拟减持|减持计划公告|减持股份计划公告|减持计划的公告|计划减持|新.*减持计划/.test(t)&&!/进展|过半/.test(t))
        add(0,'计划披露',2,'可能增加股票供给。核对拟减持上限占总股本比例、实施窗口和减持方式，计划不等于已卖出。');
      else add(0,'减持动态',1,'核对出售股东、已减持比例、剩余额度和计划截止日。');
    }
    if(privateOffer&&!unlock){
      if(ended||/失效|到期未发行|未获通过/.test(t))
        add(1,'终止或失效',0,'原融资安排有变。核对项目资金缺口和后续方案，不能按已增发处理。');
      else if(/募集资金.*(使用|存放|置换|管理|补充|现金|结项)|持续督导|保荐代表人|募投项目/.test(t))
        add(1,'募资后续',0,'关注募集资金投向或项目进度变化，核对原发行批次。');
      else if(/发行结果|发行情况|发行完成|上市公告书|新增股份.*上市|发行.*实施结果|发行.*验资报告/.test(t))
        add(1,'发行结果',1,'核对实际发行价、发行股数、限售期及每股收益变化。');
      else if(/获.*(同意|通过|批复|注册)|同意注册|核准批复|审核通过|予以注册/.test(t))
        add(1,'审核或注册',1,'核实审核节点、注册有效期和最终发行条件，获批后仍需跟踪实施。');
      else if(/论证分析|法律意见|合规性|提示性公告|书面审核|保荐书|财务顾问|摊薄|专项审计|修订情况说明|审核意见|可行性/.test(t))
        add(1,'配套文件',0,'与发行相关的说明或核查文件，核对对应的预案和发行进度，不单独计为新方案。');
      else if(/预案|方案|发行计划|募集说明书/.test(t))
        add(1,'方案披露',1,'可能摊薄每股收益，也可能改善融资条件。核对发行折价、股本增幅、募资用途和预计回报。');
      else add(1,'融资进展',1,'核对公告所处环节、募资用途和发行规模，避免把配套文件理解成多次融资。');
    }else if(!privateOffer&&!unlock&&/募集配套资金|向原股东配股|配股公开发行|配股方案/.test(t))
      add(9,ended?'终止或撤回':/募集配套资金/.test(t)?'并购配套融资':'配股安排',ended?0:1,'核实交易标的、股份发行与现金支付安排、融资规模及审批进度。');
    if(unlock){
      if(ended||/延期|延长|暂缓|不得解除|未满足|未达.*条件|未成就|未能解除|不符合|回购注销/.test(t))
        add(2,'解禁安排变化',0,'核对实际可流通日期和数量，留意延期或未达解锁条件。');
      else add(2,'可流通安排',1,'核对新增可流通股占比与上市日。获得流通资格不代表股东将立即减持。');
    }
    if(/质押|冻结|拍卖|强制平仓|司法划转/.test(t)&&!/质押式回购交易权限/.test(t)){
      if(/解除质押|解除冻结|解冻|解除.*质押|解除.*冻结|撤销拍卖|终止拍卖|暂缓拍卖/.test(t)&&!/再质押|继续质押|新增|及质押|并质押|补充质押|再冻结|轮候冻结|被质押|及.*质押式回购/.test(t))
        add(3,'解除或撤销',0,'核查解除后的剩余质押、冻结比例和股东持股状态。');
      else if(/账户.*冻结|资金.*冻结|存款.*冻结/.test(t))add(3,'账户资金冻结',2,'核实被冻结的金额、占可动用资金的比例、冻结期限及对经营支付的影响。');
      else if(/冻结|拍卖|强制平仓|司法划转/.test(t))add(3,'司法或处置动态',2,'核对涉及股东、股份比例、处置阶段及控制权变化可能。');
      else add(3,'质押动态',1,'核查股东累计质押比例、到期日及补充担保情况。');
    }
    if(/预亏|续亏|预减|亏损|业绩下滑|减值|计提|业绩.*修正|会计差错/.test(t)){
      if(/减值测试/.test(t)&&!/计提|预亏|续亏|预减/.test(t))
        add(4,'减值测试',0,'关注测试结论与业绩补偿安排，测试本身不代表本期新增损失。');
      else if(/扭亏|弥补亏损|未弥补亏损|减少亏损|减亏|亏损减少/.test(t))
        add(4,'亏损情况说明',1,'区分累计未弥补亏损与当期经营变化，核对利润和现金流。');
      else if(/预亏|续亏|预减|业绩下滑|预计亏损/.test(t))
        add(4,'业绩下行提示',2,'核对预告区间、同比基数、扣非利润与一次性因素。');
      else add(4,/减值|计提/.test(t)?'减值或计提':'财务变化',1,'核对金额、对当期利润的影响和调整方向，修正公告可能上调或下调。');
    }
    if(/立案|行政处罚|监管函|监管措施|公开谴责|纪律处分|警示函|问询函|违规担保|资金占用|风险警示|终止上市|退市风险|重大违法|非标准审计|保留意见|无法表示意见/.test(t)){
      const closed=/撤销.*风险警示|解除.*风险警示|终结调查|结案|不予处罚|解除.*违规担保|消除.*资金占用|无保留意见/.test(t);
      const inquiry=/问询函|监管函|回复/.test(t)&&!/立案|行政处罚|退市风险/.test(t);
      if(/不予立案|决定不立案|未被立案|不存在.*(违规担保|资金占用)/.test(t)&&!/收到.*(立案告知书|处罚决定书)|被立案调查暨/.test(t))
        add(5,'核查结果说明',0,'标题含否定表述，请核实涉及主体、核查范围及结论。');
      else if(/未被.*(处罚|监管措施)|未受.*(处罚|监管措施)|未.*受到.*处罚|不存在.*(行政处罚|立案调查)/.test(t))
        add(5,'未受处罚说明',0,'核对统计时段和涉及主体，标题未表明新增处罚。');
      else if(/(?:最近|近|过去)[一二三四五六七八九十0-9]+年.*(处罚|监管措施)|处罚.*整改情况/.test(t))
        add(5,'历史监管说明',0,'披露历史监管记录和整改情况，需另查原决定日期及整改结果。');
      else if(/整改报告|整改进展/.test(t))
        add(5,'整改进展',1,'核对原监管决定、待整改内容和完成期限。');
      else add(5,closed?'处理进展':inquiry?'问询或回复':'监管事项',closed?0:inquiry?1:2,'核实涉及主体、监管文件原文和处理阶段。问询、调查与最终处罚需分开解读。');
    }
    if(/诉讼|仲裁|违约|债务逾期|贷款逾期|借款逾期|破产|重整|清算/.test(t)){
      const closed=/撤诉|撤回.*(诉讼|仲裁)|和解|结案|履行完毕|执行完毕|清偿完毕|逾期.*已偿还/.test(t);
      if(!closed&&/债务逾期|贷款逾期|借款逾期|债务违约/.test(t))
        add(6,'债务逾期或违约',2,'核对逾期金额、偿还安排、担保责任及流动性压力。');
      else add(6,closed?'处理进展':'争议或债务动态',closed?0:/重大诉讼|破产|违约/.test(t)?2:1,'先查公司是原告、被告还是其他当事方，再查涉案金额、执行进度和预计负债。');
    }
    if(/停产|停工|安全事故|终止.*(重组|重大合同|收购|重大资产)|(?:合同|重组|收购).*终止/.test(t)&&!privateOffer)
      add(7,/复产|复工/.test(t)?'复工进展':'经营事项',/复产|复工/.test(t)?0:2,'核查受影响的业务、收入占比、停产周期或合同履约变化。');
    if(/异常波动|停牌公告|交易风险提示|股价.*风险提示/.test(t)&&!out.length)
      add(8,'交易风险提示',1,'查阅公司对异常波动的解释、是否停牌、是否涉及未披露重大事项。');
    if(a.risk&&!out.length)add(5,'风险标题命中',2,'核对公告涉及的主体、事实与处理阶段。');
    if(!out.length)return null;
    out.sort((x,y)=>y.level-x.level);
    return {...a,topics:out,level:Math.max(...out.map(x=>x.level)),summary:out.map(x=>x.category+' · '+x.stage).join(' / ')};
  }
  function makeBook(s,visible){
    const byCode=new Map(s.rows.map(r=>[r.code,r])),documents=new Map();
    const end=Date.parse(s.date+'T00:00:00Z'),start=new Date(end-6*86400000).toISOString().slice(0,10);
    function take(code,a){
      if(!byCode.has(code)||!visible(a,s.date,s.updated)||a.time.slice(0,10)<start)return;
      const key=code+'/'+a.ref,classified=classify({...a,code});
      if(classified&&!documents.has(key))documents.set(key,classified);
    }
    for(const a of s.watch?.items||[])take(a.code,a);
    for(const r of s.rows)for(const a of [...(r.news||[]),...(r.priorNews||[])])take(r.code,a);
    const items=[...documents.values()].sort((a,b)=>b.time.localeCompare(a.time)||b.level-a.level||b.ref.localeCompare(a.ref));
    const byStock=new Map(),refs=new Map();
    for(const a of items)refs.set(a.ref,(refs.get(a.ref)||0)+1);
    for(const a of items){
      if(refs.get(a.ref)>1){
        a.shared=refs.get(a.ref);
        for(const t of a.topics)t.note='此公告关联多只股票，请先核对实际涉及的公司。'+t.note;
      }
      if(!byStock.has(a.code))byStock.set(a.code,[]);
      byStock.get(a.code).push(a);
    }
    return {byCode,items,byStock,start};
  }
  function stats(items){
    const companies=a=>new Set(a.map(r=>r.code)).size;
    const documents=a=>new Set(a.map(r=>r.ref)).size;
    const byCategory=categories.map(category=>{
      const group=items.filter(a=>a.topics.some(t=>t.category===category));
      return {category,companies:companies(group),docs:documents(group)};
    }).filter(x=>x.docs);
    const stageCount=(category,stage)=>companies(items.filter(a=>a.topics.some(t=>t.category===category&&t.stage===stage)));
    return {companies:companies(items),docs:documents(items),key:companies(items.filter(a=>a.level===2)),byCategory,
      salePlans:stageCount('股东减持','计划披露'),offers:stageCount('定增融资','方案披露')};
  }
  function collectDrivers(s,boards){
    const byCode=new Map(),seen=new Set();
    for(const board of boards.filter(Boolean).sort((a,b)=>b.date.localeCompare(a.date))){
      if(board.status!=='verified'||board.date>s.date||seen.has(board.date)||!board.stocks)continue;
      if(!(Date.parse(board.updated_at)<=Date.parse(s.updated)))continue;
      seen.add(board.date);
      for(const [key,name] of Object.entries(kinds)){
        const list=board.stocks[key];
        if(!Array.isArray(list)||list.length!==board.summary?.[key])continue;
        for(const z of list){
          if(!/^(60[0135]|00[0123])\d{3}$/.test(z.code))continue;
          const reliable=['market','official'].includes(z.reason_level)&&z.reason&&!/暂无|尚无|待核实/.test(z.reason.slice(0,6));
          const event={date:board.date,name,reason:reliable?z.reason:'',source:z.reason_source||'涨跌停看板',
            level:reliable?(z.reason_level==='market'?'市场归因':'公告核实'):'待核实',sector:z.sector||z.industry||''};
          if(!byCode.has(z.code))byCode.set(z.code,[]);
          byCode.get(z.code).push(event);
        }
      }
    }
    const context=new Map();
    for(const r of s.rows){
      const day=(byCode.get(r.code)||[]).find(t=>t.date===s.date);
      if(!day)continue;
      for(const tag of new Set([r.industry,...(r.themes||[])].filter(Boolean))){
        if(!context.has(tag))context.set(tag,new Map());
        context.get(tag).set(r.code,day.name);
      }
    }
    return {byCode,dates:[...seen],context};
  }
  const diff=x=>(x>=0?'领先':'落后')+Math.abs(x).toFixed(1)+' 个百分点';
  function explain(r,s,drivers){
    const events=drivers.byCode.get(r.code)||[],x=r.research||{},group=r.finance?.group;
    const match=events.find(t=>t.reason),linked=events[0];
    const measures=[],themes=[];
    for(const tag of new Set([r.industry,...(r.themes||[])].filter(Boolean))){
      const counts={};
      for(const [code,kind] of drivers.context?.get(tag)||[]){
        if(code!==r.code)counts[kind]=(counts[kind]||0)+1;
      }
      const num=Object.values(counts).reduce((a,b)=>a+b,0);
      if(num)themes.push({tag,num,description:tag+' · '+Object.entries(counts).map(([k,n])=>n+' 只'+k).join('、')});
    }
    themes.sort((a,b)=>Number(b.tag===r.industry)-Number(a.tag===r.industry)||b.num-a.num);
    if(group&&Number.isFinite(x.peer20)&&x.peerCount>=3)measures.push('近 20 日相对'+group+'同行'+diff(x.peer20));
    if(group&&Number.isFinite(x.sectorRS5)&&x.sectorN>=10)measures.push(group+'同行近 5 日相对中证全指'+diff(x.sectorRS5));
    if(Number.isFinite(r.mult))measures.push('成交量为此前 20 日均量的 '+r.mult.toFixed(2)+' 倍');
    if(Number.isFinite(x.excess5))measures.push('近 5 日相对沪深 300 '+diff(x.excess5));
    const brief=match?match.date.slice(5)+' '+match.name+' · '+match.reason.split(/[|｜]/)[0]:
      linked?linked.date.slice(5)+' '+linked.name+' · 原因待核实':themes.length?'同类 · '+themes[0].description:measures.length?'量价 · '+measures[0]:'驱动待核实';
    return {brief,events,measures,themes:themes.slice(0,3).map(t=>t.description),match,source:match?match.source:'',date:match?.date||linked?.date||s.date};
  }
  return {classify,makeBook,collectDrivers,stats,explain,labels,categories};
});
