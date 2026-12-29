import json
import subprocess
import unittest
from datetime import datetime,date,timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock,patch

from quant_evidence import estimates,revision
from quant_market import CN
from quant_validation import outcome,record,summarize,write


def fixture():
    return dict(date='2026-12-29',updated='2026-12-29T17:00:00+08:00',priorDate='2026-12-28',
        riskChecked=True,announcements={'complete':True},watch=dict(early=dict(complete=True),items=[]),
        checked=['600001'],breadth=dict(size=2000,above20=32,above60=20,green=56,up=40,down=10),
        rows=[dict(code='600001',name='样本',price=10,closes=[9.6,9.8,10],volumes=[100,120,160],
             pct=4,mult=1.8,period='2026-09-30',notice='2026-10-30',tradable='normal',equity=10,
             finance=dict(group='电池',tags=['同比扭亏','经营现金流同比改善','营收同比增长'],
                         risk='低',complete=True,cash=1,profitYoY=.3,marginDelta=.5),
             research=dict(ma20=9.8,ma60=9.5,atr14=.2,market=0,lift=3,excess5=1,freshLow=False,
                           high20=11.5,pivotHigh=[11,12],closePos=90))])


class Strategies(unittest.TestCase):
    def test_moving_announcements(self):
        from quant_news import add_news
        def page(size,ids):
            entries=[dict(art_code=f'AN20261229{i:08d}',notice_date='2026-12-29',
                         display_time='2026-12-29 16:00:00',codes=[dict(stock_code='600001')],
                         title='立案公告' if i==0 else '普通公告') for i in ids]
            return {'data':dict(total_hits=size,list=entries)}
        clock=datetime(2026,12,29,17,tzinfo=CN)
        source=Mock()
        s=fixture()
        source.fetch.side_effect=[page(101,range(1,101)),page(102,[100,101]),page(102,range(100))]
        add_news(source,s,clock)
        self.assertEqual(s['announcements'],dict(read=102,total=102,complete=True))
        self.assertEqual(s['riskCodes'],['600001'])
        # A duplicate instead of the last document cannot satisfy the gate.
        source.fetch.side_effect=[page(101,range(1,101)),page(101,[100]),page(101,range(1,101))]
        add_news(source,s,clock)
        self.assertFalse(s['announcements']['complete'])
        self.assertEqual(s['announcements']['read'],100)
        source.fetch.side_effect=[page(101,range(1,101)),page(100,[])]
        add_news(source,s,clock)
        self.assertFalse(s['announcements']['complete'])

    def test_recheck_independent_count(self):
        from quant_news import live_pages
        incomplete=dict(complete=False,total=20,read=19)
        for length,passed in [(20,True),(19,False)]:
            second=dict(complete=True,read=length,total=length)
            with patch('quant_news.pages',side_effect=[incomplete,second]) as query:
                result=live_pages(None,'2026-12-28','2026-12-29',None,True)
                self.assertEqual(result['complete'],passed)
                self.assertEqual(query.call_count,2)

    def test_engine(self):
        js="""const Q=require('./data/quant/strategy.js'),assert=require('assert');
        const s=JSON.parse(require('fs').readFileSync(0,'utf8')),r=s.rows[0];
        const scan=()=>Q.run(s).pools.turn;
        assert(scan()[0].ready);
        const plan=scan()[0].plan;
        assert.equal(plan.target,11);assert(Q.ratio(plan,plan.cap)>=1.8);
        assert(Q.ratio(plan,plan.cap+.01)<1.8);
        s.partial=true;assert(!scan()[0].ready);s.partial=false;
        s.announcements.complete=false;assert(!scan()[0].ready);s.announcements.complete=true;
        s.riskBlocked=[r.code];assert.equal(scan().length,0);s.riskBlocked=[];
        r.name='*ＳＴ样本';assert.equal(scan().length,0);r.name='样本';
        r.tradable='limit';assert(!scan()[0].ready);r.tradable='normal';
        r.research.pressure=10.01;assert(!scan()[0].ready);delete r.research.pressure;
        s.breadth.green=12;assert(!scan()[0].ready);
        s.breadth.green=65;s.breadth.above20=75;s.breadth.above60=70;r.research.market=2;
        for(let i=2;i<=14;i++){
          const row=JSON.parse(JSON.stringify(r));row.code='6000'+String(i).padStart(2,'0');
          row.pct=1;row.research.ret20=2;
          s.checked.push(row.code);s.rows.push(row);
        }
        Object.assign(r.research,{excess20:6,sectorN:13,sectorRS5:2,sectorRS20:6,peer20:5,ret20:10,
          ret5:1,sectorBreadth:70,sectorFlow:1.3,cmf20:.2,slope:3});
        r.forecast={year:2027,count:4,priorCount:3,change:7};
        r.priorNews=[{ref:'AN2026122800009876',title:'获得药品注册证',time:'2026-12-28 18:00:00'}];
        r.closes=[9,10.2,9.9,10];r.volumes=[100,400,120,180];r.breaks=[{days:2,mult:2,line:9.8}];
        const pools=Q.run(s).pools;
        for(const key of ['growth','lead','event','pull'])assert(pools[key][0].ready,key);
        r.priorNews[0].time='2026-12-30 15:00:00';assert(!Q.run(s).pools.event.length);
        r.breaks[0].days=4;r.closes=[10.2,9.9,10.5,9.9,10];r.volumes=[400,120,240,100,180];
        assert(!Q.firstPull(r));
        r.forecast.year=2028;assert(!Q.run(s).pools.growth.some(z=>z.ready));"""
        subprocess.run(['node','-e',js],input=json.dumps(fixture()),text=True,check=True)

    def test_watch_gate_and_events(self):
        script="""const Q=require('./data/quant/strategy.js'),assert=require('node:assert/strict');
        const s=JSON.parse(require('fs').readFileSync(0,'utf8')),r=s.rows[0];
        const isReady=()=>Q.freeze(s).signals.some(v=>v.ready);
        assert(isReady());
        const a={ref:'AN2026122900009876',title:'公司被立案调查',risk:true,
                 code:r.code,time:'2026-12-29 16:01:00',notice:'2026-12-30'};
        s.watch.items=[a];assert(!isReady());
        a.time='2026-12-29 17:01:00';assert(isReady());
        a.time='2026-12-29 16:01:00';a.title='公司披露定增预案';a.risk=false;assert(isReady());
        s.watch.early.complete=false;assert(!isReady());
        s.watch.early.complete=true;delete s.breadth.down;assert(!isReady());s.breadth.down=10;
        assert.equal(Q.regime({size:2000,above20:70,above60:65,green:70},2).state,'待核验');
        for(const title of ['关于公司非公开发行公司债券获批的公告','关于出售资产事项获批的公告']){
          r.priorNews=[{...a,title,time:'2026-12-28 16:00:00'}];
          assert.equal(Q.run(s).pools.event.length,0);
        }
        r.priorNews[0].title='关于获得药品注册证的公告';
        assert.equal(Q.run(s).pools.event.length,1);"""
        subprocess.run(['node','-e',script],input=json.dumps(fixture()),text=True,check=True)

    def test_locked_marks(self):
        # 30 gains and 10 locked losses, across ten different signal dates.
        group=[(str(day),*outcome([[10,10,10.2 if i<3 else 9,11,9]]),0,0)
               for day in range(10) for i in range(4)]
        a=summarize(group,5,[])
        self.assertEqual((a['n'],a['priced'],a['win'],a['markedWin']),(30,40,100,75))
        self.assertAlmostEqual(a['markedMean'],-1.2)
        self.assertEqual(a['states']['跌停难退出'],10)
        self.assertNotIn('markedMean',summarize(group[:20],5,[]))

    def test_concept_cache(self):
        from unittest.mock import patch
        from quant_info import enrich
        import datetime as dt
        day='2026-12-29'
        prices={(dt.date.fromisoformat(day)-dt.timedelta(days=j)).isoformat():10 for j in reversed(range(61))}
        prev={'date':day,'rows':[dict(code='600001',boardDate='2026-12-08',industry='旧行业')]}
        with patch('quant_market.now',return_value=datetime(2026,12,29,19,tzinfo=CN)),patch('quant_info.boards') as fetch:
            fetch.return_value={'600001':dict(industry='新行业')}
            snap=fixture()
            enrich(Mock(),snap,prev,prices)
            self.assertEqual(snap['rows'][0]['industry'],'新行业')
            self.assertEqual(snap['rows'][0]['boardDate'],day)
            fetch.side_effect=OSError('unavailable')
            snap=fixture()
            enrich(Mock(),snap,prev,prices)
            self.assertEqual(snap['rows'][0]['boardDate'],'2026-12-08')

    def test_forecast(self):
        mock=Mock()
        mock.fetch.return_value={'result':dict(count=1,pages=1,data=[dict(
            SECURITY_CODE='600001',YEAR2='2027',EPS2=1.2,RATING_ORG_NUM=4)])}
        cur=estimates(mock)['600001']
        self.assertEqual(revision('2026-12-29',cur,{'eps':{'2027':1}})['change'],20)
        self.assertNotIn('change',revision('2026-12-29',cur,{'eps':{'2028':1}}))
        self.assertNotIn('change',revision('2026-12-29',cur,{'eps':{'2027':0}}))

    def test_observation(self):
        m=[10,10,10.2,11,9]
        self.assertAlmostEqual(outcome([m,[5,5,5.5,5.5,4.5]])[1][0],12)
        self.assertEqual(outcome([m,None])[0],'缺行情')
        self.assertEqual(outcome([[10,11,11,11,9]])[0],'开盘封板')
        self.assertEqual(outcome([[10,10,9,11,9]])[0],'跌停难退出')
        self.assertEqual(outcome([m],dict(price=10,plan=dict(trigger=10.1,cap=11)))[0],'开盘未触发')
        samples=[(str(i),'有效',(1,-2),0,-1) for i in range(10)]
        self.assertNotIn('win',summarize(samples,5,[]))
        self.assertNotIn('win',summarize(samples[:3]*10,5,[]))
        self.assertEqual(summarize(samples*3,5,[])['relative'],2)

    def test_record(self):
        snap=fixture()
        snap['rows']=[dict(snap['rows'][0],code=str(600001+i)) for i in range(500)]
        snap['checked']=[r['code'] for r in snap['rows']]
        stamp=datetime(2026,12,29,17,10,tzinfo=CN)
        with TemporaryDirectory() as d:
            root=Path(d)
            cal=[snap['date']]
            for change,clock in [({'watch':{}},stamp),({'partial':True},stamp),({},stamp+timedelta(days=1)),({},stamp-timedelta(hours=1))]:
                record(dict(snap,**change),clock,root,cal)
                self.assertFalse((root/'strategies').exists())
            record(snap,stamp,root,cal)
            file=next((root/'strategies').glob('*/*.json'))
            before=file.read_bytes()
            record(dict(snap,rows=[]),stamp,root,cal)
            self.assertEqual(before,file.read_bytes())
            for i in range(1,6):
                day=(date.fromisoformat(cal[0])+timedelta(days=i)).isoformat()
                cal.append(day)
                write(root/'prices'/(day+'.json'),dict(date=day,marks={k:[10,10.02,10.1,11,9] for k in snap['checked']}))
            record(dict(snap,date=day,partial=True),stamp,root,cal)
            report=json.loads((root/'validation.json').read_text())
            a=next(r for r in report['rows'] if r['id']=='turn' and r['kind']=='entry' and r['period']==5)
            self.assertEqual(a['n'],500)
            self.assertNotIn('win',a)


if __name__=='__main__':
    unittest.main()
