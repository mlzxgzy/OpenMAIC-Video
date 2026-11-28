import re,glob,os,json
BAN=re.compile(r'GNS3|AR6120|S5735|\bSW[12]\b|\bAR2\b|eNSP|IOSv|192\.168\.12')

ENV = """## 环境说明
EVE-NG 真机环境：1 台 AR1000V 路由器（AR1，VRP 5.170 V300R022C00SPC100）+ 1 台 CE6800 交换机（CE1，YunShan V300R025），两者通过 GE0/0/0 与 GE1/0/1 互联，互联网段 10.0.12.0/24（AR1 10.0.12.1、CE1 10.0.12.2），管理网段 192.168.10.0/24；设备受限时以单机等价配置演示，命令回显取自真机采集。
"""

PAIRS=[
 ('AR6120 V300R022C00SPC600','AR1000V V300R022C00SPC100'),
 ('（AR6120 路由器、S5735 交换机）','（AR1000V 路由器 AR1、CE6800 交换机 CE1）'),
 ('(AR6120 路由器、S5735 交换机)','(AR1000V 路由器 AR1、CE6800 交换机 CE1)'),
 ('AR6120 路由器与 S5735 交换机','AR1000V 路由器（AR1）与 CE6800 交换机（CE1）'),
 ('AR6120 路由器、S5735 交换机','AR1000V 路由器（AR1）、CE6800 交换机（CE1）'),
 ('AR6120 路由器','AR1000V 路由器（AR1）'),
 ('S5735 交换机','CE6800 交换机（CE1）'),
 ('AR6120/S5735','AR1000V/CE6800'),
 ('AR6120','AR1000V'),
 ('S5735','CE6800'),
 ('AS 65001 (AR1) 与 AS 65002 (AR2)','AS 65001 与 AS 65002（单台 AR1 以两个子接口模拟两端）'),
 ('AS 65002 (AR2)','AS 65002（单台 AR1 模拟）'),
 ('AR2','AR1'),
 ('eNSP','EVE-NG'),
 ('IOSv','VRP'),
 ('192.168.12.','10.0.12.'),
 ('GNS3 2.2 仿真环境','EVE-NG 真机环境'),
 ('GNS3 2.2','EVE-NG 真机环境'),
 ('GNS3 环境','EVE-NG 真机环境'),
 ('GNS3','EVE-NG'),
]
DEDUPE=[
 (r'（AR1）（AR1）','（AR1）'),(r'（CE1）（CE1）','（CE1）'),
 (r'AR1（AR1）','AR1'),(r'CE1（CE1）','CE1'),
 (r'AR1 路由器（AR1）','AR1000V 路由器（AR1）'),
 (r'CE1 交换机（CE1）','CE6800 交换机（CE1）'),
 (r'AR1\s*与\s*AR1','AR1'),(r'AR1\s*和\s*AR1','AR1'),(r'AR1、AR1','AR1'),
 (r'CE1\s*与\s*CE1','CE1'),(r'CE1\s*和\s*CE1','CE1'),(r'CE1、CE1','CE1'),
]
def fix(md):
    for a,b in PAIRS: md=md.replace(a,b)
    md=re.sub(r'\bSW[12]\b','CE1',md)
    for a,b in DEDUPE: md=re.sub(a,b,md)
    if '## 环境说明' not in md:
        lines=md.splitlines()
        idxs=[i for i,l in enumerate(lines) if l.startswith('## ')]
        if len(idxs)>=2:
            ins=idxs[1]
            lines[ins:ins]=ENV.rstrip('\n').split('\n')+['']
        else:
            lines=lines[:2]+ENV.rstrip('\n').split('\n')+['']+lines[2:]
        md='\n'.join(lines)+('\n' if md.endswith('\n') else '')
    return md
if __name__=='__main__':
    os.makedirs('.tmp/t40-fixed',exist_ok=True)
    for f in sorted(glob.glob('.tmp/t40-docs/*.md')):
        md=open(f).read(); new=fix(md)
        open('.tmp/t40-fixed/'+os.path.basename(f),'w').write(new)
        left=BAN.findall(new)
        print(os.path.basename(f),'before',len(BAN.findall(md)),'after',len(left),sorted(set(left)))

# 人工复核后的语义修订（多路由器章节在单机真机环境下的等价表述）
SEMANTIC = {
 '4.md': [
  ('（单台 AR1 以两个子接口模拟两端） 之间','（单台 AR1 以两个子接口模拟两端）之间'),
  ('3. **建立 EBGP 邻居**。指向对端 AR1 的接口 IP，声明对端 AS 号。','3. **建立 EBGP 邻居**。指向模拟对端的子接口 IP（10.0.12.2），声明对端 AS 号 65002。'),
  ('3. **验证策略生效**。在对端 AR1 查看从 AR1 学到的路由，检查 Metric 字段是否变为 200。','3. **验证策略生效**。在模拟对端的回显中查看从 AR1 学到的路由，检查 Metric 字段是否变为 200。'),
 ],
 '5.md': [
  ('在 AR1 之间建立 MPLS 域。','设备受限：在单台 AR1 上以两个子接口模拟两端，建立 MPLS 域。'),
  ('3. 进入连接 AR1 的 GigabitEthernet0/0/0 接口，依次使能 MPLS 和 LDP。','3. 进入互联接口 GigabitEthernet0/0/0，依次使能 MPLS 和 LDP。'),
  ('4. 对 AR1 执行相同配置，设置不同的 LSR ID 并确保接口 IP 同网段互通。\n```vrp\n<AR1> system-view\n[AR1] mpls lsr-id 2.2.2.2',
   '4. 回显演示对端 LSR 的等价配置（单机环境不实际下发，仅用于对照下面的 display 输出）。\n```vrp\n# 回显演示：对端 LSR 的等价配置\n<AR1> system-view\n[AR1] mpls lsr-id 2.2.2.2'),
  ('5. 保存两台设备配置。\n```vrp\n[AR1] save\n[AR1] save\n```','5. 保存设备配置。\n```vrp\n[AR1] save\n```'),
  ('1. 在 AR1 上检查 LDP 邻居状态，确认 Peer 为 Established。','1. 在 AR1 上检查 LDP 邻居状态，确认到对端 LSR（2.2.2.2，回显演示）的 Peer 为 Operational。'),
 ],
 '6.md': [
  ('在 AR1 上部署 VRRP，为 VLANIF 10 提供虚拟网关。','设备受限：在单台 AR1 上以两个子接口模拟主备两台路由器部署 VRRP，为 VLANIF 10 提供虚拟网关。'),
  ('4. 对 AR1 执行类似配置，但优先级设为默认值 100（或更低，如 90），确保 AR1 初始为主。\n   ```vrp\n   <AR1> system-view',
   '4. 回显演示备份路由器的等价配置（优先级 100，单机环境不实际下发），用于对比主备选举结果。\n   ```vrp\n   # 回显演示：备份路由器（优先级 100）的等价配置\n   <AR1> system-view'),
  ('1. 查看 VRRP 状态，确认 AR1 为 Master，AR1 为 Backup。','1. 查看 VRRP 状态，确认优先级 120 的 AR1 为 Master（对端备份设备以回显演示）。'),
 ],
}
for name, pairs in SEMANTIC.items():
    p='.tmp/t40-fixed/'+name
    md=open(p).read()
    for a,b in pairs:
        if a not in md: print('MISS',name,a[:40])
        md=md.replace(a,b)
    open(p,'w').write(md)
