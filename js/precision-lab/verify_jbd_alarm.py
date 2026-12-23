# -*- coding: utf-8 -*-
"""验证 jbd 不再触发紧急呼叫；hy/yw 火焰/烟雾告警仍正常。"""
import sys
sys.path.insert(0, "D:/ylsq/js/backend")
import app as backend

# 初始化内存数据（不启动任何服务线程）
backend._generate_data()
backend.ROOMS = backend.ROOMS
backend.ALERTS = []

client = {"peer": "verify", "name": "verify", "roomId": ""}


def run_case(name, datas):
    backend.ALERTS = []
    backend._alert_dedup = {}
    msg = {"t": 4, "msgid": 999, "datas": datas}
    backend._process_generic_sensor(msg, client, None)
    types = [a["type"] for a in backend.ALERTS]
    print(f"[{name}] datas={datas} -> 告警={types}")
    return types


# 1) 只有 jbd=1：应无任何告警（jbd 归火焰探测器数据，不识别紧急按钮）
r1 = run_case("仅 jbd=1", {"wd": 24.5, "sd": 55, "jbd": 1})

# 2) 火焰 hy=1：应产生火焰告警
r2 = run_case("hy=1", {"wd": 24.5, "sd": 55, "hy": 1})

# 3) 烟雾 yw=1：应产生烟雾告警
r3 = run_case("yw=1", {"wd": 24.5, "sd": 55, "yw": 1})

# 4) jbd=1 + hy=1：应只产生火焰告警，不含紧急呼叫
r4 = run_case("jbd=1+hy=1", {"wd": 24.5, "sd": 55, "jbd": 1, "hy": 1})

ok = (
    len(r1) == 0
    and r2 == ["火焰告警"]
    and r3 == ["烟雾告警"]
    and r4 == ["火焰告警"]
)
print("RESULT:", "PASS" if ok else "FAIL")
sys.exit(0 if ok else 1)
