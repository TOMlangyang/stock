from unittest import TestCase
from quant_book import simulate,eligible_plan


def row(i=1,group='行业'):
    return dict(id='lead',code=str(600000+i),rank=i,group=group,ready=True,marketFit=True,price=10,
                plan=dict(trigger=10.01,cap=10.1,stop=9.6,target=11.5))


class Book(TestCase):
    def test_slippage_and_deferred_exit(self):
        s=row()
        dates=['1','2','3','4','5']
        q={'2':[10,10.02,9.5,11,9],'3':[9.5,8.55,8.55,10.45,8.55],
           '4':[8.55,7.70,7.70,9.41,7.70],'5':[7.7,8,8,8.47,6.93]}
        def run(end):
            return simulate(dates[:end],{d:{s['code']:v} for d,v in q.items()},{'1':{'signals':[s]}},2)
        self.assertEqual(run(2)['holding'],1)
        self.assertEqual(run(4)['counts']['locked'],2)
        self.assertEqual(run(5)['counts']['stop'],1)
        self.assertEqual(run(5)['holding'],0)
        self.assertNotIn('net',run(5))

    def test_sector_risk_and_no_duplicates(self):
        picks=[row(i) for i in range(1,10)]
        q={s['code']:[10,10.02,10,11,9] for s in picks}
        picks.append(row())
        r=simulate(['1','2'],{'2':q},{'1':{'signals':picks}},20)
        self.assertEqual(r['counts']['plans'],9)
        self.assertEqual(r['holding'],3)
        for i,s in enumerate(picks):s['group']=str(i)
        self.assertEqual(simulate(['1','2'],{'2':q},{'1':{'signals':picks}},20)['holding'],5)
        self.assertEqual(simulate(['1','2'],{'2':q},{'1':{'signals':picks,'gates':['缺公告']}},20)['holding'],0)

    def test_counterfactual(self):
        s=row();s['ready']=s['marketFit']=False
        self.assertIsNone(eligible_plan(s,'official'))
        self.assertIsNotNone(eligible_plan(s,'noMarket'))
        self.assertIsNone(eligible_plan(s,'lowerR'))
        s['marketFit']=True
        s['plan']['target']=10.72
        self.assertIsNotNone(eligible_plan(s,'lowerR'))
        self.assertIsNone(eligible_plan(s,'noMarket'))
