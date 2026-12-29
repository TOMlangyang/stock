import unittest
from datetime import datetime
from quant import close_window
from quant_market import CN, append_close

class TestCloseWindow(unittest.TestCase):
    def test_times(self):
        day='2026-12-28'
        for stamp,allowed in [('28 14:59',False),('28 15:01',True),
                              ('29 01:29',True),('29 04:43',True),('29 09:14',True),
                              ('29 09:15',False),('29 15:05',False),('30 01:29',False)]:
            dt=datetime.fromisoformat('2026-12-'+stamp).replace(tzinfo=CN)
            self.assertEqual(close_window(dt,day,True),allowed,stamp)
    def test_delayed_batch_requires_dated_close(self):
        prev,day='2026-12-25','2026-12-28'
        sym='sz000001'
        cache={'staged':True,'data':{sym:{'day':[[prev,10,10,11,9,100],[day,10,10,10,10,200]]}}}
        q=['']*80
        for i,v in {1:'普通股',2:sym[2:],3:10,4:10,5:10,6:200,33:10,34:10,36:200}.items():
            q[i]=str(v)
        for stamp,ok in [('20261228145959',False),('20261228150000',True),('20261229150000',False)]:
            q[30]=stamp
            self.assertEqual(bool(append_close(cache,sym,q,prev,day)),ok)

if __name__=='__main__':
    unittest.main()
