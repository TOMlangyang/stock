import json
import subprocess
import unittest
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from quant_forward import freeze
from quant_news import parse,CN
from quant_signals import structure
from quant_compare import corr
from test_quant_v4 import Strategies  # include the shared engine tests in the existing workflow
from test_documents import Disclosures
from test_quant_book import Book
from test_market_watch import Monitor


class ResearchTest(unittest.TestCase):
    def test_insights(self):
        subprocess.run(['node', str(Path(__file__).with_name('test_research_ui.js'))], check=True)
        subprocess.run(['node', str(Path(__file__).with_name('test_insights.js'))], check=True)

    def test_watch_new_disclosures(self):
        from unittest.mock import Mock
        from quant_news import add_news
        day='2026-12-29'
        clock=datetime(2026,12,29,19,tzinfo=CN)
        def notice(i,title,hour='16',dt=day):
            return dict(title=title,art_code=f'AN20261229{i:08d}',
                notice_date=dt,display_time=day+' '+hour+':05:00',codes=[
                    dict(stock_code=k) for k in ('600001','000002','300001')])
        def batch(*items):
            return dict(data=dict(total_hits=len(items),list=list(items)))
        source=Mock()
        future='2026-12-30'
        company=dict(code='600001')
        s=dict(date=day,rows=[company])
        source.fetch.side_effect=[
            batch(notice(1,'向特定对象发行A股股票的预案'),notice(2,'股东拟减持股份')),
            batch(notice(3,'司法冻结','18',future),notice(4,'预亏','20',future))]
        add_news(source,s,clock,extended=True)
        self.assertEqual([x['title'] for x in company['news']],['股东拟减持股份'])
        self.assertEqual([x['title'] for x in s['watch']['items']],['司法冻结','股东拟减持股份','向特定对象发行A股股票的预案'])
        self.assertEqual(s['riskCodes'],[])
        self.assertTrue(s['watch']['early']['complete'])
        again=dict(date=day,rows=[dict(code='600001')])
        source.fetch.side_effect=[batch(notice(2,'股东拟减持股份')),batch()]
        add_news(source,again,clock,s,extended=True)
        self.assertEqual(again['watch']['items'],s['watch']['items'])
        self.assertTrue(again['watch']['early']['complete'])

        archived=dict(date=day,rows=[dict(code='600001')])
        old=notice(5,'股东减持计划预披露公告',dt='2026-12-28')
        old['display_time']='2026-12-27 19:15:00'
        stale=dict(old,art_code='AN2026122200000001',display_time='2026-12-22 17:00:00')
        source.fetch.side_effect=[batch(notice(2,'股东拟减持股份')),batch(),batch(old,stale),
                                  ValueError('unavailable'),batch(),batch(),batch(),batch()]
        add_news(source,archived,clock,again,extended=True,backfill=True)
        self.assertEqual(len(archived['watch']['closed']),5)
        self.assertNotIn('2026-12-27',archived['watch']['closed'])
        self.assertEqual(len(archived['watch']['items']),4)
        self.assertEqual(len(archived['rows'][0]['news']),1)
        retry=dict(date=day,rows=[dict(code='600001')])
        source.fetch.side_effect=[batch(notice(2,'股东拟减持股份')),batch(),batch()]
        add_news(source,retry,clock,archived,extended=True,backfill=True)
        self.assertEqual(len(retry['watch']['closed']),6)
        self.assertEqual(retry['watch']['items'],archived['watch']['items'])

        incomplete=dict(date=day,rows=[dict(code='600001')])
        source.fetch.side_effect=[ValueError('live list shifted'),batch(),batch()]
        add_news(source,incomplete,clock,archived,extended=True,backfill=True)
        self.assertFalse(incomplete['announcements']['complete'])
        self.assertEqual(len(incomplete['watch']['closed']),6)

    def test_permutation(self):
        self.assertAlmostEqual(corr([1,2,2,4],[4,3,3,1]),-1)
        self.assertIsNone(corr([1,1],[1,2]))

    def test_news(self):
        item=dict(title='重大合同公告',art_code='AN2026122300001234',display_time='2026-12-23 15:05:00',
                  notice_date='2026-12-23',codes=[dict(stock_code='000001'),dict(stock_code='300001')])
        stamp=datetime(2026,12,23,16,tzinfo=CN)
        self.assertEqual(len(list(parse([item],'2026-12-23',stamp))),1)
        self.assertEqual(list(parse([dict(item,eiTime='2026-12-23 18:05:00')],'2026-12-23',stamp)),[])

    def test_incomplete_announcement(self):
        from http.client import IncompleteRead
        from quant_news import add_news
        from unittest.mock import Mock,patch
        from quant_market import Market
        source=Mock()
        source.fetch.side_effect=IncompleteRead(b'{}',10)
        result=dict(date='2026-12-23',rows=[dict(code='600001')])
        add_news(source,result,datetime(2026,12,23,17,tzinfo=CN))
        self.assertFalse(result['announcements']['complete'])
        self.assertEqual(len(result['rows']),1)
        with patch('quant_market.urlopen',side_effect=IncompleteRead(b'{}',10)) as fetch,patch('time.sleep'):
            with self.assertRaises(OSError):
                Market('test',0).fetch('https://example.com')
            self.assertEqual(fetch.call_count,2)

    def test_volatility(self):
        self.assertEqual(structure([11]*25,[9]*25,[10]*25,[1]*25)['atr14'],2)
        self.assertNotIn('atr14',structure([11],[9],[10],[1]))

    def test_freeze(self):
        with TemporaryDirectory() as d:
            root=Path(d)
            a=dict(rows=[],checked=[],unknown=[],date='2026-12-23',partial=True,updated='first')
            stamp=datetime(2026,12,23,17,tzinfo=CN)
            freeze(a,stamp,root,'1')
            freeze(dict(a,partial=False,updated='second'),stamp,root,'2')
            freeze(dict(a,partial=False,updated='third'),stamp,root,'3')
            for name,expect in [('previews','first'),('observations','second')]:
                self.assertEqual(json.loads((root/name/'2026-12-23.json').read_text())['snapshot'],expect)

    def test_matured_cohort(self):
        from quant_forward import track,hashlib
        with TemporaryDirectory() as d:
            root=Path(d)
            (root/'prices').mkdir()
            (root/'observations').mkdir()
            dates=['2026-12-'+str(i) for i in [14,15,16,17,18,21]]
            obj=dict(date=dates[0],partial=False,asOf=dates[0]+'T16:35:00+08:00',
                     model=hashlib.sha256(Path('data/quant/model.js').read_bytes()).hexdigest(),
                     signals=[dict(code='600001',pool='交易候选')])
            (root/'observations'/(dates[0]+'.json')).write_text(json.dumps(obj))
            for day in dates[1:]:
                x=dict(date=day,marks={'600001':[10,10,10,11,9]})
                (root/'prices'/(day+'.json')).write_text(json.dumps(x))
            track(root,dates)
            a=json.loads((root/'forward.json').read_text())
            self.assertEqual(a['formal'],1)
            self.assertEqual(len(a['rows']),1)
            self.assertAlmostEqual(a['rows'][0]['mean'],-.002)
            self.assertEqual(a['rows'][0]['high'],0)

    def test_gate(self):
        js="""const m=require('./data/quant/model.js'), assert=require('assert');
        const x={atr14:.2,ma20:9.5,support:9.8,resistance:11,pressure:12,market:2,regime:'强势',
          rank250:10,lift:1,slope:1,delta60:2,dry60:18,cmf20:.15,closePos:95,downLoud:1,
          upLoud:4,rs20:90,rsDelta:15,industryRank:70,rotation:80,excess20:5,defense:2};
        const r={research:x,price:10,pos:11,dd:40,pct:4,finance:{complete:true,risk:'低'},
           q:.6,q5:.6,closes:Array(50).fill(10),volumes:Array(50).fill(100)};
        const check=h=>m.rate(r,h);
        assert.equal(check({E:'ok'}).pool,'交易候选');
        assert(check({E:'ok'}).size<=10);
        assert.equal(check({G:'ok'}).pool,'资金异动');
        assert.equal(check({B:'ok'}).pool,'低位潜伏');
        assert.equal(check({B:'ok'}).score,check({E:'ok'}).score);
        x.preview=true;
        assert.notEqual(check({E:'ok'}).pool,'交易候选');
        x.preview=false;r.news=[{risk:true}];
        assert.notEqual(check({E:'ok'}).pool,'交易候选');
        r.news=[];x.resistance=10.01;
        assert.equal(m.levels(r).ratio,0);
        assert(m.levels(r).ratio2>1.8);
        assert.notEqual(check({E:'ok'}).pool,'交易候选');
        const rows=Array.from({length:20},(_,i)=>({research:{ret20:i},closes:[]}));
        m.prepare({rows});assert(rows[19].research.rs20>rows[1].research.rs20);"""
        subprocess.run(['node','-e',js],check=True)


if __name__=='__main__':
    unittest.main()
