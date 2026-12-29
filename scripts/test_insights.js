'use strict';
const assert=require('node:assert/strict');
const I=require('../data/quant/insights.js'),Q=require('../data/quant/strategy.js');
const topic=title=>I.classify({title}).topics[0];
assert.equal(topic('某公司：股东减持股份计划预披露公告').level,2);
assert.equal(topic('减持计划实施完毕暨新减持计划预披露').level,2);
for(const title of ['股东承诺不减持','股东减持计划已届满','未实施减持','减持计划实施完成','减持结果公告',
  '解除股份质押','定增申请撤回','关于解除限售条件未成就回购注销的公告','关于业绩补偿股份减值测试的公告'])assert.equal(topic(title).level,0,title);
assert.equal(topic('关于向特定对象发行A股股票的预案').stage,'方案披露');
assert.equal(topic('向特定对象发行A股股票获得同意注册的批复').stage,'审核或注册');
assert.equal(topic('向特定对象发行限售股上市流通').category,'限售解禁');
assert.equal(topic('股份解除质押并再质押').level,1);
assert.equal(topic('关于股票交易异常波动的公告').category,'交易异动');
assert.equal(topic('公司收到立案告知书').level,2);
assert.equal(I.classify({title:'关于向特定对象发行债券'}),null);
assert.equal(I.classify({title:'关于增持股份实施完毕'}),null);
assert.equal(I.classify({title:'计提资产减值准备和损失处理内部控制制度'}),null);
assert.equal(topic('关于银行账户资金被冻结的公告').stage,'账户资金冻结');
assert.equal(topic('关于银行贷款逾期暨新增诉讼').level,2);
assert.equal(topic('发行股份购买资产并募集配套资金').category,'其他股权融资');
const titles=['承诺不减持','减持计划实施完毕','向特定对象发行A股股票方案论证分析报告','关于募集配套资金','向特定对象发行A股股票之法律意见书'];
const other=titles.map((title,i)=>I.classify({code:String(i),title,ref:String(i)}));
assert.equal(I.stats(other).salePlans,0);
assert.equal(I.stats(other).offers,0);
const code='600001',date='2026-12-29',updated=date+'T19:00:00+08:00';
const a={title:'股东拟减持股份',time:date+' 18:00:00',ref:'AN2026122900000001',code};
const b={...a,title:'关于重大诉讼及股份冻结的公告',time:'2026-12-23 00:00:00',ref:'AN2026122300000002'};
const r={code,industry:'光学',themes:['芯片'],news:[a],priorNews:[b],mult:2};
const peer={code:'000002',themes:['芯片']};
const s={date,updated,rows:[r,peer],watch:{items:[a,b,{...a,code:peer.code},{...a,code:'300001'},
  {...a,ref:'AN2026122900000003',time:date+' 19:00:01'},{...a,ref:'AN2026122200000004',time:'2026-12-22 23:59:59'},{...a,ref:'bad'}]}};
const before=JSON.stringify(s);
const book=I.makeBook(s,Q.visible),stat=I.stats(book.items);
assert.equal(book.start,'2026-12-23');
assert.equal(book.byStock.get(code).length,2);
assert.equal(book.items.length,3);
assert.deepEqual([stat.companies,stat.docs,stat.key],[2,2,2]);
assert.equal(stat.byCategory.length,3);
assert.equal(stat.byCategory[0].companies,2);
assert.equal(stat.salePlans,2);
const up={code,reason_level:'market',reason:'芯片|市场报道',reason_source:'市场'};
const board={date,updated_at:updated,status:'verified',summary:{up:1},stocks:{up:[up]}};
for(const invalid of [{...board,status:'sample'},{...board,date:'2026-12-30'},
  {...board,summary:{up:2}},{...board,date:'2026-12-28',updated_at:date+'T20:00:00+08:00'}]){
  assert.equal(I.collectDrivers(s,[invalid]).byCode.size,0);
}
const drivers=I.collectDrivers(s,[board,board]),direct=I.explain(r,s,drivers),related=I.explain(peer,s,drivers);
assert.equal(direct.events.length,1);
assert.equal(direct.match.level,'市场归因');
assert.equal(direct.brief,'12-29 涨停 · 芯片');
assert.equal(direct.themes.length,0);
assert.equal(related.match,undefined);
assert.equal(related.themes[0],'芯片 · 1 只涨停');
assert.ok(!related.brief.includes('市场报道'));
const pending=I.collectDrivers(s,[{...board,stocks:{up:[{...up,reason_level:'pending'}]}}]);
assert.equal(I.explain(r,s,pending).events[0].reason,'');
assert.equal(JSON.stringify(s),before);
console.log('公告分类、去重、披露时间与个股驱动检查通过');
