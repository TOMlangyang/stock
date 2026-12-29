from unittest import TestCase
from datetime import datetime
from market_watch import check,session,CN


class Monitor(TestCase):
    def setUp(self):
        self.t=datetime(2026,12,30,9,33,0,tzinfo=CN)
        self.plan=dict(code='600001',price=10,plan=dict(trigger=10.01,cap=10.23))
        self.q=['']*49
        self.q[1:7]=['测试','600001',10.02,10,10.05,1000]
        self.q[30]='20261230093233'
        self.q[47:49]=[11,9]

    def test_times(self):
        self.assertTrue(session(self.t))
        self.assertFalse(session(self.t.replace(hour=12)))
        self.assertFalse(session(self.t.replace(day=27)))
        self.assertEqual(check(self.q,self.plan,self.t)['status'],'开盘及现价在区间')
        self.assertNotIn('price',check(self.q,self.plan,self.t.replace(minute=35)))
        self.q[30]='20261230093632'
        self.assertEqual(check(self.q,self.plan,self.t.replace(minute=37))['status'],'仅作后续跟踪')

    def test_limits(self):
        for field,x,expect in ((1,'*ST测试','行情未核实'),(3,11,'触及涨跌停或越界'),(5,10,'开盘未触发'),
                              (6,0,'行情未核实'),(4,9.8,'昨收基准变化'),(3,10.25,'现价已离开区间')):
            row=self.q.copy()
            row[field]=x
            self.assertEqual(check(row,self.plan,self.t)['status'],expect)
